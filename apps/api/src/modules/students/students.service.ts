import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AuthAccountDto,
  type EnrollStudentDto,
  type RegisterStudentDto,
  type TransferPlacementDto,
  type UpdateStudentDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { parseIsoDateUtc } from "../academics/academics.service.js";
import { syncAllActiveTermsForEnrollmentTx } from "../saas/billing.service.js";

function subtractOneDayUtc(date: Date): Date {
  return new Date(date.getTime() - 86_400_000);
}

export async function listStudents(
  actor: AuthAccountDto,
  filters: {
    branchId?: string;
    academicSessionId?: string;
    schoolClassId?: string;
    search?: string;
  },
) {
  const branchId = await resolveOperationalBranchId(actor, filters.branchId);
  const prisma = getPrismaClient();

  const search = filters.search?.trim();

  return prisma.student.findMany({
    where: {
      branchId,
      ...(search
        ? {
            OR: [
              { admissionNumber: { contains: search, mode: "insensitive" } },
              { firstName: { contains: search, mode: "insensitive" } },
              { lastName: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
      ...(filters.academicSessionId || filters.schoolClassId
        ? {
            enrollments: {
              some: {
                ...(filters.academicSessionId
                  ? { academicSessionId: filters.academicSessionId }
                  : {}),
                ...(filters.schoolClassId
                  ? {
                      classPlacements: {
                        some: {
                          schoolClassId: filters.schoolClassId,
                          effectiveTo: null,
                        },
                      },
                    }
                  : {}),
              },
            },
          }
        : {}),
    },
    include: {
      enrollments: {
        include: {
          academicSession: { select: { id: true, name: true, status: true } },
          classPlacements: {
            include: {
              schoolClass: { select: { id: true, name: true, code: true } },
              classArm: { select: { id: true, name: true, code: true } },
            },
            orderBy: { effectiveFrom: "desc" },
          },
        },
        orderBy: { enrollmentDate: "desc" },
      },
    },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
}

export async function getStudentDetail(
  actor: AuthAccountDto,
  studentId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const student = await prisma.student.findFirst({
    where: { id: studentId, branchId },
    include: {
      enrollments: {
        include: {
          academicSession: { select: { id: true, name: true, status: true } },
          classPlacements: {
            include: {
              schoolClass: { select: { id: true, name: true, code: true } },
              classArm: { select: { id: true, name: true, code: true } },
            },
            orderBy: { effectiveFrom: "desc" },
          },
        },
        orderBy: { enrollmentDate: "desc" },
      },
      promotionRecords: {
        include: {
          promotionTerm: { select: { id: true, name: true } },
        },
        orderBy: { performedAt: "desc" },
      },
    },
  });

  if (!student) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student not found in branch");
  }
  return student;
}

export async function registerStudent(actor: AuthAccountDto, input: RegisterStudentDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  if (input.initialEnrollment) {
    const canEnroll =
      actor.permissions.includes("students.enroll") ||
      actor.permissions.includes("platform.organizations.manage");
    if (!canEnroll) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Missing students.enroll permission for initial enrollment",
      );
    }
  }

  return prisma.$transaction(async (tx) => {
    const student = await tx.student.create({
      data: {
        branchId,
        admissionNumber: input.admissionNumber,
        firstName: input.firstName,
        lastName: input.lastName,
        middleName: input.middleName ?? null,
        preferredName: input.preferredName ?? null,
        dateOfBirth: input.dateOfBirth ? parseIsoDateUtc(input.dateOfBirth) : null,
        gender: input.gender ?? null,
        admissionDate: input.admissionDate ? parseIsoDateUtc(input.admissionDate) : null,
        phoneNumber: input.phoneNumber ?? null,
        email: input.email ?? null,
        previousAdmissionReference: input.previousAdmissionReference ?? null,
      },
    });

    let enrollment = null;
    let placement = null;

    if (input.initialEnrollment) {
      const enrollDate = parseIsoDateUtc(input.initialEnrollment.enrollmentDate);
      enrollment = await tx.studentEnrollment.create({
        data: {
          branchId,
          studentId: student.id,
          academicSessionId: input.initialEnrollment.academicSessionId,
          enrollmentDate: enrollDate,
          createdByAccountId: actor.id,
        },
      });

      placement = await tx.studentClassPlacement.create({
        data: {
          branchId,
          studentEnrollmentId: enrollment.id,
          schoolClassId: input.initialEnrollment.schoolClassId,
          classArmId: input.initialEnrollment.classArmId ?? null,
          effectiveFrom: enrollDate,
          changeReason: "INITIAL",
          recordedByAccountId: actor.id,
        },
      });

      await syncAllActiveTermsForEnrollmentTx(tx, enrollment.id, actor.id);
    }

    return { student, enrollment, placement };
  });
}

export async function enrollExistingStudent(
  actor: AuthAccountDto,
  studentId: string,
  input: EnrollStudentDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const student = await prisma.student.findFirst({
    where: { id: studentId, branchId },
    select: { id: true },
  });
  if (!student) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student not found in branch");
  }

  const enrollDate = parseIsoDateUtc(input.enrollmentDate);
  return prisma.$transaction(async (tx) => {
    const enrollment = await tx.studentEnrollment.create({
      data: {
        branchId,
        studentId: student.id,
        academicSessionId: input.academicSessionId,
        enrollmentDate: enrollDate,
        createdByAccountId: actor.id,
      },
    });

    const placement = await tx.studentClassPlacement.create({
      data: {
        branchId,
        studentEnrollmentId: enrollment.id,
        schoolClassId: input.schoolClassId,
        classArmId: input.classArmId ?? null,
        effectiveFrom: enrollDate,
        changeReason: "INITIAL",
        recordedByAccountId: actor.id,
      },
    });

    await syncAllActiveTermsForEnrollmentTx(tx, enrollment.id, actor.id);

    return { enrollment, placement };
  });
}

export async function transferStudentPlacement(
  actor: AuthAccountDto,
  enrollmentId: string,
  input: TransferPlacementDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const effectiveDate = parseIsoDateUtc(input.effectiveDate);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const current = await tx.studentClassPlacement.findFirst({
      where: {
        branchId,
        studentEnrollmentId: enrollmentId,
        effectiveTo: null,
      },
    });

    if (!current) {
      throw new ApiHttpError(
        404,
        ERROR_CODES.NOT_FOUND,
        "No active open class placement found for this enrollment",
      );
    }

    if (effectiveDate <= current.effectiveFrom) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "Transfer effectiveDate must be strictly after the current placement start date",
      );
    }

    const previousEffectiveTo = subtractOneDayUtc(effectiveDate);

    const closed = await tx.studentClassPlacement.update({
      where: { id: current.id },
      data: { effectiveTo: previousEffectiveTo },
    });

    const created = await tx.studentClassPlacement.create({
      data: {
        branchId,
        studentEnrollmentId: enrollmentId,
        schoolClassId: input.targetClassId,
        classArmId: input.targetClassArmId ?? null,
        effectiveFrom: effectiveDate,
        changeReason: input.changeReason,
        recordedByAccountId: actor.id,
      },
      include: {
        schoolClass: { select: { id: true, name: true, code: true } },
        classArm: { select: { id: true, name: true, code: true } },
      },
    });

    return { closedPlacement: closed, newPlacement: created };
  });
}

export async function withdrawStudentEnrollment(
  actor: AuthAccountDto,
  enrollmentId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const enrollment = await tx.studentEnrollment.findFirst({
      where: { id: enrollmentId, branchId },
    });
    if (!enrollment) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student enrollment not found in branch");
    }
    if (enrollment.status === "WITHDRAWN") {
      return { enrollment };
    }

    const updated = await tx.studentEnrollment.update({
      where: { id: enrollment.id },
      data: { status: "WITHDRAWN" },
    });

    const today = parseIsoDateUtc(new Date().toISOString().slice(0, 10));
    const openPlacement = await tx.studentClassPlacement.findFirst({
      where: { branchId, studentEnrollmentId: enrollment.id, effectiveTo: null },
    });
    if (openPlacement) {
      await tx.studentClassPlacement.update({
        where: { id: openPlacement.id },
        data: {
          effectiveTo: today >= openPlacement.effectiveFrom ? today : openPlacement.effectiveFrom,
        },
      });
    }

    // Policy: Previously recorded TermEnrollmentCharge & BillingLedgerEntry rows are NOT auto-reversed.
    // Authorized Platform Admins issue manual BillingCredits when warranted.
    return { enrollment: updated };
  });
}

export async function updateStudentProfile(
  actor: AuthAccountDto,
  studentId: string,
  input: UpdateStudentDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.student.findFirst({
    where: { id: studentId, branchId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student not found in branch");
  }

  return prisma.student.update({
    where: { id: existing.id },
    data: {
      ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
      ...(input.lastName !== undefined ? { lastName: input.lastName } : {}),
      ...(input.middleName !== undefined ? { middleName: input.middleName } : {}),
      ...(input.preferredName !== undefined ? { preferredName: input.preferredName } : {}),
      ...(input.gender !== undefined ? { gender: input.gender } : {}),
      ...(input.phoneNumber !== undefined ? { phoneNumber: input.phoneNumber } : {}),
      ...(input.email !== undefined ? { email: input.email } : {}),
      ...(input.previousAdmissionReference !== undefined
        ? { previousAdmissionReference: input.previousAdmissionReference }
        : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
    },
  });
}
