import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AssignClassTeacherDto,
  type AssignSubjectTeacherDto,
  type AuthAccountDto,
  type CreateTeacherDto,
  type CreateTeachingRequestDto,
  type ReviewTeachingRequestDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { hashPassword } from "../../security/password.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { allocateUniqueUsername } from "../../security/username.js";
import { parseIsoDateUtc } from "../academics/academics.service.js";
import { recordBranchAudit } from "../platform/audit.service.js";

export async function listTeachers(actor: AuthAccountDto, requestedBranchId?: string) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.teacherProfile.findMany({
    where: { branchId },
    include: {
      account: {
        select: {
          id: true,
          username: true,
          fullName: true,
          email: true,
          phoneNumber: true,
          status: true,
          accountRoles: { include: { role: { select: { id: true, name: true } } } },
        },
      },
      classTeacherAssignments: {
        where: { status: "ACTIVE" },
        include: {
          schoolClass: { select: { id: true, name: true } },
          classArm: { select: { id: true, name: true } },
          academicSession: { select: { id: true, name: true } },
        },
      },
      teachingAssignments: {
        where: { status: "ACTIVE" },
        include: {
          classSubject: {
            include: {
              schoolClass: { select: { id: true, name: true } },
              subject: { select: { id: true, name: true, code: true } },
            },
          },
          classArm: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function createTeacherWithAccount(
  actor: AuthAccountDto,
  input: CreateTeacherDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  const passwordHash = await hashPassword(input.password);

  const created = await prisma.$transaction(async (tx) => {
    let roles = await tx.role.findMany({
      where: {
        branchId,
        scopeType: "BRANCH",
        name: { in: input.roleNames },
      },
      select: { id: true, name: true },
    });

    if (roles.length === 0) {
      roles = await tx.role.findMany({
        where: {
          branchId,
          scopeType: "BRANCH",
          name: { in: ["Class & Subject Teacher", "Class Teacher", "Subject Teacher"] },
        },
        select: { id: true, name: true },
      });
    }

    if (roles.length === 0) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "Required system teacher role(s) are not initialized on this branch",
      );
    }

    const username = await allocateUniqueUsername(tx, input.fullName, input.username);
    const account = await tx.userAccount.create({
      data: {
        username,
        fullName: input.fullName,
        email: input.email ?? null,
        phoneNumber: input.phoneNumber ?? null,
        passwordHash,
        scopeType: "BRANCH",
        branchId,
        status: "ACTIVE",
      },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        status: true,
      },
    });

    await tx.accountRole.createMany({
      data: roles.map((r) => ({
        accountId: account.id,
        roleId: r.id,
        assignedByAccountId: actor.id,
      })),
    });

    const profile = await tx.teacherProfile.create({
      data: {
        branchId,
        accountId: account.id,
        employeeNumber: input.employeeNumber ?? null,
        jobTitle: input.jobTitle ?? null,
        employmentType: input.employmentType ?? null,
        hireDate: input.hireDate ? parseIsoDateUtc(input.hireDate) : null,
      },
    });

    return { account, teacherProfile: profile, roles };
  });

  await recordBranchAudit(actor, branchId, {
    actionType: "TEACHER_CREATED",
    targetType: "TEACHER",
    targetId: created.teacherProfile.id,
    summary: `Onboarded teacher ${created.account.fullName} (@${created.account.username})`,
  });

  return created;
}

export async function getTeacherWorkspace(actor: AuthAccountDto) {
  if (actor.scopeType !== "BRANCH" || !actor.branchId) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Teacher workspace is only available to branch accounts",
    );
  }

  const prisma = getPrismaClient();
  const profile = await prisma.teacherProfile.findFirst({
    where: { branchId: actor.branchId, accountId: actor.id },
    include: {
      classTeacherAssignments: {
        where: { status: "ACTIVE" },
        include: {
          schoolClass: { select: { id: true, name: true, code: true } },
          classArm: { select: { id: true, name: true } },
          academicSession: { select: { id: true, name: true, status: true } },
        },
      },
      teachingAssignments: {
        where: { status: "ACTIVE" },
        include: {
          classSubject: {
            include: {
              schoolClass: { select: { id: true, name: true } },
              subject: { select: { id: true, name: true, code: true } },
              academicSession: { select: { id: true, name: true, status: true } },
            },
          },
          classArm: { select: { id: true, name: true } },
        },
      },
      teachingAssignmentRequests: {
        include: {
          classSubject: {
            include: {
              schoolClass: { select: { id: true, name: true } },
              subject: { select: { id: true, name: true, code: true } },
            },
          },
          classArm: { select: { id: true, name: true } },
        },
        orderBy: { requestedAt: "desc" },
      },
    },
  });

  if (!profile) {
    throw new ApiHttpError(
      404,
      ERROR_CODES.NOT_FOUND,
      "No teacher profile is linked to the active account",
    );
  }

  // Also fetch PENDING requests targeted to classes overseen by this Class Teacher
  const overseenFilters = profile.classTeacherAssignments.map((cta) => ({
    classSubject: {
      schoolClassId: cta.schoolClassId,
      academicSessionId: cta.academicSessionId,
    },
    ...(cta.classArmId ? { classArmId: cta.classArmId } : {}),
  }));

  const incomingRequests =
    overseenFilters.length > 0
      ? await prisma.teachingAssignmentRequest.findMany({
          where: {
            branchId: actor.branchId,
            status: "PENDING",
            OR: overseenFilters,
          },
          include: {
            teacherProfile: {
              include: { account: { select: { id: true, fullName: true, username: true } } },
            },
            classSubject: {
              include: {
                schoolClass: { select: { id: true, name: true } },
                subject: { select: { id: true, name: true, code: true } },
              },
            },
            classArm: { select: { id: true, name: true } },
          },
          orderBy: { requestedAt: "asc" },
        })
      : [];

  return { profile, incomingRequests };
}

export async function assignClassTeacher(
  actor: AuthAccountDto,
  input: AssignClassTeacherDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  const targetArmId = input.classArmId ?? null;

  const [teacher, schoolClass, academicSession] = await Promise.all([
    prisma.teacherProfile.findFirst({
      where: { id: input.teacherProfileId, branchId },
      include: { account: { select: { fullName: true } } },
    }),
    prisma.schoolClass.findFirst({
      where: { id: input.schoolClassId, branchId },
      select: { id: true, name: true },
    }),
    prisma.academicSession.findFirst({
      where: { id: input.academicSessionId, branchId },
      select: { id: true, name: true },
    }),
  ]);

  if (!teacher) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Selected teacher does not belong to this branch.",
    );
  }
  if (!schoolClass) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Selected class does not belong to this branch.",
    );
  }
  if (!academicSession) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Selected academic session does not belong to this branch.",
    );
  }

  let targetArmName: string | null = null;
  if (targetArmId) {
    const arm = await prisma.classArm.findFirst({
      where: { id: targetArmId, branchId, schoolClassId: schoolClass.id },
      select: { id: true, name: true },
    });
    if (!arm) {
      throw new ApiHttpError(
        422,
        ERROR_CODES.CONSTRAINT_VIOLATION,
        `Selected class arm does not belong to ${schoolClass.name} in this branch.`,
      );
    }
    targetArmName = arm.name;
  }

  const overlapping = await prisma.classTeacherAssignment.findFirst({
    where: {
      branchId,
      academicSessionId: input.academicSessionId,
      schoolClassId: input.schoolClassId,
      status: "ACTIVE",
      ...(targetArmId
        ? { OR: [{ classArmId: null }, { classArmId: targetArmId }] }
        : {}),
    },
    include: {
      teacherProfile: {
        include: { account: { select: { fullName: true } } },
      },
      classArm: { select: { name: true } },
    },
  });

  if (overlapping) {
    const classLabel = targetArmName ? `${schoolClass.name} (${targetArmName})` : schoolClass.name;
    const existingScopeLabel = overlapping.classArm
      ? `${schoolClass.name} (${overlapping.classArm.name})`
      : schoolClass.name;
    const existingHolder = overlapping.teacherProfile.account.fullName;

    if (overlapping.teacherProfileId === input.teacherProfileId) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `${teacher.account.fullName} is already assigned as Class Teacher for ${existingScopeLabel} in ${academicSession.name}.`,
      );
    }

    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      `${existingScopeLabel} already has an active Class Teacher (${existingHolder}) for ${academicSession.name}. End that assignment before assigning ${classLabel} to another teacher.`,
    );
  }

  const created = await prisma.classTeacherAssignment.create({
    data: {
      branchId,
      teacherProfileId: input.teacherProfileId,
      schoolClassId: input.schoolClassId,
      classArmId: targetArmId,
      academicSessionId: input.academicSessionId,
      assignedByAccountId: actor.id,
      effectiveFrom: parseIsoDateUtc(input.effectiveFrom),
      status: "ACTIVE",
    },
    include: {
      schoolClass: { select: { id: true, name: true } },
      classArm: { select: { id: true, name: true } },
      academicSession: { select: { id: true, name: true } },
    },
  });

  await recordBranchAudit(actor, branchId, {
    actionType: "CLASS_TEACHER_ASSIGNED",
    targetType: "CLASS_TEACHER_ASSIGNMENT",
    targetId: created.id,
    summary: `Assigned ${teacher.account.fullName} as Class Teacher for ${created.schoolClass.name} (${created.academicSession.name})`,
  });

  return created;
}

export async function endClassTeacherAssignment(
  actor: AuthAccountDto,
  assignmentId: string,
  effectiveToStr: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();
  const existing = await prisma.classTeacherAssignment.findFirst({
    where: { id: assignmentId, branchId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Class teacher assignment not found");
  }

  return prisma.classTeacherAssignment.update({
    where: { id: existing.id },
    data: {
      effectiveTo: parseIsoDateUtc(effectiveToStr),
      status: "ENDED",
    },
  });
}

export async function assignSubjectTeacher(
  actor: AuthAccountDto,
  input: AssignSubjectTeacherDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  const targetArmId = input.classArmId ?? null;

  const [teacher, classSubject] = await Promise.all([
    prisma.teacherProfile.findFirst({
      where: { id: input.teacherProfileId, branchId },
      include: { account: { select: { fullName: true } } },
    }),
    prisma.classSubject.findFirst({
      where: { id: input.classSubjectId, branchId },
      include: {
        schoolClass: { select: { id: true, name: true } },
        subject: { select: { id: true, name: true, code: true } },
        academicSession: { select: { id: true, name: true } },
      },
    }),
  ]);

  if (!teacher) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Selected teacher does not belong to this branch.",
    );
  }
  if (!classSubject) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Selected class subject offering does not belong to this branch.",
    );
  }

  let targetArmName: string | null = null;
  if (targetArmId) {
    const arm = await prisma.classArm.findFirst({
      where: { id: targetArmId, branchId, schoolClassId: classSubject.schoolClass.id },
      select: { id: true, name: true },
    });
    if (!arm) {
      throw new ApiHttpError(
        422,
        ERROR_CODES.CONSTRAINT_VIOLATION,
        `Selected class arm does not belong to ${classSubject.schoolClass.name} in this branch.`,
      );
    }
    targetArmName = arm.name;
  }

  const overlapping = await prisma.teachingAssignment.findFirst({
    where: {
      branchId,
      classSubjectId: input.classSubjectId,
      status: "ACTIVE",
      ...(targetArmId
        ? { OR: [{ classArmId: null }, { classArmId: targetArmId }] }
        : {}),
    },
    include: {
      teacherProfile: {
        include: { account: { select: { fullName: true } } },
      },
      classArm: { select: { name: true } },
    },
  });

  if (overlapping) {
    const subjectLabel = `${classSubject.subject.name} (${classSubject.subject.code})`;
    const classLabel = targetArmName
      ? `${classSubject.schoolClass.name} (${targetArmName})`
      : classSubject.schoolClass.name;
    const existingScopeLabel = overlapping.classArm
      ? `${classSubject.schoolClass.name} (${overlapping.classArm.name})`
      : classSubject.schoolClass.name;
    const existingHolder = overlapping.teacherProfile.account.fullName;

    if (overlapping.teacherProfileId === input.teacherProfileId) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `${teacher.account.fullName} is already assigned to teach ${subjectLabel} in ${existingScopeLabel}.`,
      );
    }

    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      `${subjectLabel} in ${existingScopeLabel} (${classSubject.academicSession.name}) is already assigned to ${existingHolder}. End that teaching assignment before assigning ${classLabel} to another teacher.`,
    );
  }

  const created = await prisma.teachingAssignment.create({
    data: {
      branchId,
      teacherProfileId: input.teacherProfileId,
      classSubjectId: input.classSubjectId,
      classArmId: targetArmId,
      assignedByAccountId: actor.id,
      assignmentSource: "DIRECT",
      effectiveFrom: parseIsoDateUtc(input.effectiveFrom),
      status: "ACTIVE",
    },
    include: {
      classSubject: {
        include: {
          schoolClass: { select: { id: true, name: true } },
          subject: { select: { id: true, name: true, code: true } },
        },
      },
      classArm: { select: { id: true, name: true } },
    },
  });

  await recordBranchAudit(actor, branchId, {
    actionType: "SUBJECT_TEACHER_ASSIGNED",
    targetType: "TEACHING_ASSIGNMENT",
    targetId: created.id,
    summary: `Assigned ${teacher.account.fullName} to ${created.classSubject.schoolClass.name} ${created.classSubject.subject.name}`,
  });

  return created;
}

export async function endTeachingAssignment(
  actor: AuthAccountDto,
  assignmentId: string,
  effectiveToStr: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();
  const existing = await prisma.teachingAssignment.findFirst({
    where: { id: assignmentId, branchId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Teaching assignment not found");
  }

  return prisma.teachingAssignment.update({
    where: { id: existing.id },
    data: {
      effectiveTo: parseIsoDateUtc(effectiveToStr),
      status: "ENDED",
    },
  });
}

export async function submitTeachingRequest(
  actor: AuthAccountDto,
  input: CreateTeachingRequestDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  const profile = await prisma.teacherProfile.findFirst({
    where: { branchId, accountId: actor.id },
    select: { id: true },
  });
  if (!profile) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only teachers with a branch teacher profile can submit teaching requests",
    );
  }

  return prisma.teachingAssignmentRequest.create({
    data: {
      branchId,
      teacherProfileId: profile.id,
      classSubjectId: input.classSubjectId,
      classArmId: input.classArmId ?? null,
      requestMessage: input.requestMessage ?? null,
      status: "PENDING",
    },
  });
}

export async function reviewTeachingRequest(
  actor: AuthAccountDto,
  requestId: string,
  input: ReviewTeachingRequestDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const created = await prisma.$transaction(async (tx) => {
    const reqRecord = await tx.teachingAssignmentRequest.findFirst({
      where: { id: requestId, branchId },
      include: {
        classSubject: {
          include: {
            academicSession: { select: { id: true, startDate: true, endDate: true } },
          },
        },
      },
    });
    if (!reqRecord) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Teaching request not found");
    }
    if (reqRecord.status !== "PENDING") {
      throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "Teaching request has already been reviewed");
    }

    const updated = await tx.teachingAssignmentRequest.update({
      where: { id: reqRecord.id },
      data: {
        status: input.decision,
        reviewedByAccountId: actor.id,
        reviewedAt: new Date(),
        reviewNote: input.reviewNote ?? null,
      },
    });

    let assignment = null;
    if (input.decision === "APPROVED") {
      const effectiveFrom = input.effectiveFrom
        ? parseIsoDateUtc(input.effectiveFrom)
        : reqRecord.classSubject.academicSession.startDate;

      assignment = await tx.teachingAssignment.create({
        data: {
          branchId,
          teacherProfileId: reqRecord.teacherProfileId,
          classSubjectId: reqRecord.classSubjectId,
          classArmId: reqRecord.classArmId,
          assignedByAccountId: actor.id,
          assignmentSource: "APPROVED_REQUEST",
          effectiveFrom,
          status: "ACTIVE",
        },
      });
    }

    return { request: updated, assignment };
  });
}
