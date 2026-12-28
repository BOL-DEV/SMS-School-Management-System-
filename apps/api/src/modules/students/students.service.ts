import { getPrismaClient, type Prisma } from "@bolxolve/database";
import {
  ERROR_CODES,
  PERMISSIONS,
  type AuthAccountDto,
  type BulkTransferPlacementsDto,
  type EnrollStudentDto,
  type RegisterStudentDto,
  type TransferPlacementDto,
  type UpdateStudentDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { parseIsoDateUtc } from "../academics/academics.service.js";
import { recordBranchAudit } from "../platform/audit.service.js";
import { syncOpenResultSheetsForEnrollmentTx } from "../results/results.service.js";
import {
  assertOrganizationWriteOperationsAllowed,
  handleWithdrawalBillingDecisionTx,
  syncAllActiveTermsForEnrollmentTx,
} from "../saas/billing.service.js";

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
      portalAccount: {
        select: {
          id: true,
          accountId: true,
          activatedAt: true,
          deactivatedAt: true,
          account: { select: { id: true, username: true, status: true } },
        },
      },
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
      portalAccount: {
        select: {
          id: true,
          accountId: true,
          activatedAt: true,
          deactivatedAt: true,
          account: { select: { id: true, username: true, status: true } },
        },
      },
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

  const branchRecord = await prisma.branch.findUniqueOrThrow({
    where: { id: branchId },
    select: { organizationId: true },
  });
  await assertOrganizationWriteOperationsAllowed(prisma, branchRecord.organizationId);

  const hasBranchCreate =
    actor.permissions.includes("students.create") ||
    actor.permissions.includes("platform.organizations.manage");

  if (!hasBranchCreate) {
    if (!input.initialEnrollment) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Class Teachers can only register students directly into their assigned class.",
      );
    }
    const cta = await prisma.classTeacherAssignment.findFirst({
      where: {
        branchId,
        schoolClassId: input.initialEnrollment.schoolClassId,
        academicSessionId: input.initialEnrollment.academicSessionId,
        status: "ACTIVE",
        teacherProfile: { accountId: actor.id },
      },
      select: { id: true },
    });
    if (!cta) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "You can only register students into the active class assigned to you as Class Teacher.",
      );
    }
  }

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
    const targetSession = await prisma.academicSession.findFirst({
      where: { id: input.initialEnrollment.academicSessionId, branchId },
      select: { id: true, name: true, status: true },
    });
    if (!targetSession) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic session not found in branch");
    }
    if (targetSession.status === "COMPLETED" || targetSession.status === "ARCHIVED") {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `Cannot admit students into ${targetSession.name} because it is ${targetSession.status.toLowerCase()}. Select an active or draft session.`,
      );
    }
  }

  const created = await prisma.$transaction(async (tx) => {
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
      await syncOpenResultSheetsForEnrollmentTx(tx, {
        branchId,
        academicSessionId: input.initialEnrollment.academicSessionId,
        schoolClassId: input.initialEnrollment.schoolClassId,
        classArmId: input.initialEnrollment.classArmId ?? null,
        studentEnrollmentId: enrollment.id,
        studentClassPlacementId: placement.id,
        actorAccountId: actor.id,
      });
    }

    return { student, enrollment, placement };
  });

  await recordBranchAudit(actor, branchId, {
    actionType: "STUDENT_REGISTERED",
    targetType: "STUDENT",
    targetId: created.student.id,
    summary: `Registered student ${created.student.firstName} ${created.student.lastName} (${created.student.admissionNumber})`,
  });

  return created;
}

export async function enrollExistingStudent(
  actor: AuthAccountDto,
  studentId: string,
  input: EnrollStudentDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const [student, targetSession] = await Promise.all([
    prisma.student.findFirst({
      where: { id: studentId, branchId },
      select: { id: true },
    }),
    prisma.academicSession.findFirst({
      where: { id: input.academicSessionId, branchId },
      select: { id: true, name: true, status: true },
    }),
  ]);
  if (!student) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student not found in branch");
  }
  if (!targetSession) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic session not found in branch");
  }
  if (targetSession.status === "COMPLETED" || targetSession.status === "ARCHIVED") {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `Cannot enroll students into ${targetSession.name} because it is ${targetSession.status.toLowerCase()}. Select an active or draft session.`,
    );
  }

  const enrollDate = parseIsoDateUtc(input.enrollmentDate);
  const created = await prisma.$transaction(async (tx) => {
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
    await syncOpenResultSheetsForEnrollmentTx(tx, {
      branchId,
      academicSessionId: input.academicSessionId,
      schoolClassId: input.schoolClassId,
      classArmId: input.classArmId ?? null,
      studentEnrollmentId: enrollment.id,
      studentClassPlacementId: placement.id,
      actorAccountId: actor.id,
    });

    return { enrollment, placement };
  });
}

async function transferPlacementTx(
  tx: Prisma.TransactionClient,
  params: {
    actor: AuthAccountDto;
    branchId: string;
    enrollmentId: string;
    targetClassId: string;
    targetClassArmId?: string | null;
    effectiveDate: Date;
    changeReason: TransferPlacementDto["changeReason"];
  },
) {
  const { actor, branchId, enrollmentId, targetClassId, targetClassArmId, effectiveDate, changeReason } =
    params;
  const [current, targetClass] = await Promise.all([
    tx.studentClassPlacement.findFirst({
      where: {
        branchId,
        studentEnrollmentId: enrollmentId,
        effectiveTo: null,
      },
      include: {
        schoolClass: { select: { id: true, name: true } },
        studentEnrollment: {
          select: {
            id: true,
            academicSessionId: true,
            status: true,
            student: {
              select: { id: true, firstName: true, lastName: true, admissionNumber: true },
            },
          },
        },
        _count: {
          select: {
            subjectResults: true,
            promotionRecordsAsSource: true,
          },
        },
      },
    }),
    tx.schoolClass.findFirst({
      where: { id: targetClassId, branchId },
      select: { id: true, name: true, code: true },
    }),
  ]);

  if (!targetClass) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Target class not found in this branch");
  }

  const nextArmId = targetClassArmId ?? null;

  if (!current) {
    const enrollment = await tx.studentEnrollment.findFirst({
      where: { id: enrollmentId, branchId },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true } },
      },
    });
    if (!enrollment) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student enrollment not found in branch");
    }
    if (enrollment.status !== "ACTIVE") {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "Only ACTIVE student enrollments can be assigned to a class",
      );
    }

    const created = await tx.studentClassPlacement.create({
      data: {
        branchId,
        studentEnrollmentId: enrollment.id,
        schoolClassId: targetClass.id,
        classArmId: nextArmId,
        effectiveFrom: effectiveDate,
        changeReason,
        recordedByAccountId: actor.id,
      },
      include: {
        schoolClass: { select: { id: true, name: true, code: true } },
        classArm: { select: { id: true, name: true, code: true } },
      },
    });

    await syncOpenResultSheetsForEnrollmentTx(tx, {
      branchId,
      academicSessionId: enrollment.academicSessionId,
      schoolClassId: targetClass.id,
      classArmId: nextArmId,
      studentEnrollmentId: enrollment.id,
      studentClassPlacementId: created.id,
      actorAccountId: actor.id,
    });

    return {
      closedPlacement: null,
      newPlacement: created,
      student: enrollment.student,
      previousClassName: "Unplaced",
    };
  }

  if (current.studentEnrollment.status !== "ACTIVE") {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      "Only ACTIVE student enrollments can be reassigned to another class",
    );
  }
  if (current.schoolClassId === targetClass.id && current.classArmId === nextArmId) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      `${current.studentEnrollment.student.firstName} ${current.studentEnrollment.student.lastName} is already placed in ${targetClass.name}`,
    );
  }

  // Same-day or retroactive mistake correction when no results/promotions are bound to the placement
  if (effectiveDate <= current.effectiveFrom) {
    if (current._count.subjectResults > 0 || current._count.promotionRecordsAsSource > 0) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "Current class placement already has academic records; choose a transfer date after the placement start date",
      );
    }

    const updatedPlacement = await tx.studentClassPlacement.update({
      where: { id: current.id },
      data: {
        schoolClassId: targetClass.id,
        classArmId: nextArmId,
        changeReason,
        recordedByAccountId: actor.id,
      },
      include: {
        schoolClass: { select: { id: true, name: true, code: true } },
        classArm: { select: { id: true, name: true, code: true } },
      },
    });

    await syncOpenResultSheetsForEnrollmentTx(tx, {
      branchId,
      academicSessionId: current.studentEnrollment.academicSessionId,
      schoolClassId: targetClass.id,
      classArmId: nextArmId,
      studentEnrollmentId: enrollmentId,
      studentClassPlacementId: updatedPlacement.id,
      actorAccountId: actor.id,
    });

    return {
      closedPlacement: null,
      newPlacement: updatedPlacement,
      student: current.studentEnrollment.student,
      previousClassName: current.schoolClass.name,
    };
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
      schoolClassId: targetClass.id,
      classArmId: nextArmId,
      effectiveFrom: effectiveDate,
      changeReason,
      recordedByAccountId: actor.id,
    },
    include: {
      schoolClass: { select: { id: true, name: true, code: true } },
      classArm: { select: { id: true, name: true, code: true } },
    },
  });

  await syncOpenResultSheetsForEnrollmentTx(tx, {
    branchId,
    academicSessionId: current.studentEnrollment.academicSessionId,
    schoolClassId: targetClass.id,
    classArmId: nextArmId,
    studentEnrollmentId: enrollmentId,
    studentClassPlacementId: created.id,
    actorAccountId: actor.id,
  });

  return {
    closedPlacement: closed,
    newPlacement: created,
    student: current.studentEnrollment.student,
    previousClassName: current.schoolClass.name,
  };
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

  const result = await prisma.$transaction((tx) =>
    transferPlacementTx(tx, {
      actor,
      branchId,
      enrollmentId,
      targetClassId: input.targetClassId,
      targetClassArmId: input.targetClassArmId,
      effectiveDate,
      changeReason: input.changeReason,
    }),
  );

  await recordBranchAudit(actor, branchId, {
    actionType: "STUDENT_CLASS_REASSIGNED",
    targetType: "STUDENT_ENROLLMENT",
    targetId: enrollmentId,
    summary: `Reassigned ${result.student.firstName} ${result.student.lastName} (${result.student.admissionNumber}) from ${result.previousClassName} to ${result.newPlacement.schoolClass.name}`,
  });

  return {
    closedPlacement: result.closedPlacement,
    newPlacement: result.newPlacement,
  };
}

export async function bulkTransferStudentPlacements(
  actor: AuthAccountDto,
  input: BulkTransferPlacementsDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const effectiveDate = parseIsoDateUtc(input.effectiveDate);
  const uniqueEnrollmentIds = Array.from(new Set(input.enrollmentIds));
  const prisma = getPrismaClient();

  const transfers = await prisma.$transaction(async (tx) => {
    const outcomes = [];
    for (const enrollmentId of uniqueEnrollmentIds) {
      const outcome = await transferPlacementTx(tx, {
        actor,
        branchId,
        enrollmentId,
        targetClassId: input.targetClassId,
        targetClassArmId: input.targetClassArmId,
        effectiveDate,
        changeReason: input.changeReason,
      });
      outcomes.push(outcome);
    }
    return outcomes;
  });

  const targetName = transfers[0]?.newPlacement.schoolClass.name ?? "destination class";
  await recordBranchAudit(actor, branchId, {
    actionType: "STUDENT_CLASS_BULK_REASSIGNED",
    targetType: "SCHOOL_CLASS",
    targetId: input.targetClassId,
    summary: `Bulk reassigned ${transfers.length} student(s) to ${targetName}`,
  });

  return { count: transfers.length, targetClassName: targetName };
}

export async function withdrawStudentEnrollment(
  actor: AuthAccountDto,
  enrollmentId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const result = await prisma.$transaction(async (tx) => {
    const enrollment = await tx.studentEnrollment.findFirst({
      where: { id: enrollmentId, branchId },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true } },
        academicSession: { select: { name: true } },
      },
    });
    if (!enrollment) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student enrollment not found in branch");
    }
    await assertCanManageBranchStudent(actor, tx, branchId, enrollment.student.id, [
      PERMISSIONS.STUDENTS_UPDATE,
      PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
    ]);
    if (enrollment.status === "WITHDRAWN") {
      return { enrollment, alreadyWithdrawn: true };
    }

    const updated = await tx.studentEnrollment.update({
      where: { id: enrollment.id },
      data: { status: "WITHDRAWN" },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true } },
        academicSession: { select: { name: true } },
      },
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

    const billingDecision = await handleWithdrawalBillingDecisionTx(tx, enrollment.id, actor.id);
    return { enrollment: updated, alreadyWithdrawn: false, billingDecision };
  });

  if (!result.alreadyWithdrawn) {
    await recordBranchAudit(actor, branchId, {
      actionType: "STUDENT_WITHDRAWN",
      severity: "WARNING",
      targetType: "STUDENT_ENROLLMENT",
      targetId: result.enrollment.id,
      summary: `Withdrew ${result.enrollment.student.firstName} ${result.enrollment.student.lastName} (${result.enrollment.student.admissionNumber}) from ${result.enrollment.academicSession.name}${result.billingDecision?.autoWaivedCount ? " · Auto-waived charge (0 scores recorded)" : ""}`,
    });
  }

  return { enrollment: result.enrollment, billingDecision: result.billingDecision };
}

export async function reinstateStudentEnrollment(
  actor: AuthAccountDto,
  enrollmentId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const result = await prisma.$transaction(async (tx) => {
    const enrollment = await tx.studentEnrollment.findFirst({
      where: { id: enrollmentId, branchId },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true } },
        academicSession: { select: { name: true } },
      },
    });
    if (!enrollment) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student enrollment not found in branch");
    }
    await assertCanManageBranchStudent(actor, tx, branchId, enrollment.student.id, [
      PERMISSIONS.STUDENTS_UPDATE,
      PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
    ]);
    if (enrollment.status === "ACTIVE") {
      return { enrollment, placement: null, alreadyActive: true };
    }
    if (enrollment.status !== "WITHDRAWN") {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `Only WITHDRAWN enrollments can be reinstated (current status: ${enrollment.status})`,
      );
    }

    const updated = await tx.studentEnrollment.update({
      where: { id: enrollment.id },
      data: { status: "ACTIVE" },
      include: {
        student: { select: { id: true, firstName: true, lastName: true, admissionNumber: true } },
        academicSession: { select: { name: true } },
      },
    });

    let activePlacement = await tx.studentClassPlacement.findFirst({
      where: { branchId, studentEnrollmentId: enrollment.id, effectiveTo: null },
    });

    if (!activePlacement) {
      const latestClosedPlacement = await tx.studentClassPlacement.findFirst({
        where: { branchId, studentEnrollmentId: enrollment.id },
        orderBy: [{ createdAt: "desc" }],
      });
      if (latestClosedPlacement) {
        activePlacement = await tx.studentClassPlacement.update({
          where: { id: latestClosedPlacement.id },
          data: { effectiveTo: null },
        });
      }
    }

    await syncAllActiveTermsForEnrollmentTx(tx, updated.id, actor.id);
    if (activePlacement) {
      await syncOpenResultSheetsForEnrollmentTx(tx, {
        branchId,
        academicSessionId: updated.academicSessionId,
        schoolClassId: activePlacement.schoolClassId,
        classArmId: activePlacement.classArmId,
        studentEnrollmentId: updated.id,
        studentClassPlacementId: activePlacement.id,
        actorAccountId: actor.id,
      });
    }

    return { enrollment: updated, placement: activePlacement, alreadyActive: false };
  });

  if (!result.alreadyActive) {
    await recordBranchAudit(actor, branchId, {
      actionType: "STUDENT_REINSTATED",
      targetType: "STUDENT_ENROLLMENT",
      targetId: result.enrollment.id,
      summary: `Reinstated ${result.enrollment.student.firstName} ${result.enrollment.student.lastName} (${result.enrollment.student.admissionNumber}) in ${result.enrollment.academicSession.name}`,
    });
  }

  return { enrollment: result.enrollment, placement: result.placement };
}

/**
 * Authorize student profile or credential edits for branch administrators with explicit
 * admin permissions OR for an active Class Teacher assigned to the student's current class.
 */
export async function assertCanManageBranchStudent(
  actor: AuthAccountDto,
  tx: Prisma.TransactionClient,
  branchId: string,
  studentId: string,
  adminPermissions: readonly string[],
): Promise<{ isAdmin: boolean }> {
  if (adminPermissions.some((perm) => actor.permissions.includes(perm))) {
    return { isAdmin: true };
  }

  const profile = await tx.teacherProfile.findFirst({
    where: { branchId, accountId: actor.id },
    select: {
      classTeacherAssignments: {
        where: { branchId, status: "ACTIVE" },
        select: { schoolClassId: true, academicSessionId: true },
      },
    },
  });

  const assignments = profile?.classTeacherAssignments ?? [];
  if (assignments.length === 0) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only branch administrators or an assigned Class Teacher can edit this student.",
    );
  }

  const matchingPlacement = await tx.studentClassPlacement.findFirst({
    where: {
      branchId,
      effectiveTo: null,
      studentEnrollment: {
        studentId,
        status: "ACTIVE",
      },
      OR: assignments.map((a) => ({
        schoolClassId: a.schoolClassId,
        studentEnrollment: { academicSessionId: a.academicSessionId },
      })),
    },
    select: { id: true },
  });

  if (!matchingPlacement) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "You can only edit students currently placed in your assigned class.",
    );
  }

  return { isAdmin: false };
}

function resolveNextStudentSuspensionReason(
  nextStatus: UpdateStudentDto["status"],
  previousStatus: string,
  inputReason: UpdateStudentDto["suspensionReason"],
): string | null | undefined {
  const effectiveNextStatus = nextStatus ?? previousStatus;
  if (effectiveNextStatus === "SUSPENDED") {
    if (inputReason === undefined) return undefined;
    const trimmed = inputReason?.trim() ?? "";
    return trimmed ? trimmed : null;
  }
  if (nextStatus !== undefined) {
    return null;
  }
  return undefined;
}

export async function updateStudentProfile(
  actor: AuthAccountDto,
  studentId: string,
  input: UpdateStudentDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const { isAdmin } = await assertCanManageBranchStudent(actor, prisma, branchId, studentId, [
    PERMISSIONS.STUDENTS_UPDATE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ]);

  if (
    !isAdmin &&
    (input.status !== undefined ||
      input.suspensionReason !== undefined ||
      input.previousAdmissionReference !== undefined)
  ) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only branch administrators can change student status or admission references.",
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.student.findFirst({
      where: { id: studentId, branchId },
      include: { portalAccount: { select: { accountId: true } } },
    });
    if (!existing) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student not found in branch");
    }

    const nextSuspensionReason = resolveNextStudentSuspensionReason(
      input.status,
      existing.status,
      input.suspensionReason,
    );

    const stu = await tx.student.update({
      where: { id: existing.id },
      data: {
        ...(input.firstName !== undefined ? { firstName: input.firstName } : {}),
        ...(input.lastName !== undefined ? { lastName: input.lastName } : {}),
        ...(input.middleName !== undefined ? { middleName: input.middleName } : {}),
        ...(input.preferredName !== undefined ? { preferredName: input.preferredName } : {}),
        ...(input.dateOfBirth !== undefined
          ? { dateOfBirth: input.dateOfBirth ? parseIsoDateUtc(input.dateOfBirth) : null }
          : {}),
        ...(input.gender !== undefined ? { gender: input.gender } : {}),
        ...(input.phoneNumber !== undefined ? { phoneNumber: input.phoneNumber } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.previousAdmissionReference !== undefined
          ? { previousAdmissionReference: input.previousAdmissionReference }
          : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(nextSuspensionReason !== undefined ? { suspensionReason: nextSuspensionReason } : {}),
      },
    });

    if (existing.portalAccount) {
      const accountUpdate: {
        fullName?: string;
        email?: string | null;
        status?: "SUSPENDED" | "ACTIVE";
      } = {};
      if (
        input.firstName !== undefined ||
        input.lastName !== undefined ||
        input.email !== undefined
      ) {
        accountUpdate.fullName = `${stu.firstName} ${stu.lastName}`;
        if (input.email !== undefined) accountUpdate.email = stu.email;
      }
      if (input.status === "SUSPENDED") {
        accountUpdate.status = "SUSPENDED";
        await tx.authSession.updateMany({
          where: { accountId: existing.portalAccount.accountId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      } else if (input.status === "ACTIVE" && existing.status === "SUSPENDED") {
        accountUpdate.status = "ACTIVE";
      }
      if (Object.keys(accountUpdate).length > 0) {
        await tx.userAccount.update({
          where: { id: existing.portalAccount.accountId },
          data: accountUpdate,
        });
      }
    }

    return { student: stu, previousStatus: existing.status };
  });

  const actionType =
    input.status === "SUSPENDED" && result.previousStatus !== "SUSPENDED"
      ? "STUDENT_SUSPENDED"
      : input.status === "ACTIVE" && result.previousStatus === "SUSPENDED"
        ? "STUDENT_REACTIVATED"
        : "STUDENT_PROFILE_UPDATED";

  await recordBranchAudit(actor, branchId, {
    actionType,
    severity: actionType === "STUDENT_SUSPENDED" ? "WARNING" : "INFO",
    targetType: "STUDENT",
    targetId: result.student.id,
    summary:
      actionType === "STUDENT_SUSPENDED"
        ? `Suspended student ${result.student.firstName} ${result.student.lastName} (${result.student.admissionNumber})${
            result.student.suspensionReason ? ` — Reason: ${result.student.suspensionReason}` : ""
          }`
        : actionType === "STUDENT_REACTIVATED"
          ? `Reactivated suspended student ${result.student.firstName} ${result.student.lastName} (${result.student.admissionNumber})`
          : `Updated student profile for ${result.student.firstName} ${result.student.lastName} (${result.student.admissionNumber})`,
  });

  return result.student;
}

export async function deleteStudent(
  actor: AuthAccountDto,
  studentId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const deleted = await prisma.$transaction(async (tx) => {
    const existing = await tx.student.findFirst({
      where: { id: studentId, branchId },
      include: {
        portalAccount: { select: { id: true, accountId: true } },
        _count: { select: { promotionRecords: true } },
        enrollments: {
          include: {
            promotionRecordsAsTarget: { select: { id: true } },
            _count: {
              select: {
                promotionRecordsAsSource: true,
                reportCardComments: true,
                generatedReportCards: true,
                cumulativeResultSnapshots: true,
                annualResults: true,
                termEnrollmentCharges: true,
              },
            },
            subjectResults: {
              select: {
                id: true,
                subjectTermStatus: true,
                resultSheet: { select: { status: true } },
                _count: { select: { assessmentScores: true } },
              },
            },
          },
        },
      },
    });
    if (!existing) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student not found in branch");
    }

    await assertCanManageBranchStudent(actor, tx, branchId, existing.id, [
      PERMISSIONS.STUDENTS_UPDATE,
      PERMISSIONS.STUDENTS_CREATE,
      PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
    ]);

    const hasBillingOrReportDeps =
      existing._count.promotionRecords > 0 ||
      existing.enrollments.some(
        (enr) =>
          Boolean(enr.promotionRecordsAsTarget) ||
          enr._count.promotionRecordsAsSource > 0 ||
          enr._count.reportCardComments > 0 ||
          enr._count.generatedReportCards > 0 ||
          enr._count.cumulativeResultSnapshots > 0 ||
          enr._count.annualResults > 0 ||
          enr._count.termEnrollmentCharges > 0,
      );

    if (hasBillingOrReportDeps) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `Cannot delete ${existing.firstName} ${existing.lastName} (${existing.admissionNumber}) because billing charges, promotions, or report cards already reference them. Use Withdraw or Suspend instead.`,
      );
    }

    const editableStatuses = new Set(["DRAFT", "RETURNED_FOR_CORRECTION", "REOPENED"]);
    const hasLockedOrScoredResults = existing.enrollments.some((enr) =>
      enr.subjectResults.some(
        (sr) =>
          sr.subjectTermStatus !== "MISSING" ||
          sr._count.assessmentScores > 0 ||
          !editableStatuses.has(sr.resultSheet.status),
      ),
    );
    if (hasLockedOrScoredResults) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `Cannot delete ${existing.firstName} ${existing.lastName} (${existing.admissionNumber}) because result scores or locked result sheets already reference them. Use Withdraw or Suspend instead.`,
      );
    }

    const enrollmentIds = existing.enrollments.map((e) => e.id);
    if (enrollmentIds.length > 0) {
      await tx.studentSubjectResult.deleteMany({
        where: { branchId, studentEnrollmentId: { in: enrollmentIds } },
      });
      await tx.studentClassPlacement.deleteMany({
        where: { branchId, studentEnrollmentId: { in: enrollmentIds } },
      });
      await tx.studentEnrollment.deleteMany({
        where: { branchId, id: { in: enrollmentIds } },
      });
    }

    if (existing.portalAccount) {
      const portalAccId = existing.portalAccount.accountId;
      await tx.studentPortalAccount.delete({
        where: { id: existing.portalAccount.id },
      });
      await tx.authSession.deleteMany({ where: { accountId: portalAccId } });
      await tx.inAppNotification.deleteMany({ where: { recipientAccountId: portalAccId } });
      await tx.accountRole.deleteMany({ where: { accountId: portalAccId } });
      await tx.userAccount.delete({ where: { id: portalAccId } });
    }

    await tx.student.delete({ where: { id: existing.id } });

    return existing;
  });

  await recordBranchAudit(actor, branchId, {
    actionType: "STUDENT_DELETED",
    severity: "WARNING",
    targetType: "STUDENT",
    targetId: deleted.id,
    summary: `Deleted student ${deleted.firstName} ${deleted.lastName} (${deleted.admissionNumber})`,
  });

  return { removed: true, id: deleted.id };
}
