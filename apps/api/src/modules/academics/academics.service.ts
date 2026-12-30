import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  PERMISSIONS,
  type AssignClassSubjectDto,
  type AuthAccountDto,
  type CreateAcademicSessionDto,
  type CreateAcademicTermDto,
  type CreateClassArmDto,
  type CreateClassSubjectOfferingDto,
  type CreateSchoolClassDto,
  type CreateSubjectDto,
  type ReorderSchoolClassesDto,
  type UpdateAcademicSessionDto,
  type UpdateAcademicTermDto,
  type UpdateSchoolClassDto,
  type UpdateSubjectDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { recordPlatformAudit, type AuditSeverity } from "../platform/audit.service.js";
import {
  assertOrganizationWriteOperationsAllowed,
  syncActiveEnrollmentsForTermTx,
  syncBillingPeriodDatesForTermTx,
} from "../saas/billing.service.js";

async function recordAcademicAudit(
  actor: AuthAccountDto,
  branchId: string,
  params: {
    actionType: string;
    severity?: AuditSeverity;
    targetType: string;
    targetId?: string | null;
    summary: string;
    metadata?: Record<string, unknown>;
  },
) {
  let organizationId = actor.organizationId ?? null;
  if (!organizationId) {
    const branch = await getPrismaClient().branch.findUnique({
      where: { id: branchId },
      select: { organizationId: true },
    });
    organizationId = branch?.organizationId ?? null;
  }
  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId,
    branchId,
    actionType: params.actionType,
    severity: params.severity ?? "INFO",
    targetType: params.targetType,
    targetId: params.targetId ?? null,
    summary: params.summary,
    metadata: params.metadata ?? null,
  });
}

export function parseIsoDateUtc(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00.000Z`);
}

export async function listSessions(actor: AuthAccountDto, requestedBranchId?: string) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.academicSession.findMany({
    where: { branchId },
    include: {
      terms: { orderBy: { sequenceNumber: "asc" } },
      _count: { select: { studentEnrollments: true, classSubjects: true } },
    },
    orderBy: [{ startDate: "desc" }],
  });
}

async function copyClassSubjectsToSessionTx(
  tx: Parameters<Parameters<ReturnType<typeof getPrismaClient>["$transaction"]>[0]>[0],
  branchId: string,
  targetSessionId: string,
  preferredSourceSessionId?: string,
) {
  let sourceSessionId = preferredSourceSessionId ?? null;
  if (!sourceSessionId) {
    const candidate = await tx.academicSession.findFirst({
      where: {
        branchId,
        id: { not: targetSessionId },
        classSubjects: { some: { status: "ACTIVE" } },
      },
      orderBy: [{ status: "asc" }, { startDate: "desc" }],
      select: { id: true },
    });
    sourceSessionId = candidate?.id ?? null;
  }
  if (!sourceSessionId || sourceSessionId === targetSessionId) return 0;

  const sourceOfferings = await tx.classSubject.findMany({
    where: { branchId, academicSessionId: sourceSessionId, status: "ACTIVE" },
    select: { schoolClassId: true, subjectId: true, displayOrder: true },
  });
  if (sourceOfferings.length === 0) return 0;

  const result = await tx.classSubject.createMany({
    data: sourceOfferings.map((item) => ({
      branchId,
      schoolClassId: item.schoolClassId,
      subjectId: item.subjectId,
      academicSessionId: targetSessionId,
      displayOrder: item.displayOrder,
      status: "ACTIVE",
    })),
    skipDuplicates: true,
  });
  return result.count;
}

export { copyClassSubjectsToSessionTx };

async function carryOverTeacherAssignmentsToSessionTx(
  tx: Parameters<Parameters<ReturnType<typeof getPrismaClient>["$transaction"]>[0]>[0],
  branchId: string,
  targetSessionId: string,
  targetStartDate: Date,
  actorAccountId: string,
  preferredSourceSessionId?: string,
) {
  let sourceSessionId = preferredSourceSessionId ?? null;
  if (!sourceSessionId) {
    const candidate = await tx.academicSession.findFirst({
      where: {
        branchId,
        id: { not: targetSessionId },
        OR: [
          { classTeacherAssignments: { some: { status: "ACTIVE" } } },
          { classSubjects: { some: { teachingAssignments: { some: { status: "ACTIVE" } } } } },
        ],
      },
      orderBy: [{ status: "asc" }, { startDate: "desc" }],
      select: { id: true },
    });
    sourceSessionId = candidate?.id ?? null;
  }
  if (!sourceSessionId || sourceSessionId === targetSessionId) {
    return { classTeachersCopied: 0, subjectTeachersCopied: 0 };
  }

  const [sourceCtas, existingTargetCtas] = await Promise.all([
    tx.classTeacherAssignment.findMany({
      where: {
        branchId,
        academicSessionId: sourceSessionId,
        status: "ACTIVE",
        teacherProfile: { account: { status: "ACTIVE" } },
      },
      select: {
        teacherProfileId: true,
        schoolClassId: true,
        classArmId: true,
      },
    }),
    tx.classTeacherAssignment.findMany({
      where: { branchId, academicSessionId: targetSessionId, status: "ACTIVE" },
      select: { schoolClassId: true, classArmId: true, teacherProfileId: true },
    }),
  ]);

  const existingCtaKeys = new Set(
    existingTargetCtas.map((c) => `${c.schoolClassId}:${c.classArmId ?? ""}`),
  );
  const existingTeacherIds = new Set(existingTargetCtas.map((c) => c.teacherProfileId));
  const ctasToCreate = sourceCtas.filter(
    (c) =>
      !existingCtaKeys.has(`${c.schoolClassId}:${c.classArmId ?? ""}`) &&
      !existingTeacherIds.has(c.teacherProfileId),
  );
  if (ctasToCreate.length > 0) {
    await tx.classTeacherAssignment.createMany({
      data: ctasToCreate.map((c) => ({
        branchId,
        teacherProfileId: c.teacherProfileId,
        schoolClassId: c.schoolClassId,
        classArmId: c.classArmId,
        academicSessionId: targetSessionId,
        assignedByAccountId: actorAccountId,
        effectiveFrom: targetStartDate,
        effectiveTo: null,
        status: "ACTIVE",
      })),
    });
  }

  const [sourceTas, targetSubjects, existingTargetTas] = await Promise.all([
    tx.teachingAssignment.findMany({
      where: {
        branchId,
        status: "ACTIVE",
        classSubject: { academicSessionId: sourceSessionId },
        teacherProfile: { account: { status: "ACTIVE" } },
      },
      select: {
        teacherProfileId: true,
        classArmId: true,
        assignmentSource: true,
        classSubject: { select: { schoolClassId: true, subjectId: true } },
      },
    }),
    tx.classSubject.findMany({
      where: { branchId, academicSessionId: targetSessionId, status: "ACTIVE" },
      select: { id: true, schoolClassId: true, subjectId: true },
    }),
    tx.teachingAssignment.findMany({
      where: {
        branchId,
        status: "ACTIVE",
        classSubject: { academicSessionId: targetSessionId },
      },
      select: { classSubjectId: true, classArmId: true },
    }),
  ]);

  const targetCsMap = new Map(
    targetSubjects.map((cs) => [`${cs.schoolClassId}:${cs.subjectId}`, cs.id]),
  );
  const existingTaKeys = new Set(
    existingTargetTas.map((t) => `${t.classSubjectId}:${t.classArmId ?? ""}`),
  );

  const tasToCreate: Array<{
    branchId: string;
    teacherProfileId: string;
    classSubjectId: string;
    classArmId: string | null;
    assignedByAccountId: string;
    assignmentSource: (typeof sourceTas)[number]["assignmentSource"];
    effectiveFrom: Date;
    effectiveTo: null;
    status: "ACTIVE";
  }> = [];

  for (const ta of sourceTas) {
    const targetCsId = targetCsMap.get(
      `${ta.classSubject.schoolClassId}:${ta.classSubject.subjectId}`,
    );
    if (!targetCsId) continue;
    const key = `${targetCsId}:${ta.classArmId ?? ""}`;
    if (existingTaKeys.has(key)) continue;
    existingTaKeys.add(key);
    tasToCreate.push({
      branchId,
      teacherProfileId: ta.teacherProfileId,
      classSubjectId: targetCsId,
      classArmId: ta.classArmId,
      assignedByAccountId: actorAccountId,
      assignmentSource: ta.assignmentSource,
      effectiveFrom: targetStartDate,
      effectiveTo: null,
      status: "ACTIVE",
    });
  }

  if (tasToCreate.length > 0) {
    await tx.teachingAssignment.createMany({ data: tasToCreate });
  }

  return {
    classTeachersCopied: ctasToCreate.length,
    subjectTeachersCopied: tasToCreate.length,
  };
}

export { carryOverTeacherAssignmentsToSessionTx };

export async function createSession(actor: AuthAccountDto, input: CreateAcademicSessionDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const startDate = parseIsoDateUtc(input.startDate);
  const endDate = parseIsoDateUtc(input.endDate);
  if (startDate >= endDate) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Session endDate must be strictly after startDate",
    );
  }

  const prisma = getPrismaClient();
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { organizationId: true },
  });
  if (!branch) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Branch not found");
  }
  await assertOrganizationWriteOperationsAllowed(prisma, branch.organizationId);

  const duplicateByName = await prisma.academicSession.findFirst({
    where: { branchId, name: input.name },
    select: { id: true, name: true },
  });
  if (duplicateByName) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `Academic session "${input.name}" already exists in this branch.`,
    );
  }
  if (input.code) {
    const duplicateByCode = await prisma.academicSession.findFirst({
      where: { branchId, code: input.code },
      select: { id: true, code: true },
    });
    if (duplicateByCode) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `Academic session code "${input.code}" is already in use in this branch.`,
      );
    }
  }

  if (input.activateImmediately) {
    const activeOther = await prisma.academicSession.findFirst({
      where: { branchId, status: "ACTIVE" },
      select: { id: true, name: true },
    });
    if (activeOther) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `Cannot activate "${input.name}" while "${activeOther.name}" is still ACTIVE. Create it without activating or complete "${activeOther.name}" first.`,
      );
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    const row = await tx.academicSession.create({
      data: {
        branchId,
        name: input.name,
        code: input.code ?? null,
        startDate,
        endDate,
        status: input.activateImmediately ? "ACTIVE" : "DRAFT",
        createdByAccountId: actor.id,
      },
    });
    await copyClassSubjectsToSessionTx(tx, branchId, row.id);
    return row;
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "ACADEMIC_SESSION_CREATED",
    targetType: "AcademicSession",
    targetId: created.id,
    summary: `Created academic session "${created.name}" (${created.status})`,
  });

  return created;
}

export async function updateSession(
  actor: AuthAccountDto,
  sessionId: string,
  input: UpdateAcademicSessionDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.academicSession.findFirst({
    where: { id: sessionId, branchId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic session not found in branch");
  }

  const nextStart = input.startDate ? parseIsoDateUtc(input.startDate) : existing.startDate;
  const nextEnd = input.endDate ? parseIsoDateUtc(input.endDate) : existing.endDate;
  if (nextStart >= nextEnd) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Session endDate must be strictly after startDate",
    );
  }

  if (input.name && input.name !== existing.name) {
    const duplicate = await prisma.academicSession.findFirst({
      where: { branchId, name: input.name, id: { not: existing.id } },
      select: { id: true },
    });
    if (duplicate) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `Academic session "${input.name}" already exists in this branch.`,
      );
    }
  }

  const updated = await prisma.academicSession.update({
    where: { id: existing.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.startDate !== undefined ? { startDate: nextStart } : {}),
      ...(input.endDate !== undefined ? { endDate: nextEnd } : {}),
    },
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "ACADEMIC_SESSION_UPDATED",
    targetType: "AcademicSession",
    targetId: updated.id,
    summary: `Updated academic session "${updated.name}" (${updated.startDate.toISOString().slice(0, 10)} → ${updated.endDate.toISOString().slice(0, 10)})`,
  });

  return updated;
}

export async function activateSession(
  actor: AuthAccountDto,
  sessionId: string,
  completePreviousActive: boolean,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const branchRecord = await prisma.branch.findUniqueOrThrow({
    where: { id: branchId },
    select: { organizationId: true },
  });
  await assertOrganizationWriteOperationsAllowed(prisma, branchRecord.organizationId);

  const activated = await prisma.$transaction(async (tx) => {
    const target = await tx.academicSession.findFirst({
      where: { id: sessionId, branchId },
    });
    if (!target) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic session not found in branch");
    }
    if (target.status === "ARCHIVED") {
      throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "Archived session cannot be activated");
    }

    const activeBefore = await tx.academicSession.findFirst({
      where: { branchId, status: "ACTIVE", id: { not: sessionId } },
      select: { id: true, name: true },
    });

    if (completePreviousActive) {
      const activePrevSessions = await tx.academicSession.findMany({
        where: { branchId, status: "ACTIVE", id: { not: sessionId } },
        select: { id: true },
      });
      if (activePrevSessions.length > 0) {
        const prevIds = activePrevSessions.map((s) => s.id);
        await tx.academicTerm.updateMany({
          where: { branchId, academicSessionId: { in: prevIds }, status: "ACTIVE" },
          data: { status: "COMPLETED" },
        });
        await tx.academicSession.updateMany({
          where: { id: { in: prevIds } },
          data: { status: "COMPLETED" },
        });
      }
    } else if (activeBefore) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `Cannot activate "${target.name}" while "${activeBefore.name}" is still ACTIVE.`,
      );
    }

    await copyClassSubjectsToSessionTx(tx, branchId, target.id, activeBefore?.id);
    await carryOverTeacherAssignmentsToSessionTx(
      tx,
      branchId,
      target.id,
      target.startDate,
      actor.id,
      activeBefore?.id,
    );

    return tx.academicSession.update({
      where: { id: target.id },
      data: { status: "ACTIVE" },
    });
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "ACADEMIC_SESSION_ACTIVATED",
    targetType: "AcademicSession",
    targetId: activated.id,
    summary: `Activated academic session "${activated.name}"`,
  });

  return activated;
}

export async function completeSession(
  actor: AuthAccountDto,
  sessionId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.academicSession.findFirst({
    where: { id: sessionId, branchId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic session not found in branch");
  }

  const completed = await prisma.$transaction(async (tx) => {
    await tx.academicTerm.updateMany({
      where: { branchId, academicSessionId: existing.id, status: "ACTIVE" },
      data: { status: "COMPLETED" },
    });
    return tx.academicSession.update({
      where: { id: existing.id },
      data: { status: "COMPLETED" },
    });
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "ACADEMIC_SESSION_COMPLETED",
    targetType: "AcademicSession",
    targetId: completed.id,
    summary: `Marked academic session "${completed.name}" as COMPLETED`,
  });

  return completed;
}

export async function getSessionCompletionReadiness(
  actor: AuthAccountDto,
  sessionId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const session = await prisma.academicSession.findFirst({
    where: { id: sessionId, branchId },
    select: { id: true, name: true, status: true, startDate: true },
  });
  if (!session) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic session not found in branch");
  }

  const pendingEnrollments = await prisma.studentEnrollment.findMany({
    where: {
      branchId,
      academicSessionId: session.id,
      status: "ACTIVE",
      student: {
        status: "ACTIVE",
        enrollments: {
          none: {
            branchId,
            academicSessionId: { not: session.id },
            academicSession: { startDate: { gt: session.startDate } },
          },
        },
      },
    },
    select: {
      id: true,
      classPlacements: {
        where: { effectiveTo: null },
        take: 1,
        select: {
          schoolClass: {
            select: {
              id: true,
              name: true,
              displayOrder: true,
              isGraduatingClass: true,
              allowNextClassPromotion: true,
            },
          },
        },
      },
    },
  });

  const byClass = new Map<
    string,
    {
      schoolClassId: string;
      schoolClassName: string;
      displayOrder: number | null;
      isGraduatingClass: boolean;
      allowNextClassPromotion: boolean;
      pendingCount: number;
    }
  >();

  for (const enr of pendingEnrollments) {
    const cls = enr.classPlacements[0]?.schoolClass;
    if (!cls) continue;
    const existing = byClass.get(cls.id);
    if (existing) {
      existing.pendingCount += 1;
    } else {
      byClass.set(cls.id, {
        schoolClassId: cls.id,
        schoolClassName: cls.name,
        displayOrder: cls.displayOrder ?? null,
        isGraduatingClass: cls.isGraduatingClass,
        allowNextClassPromotion: cls.allowNextClassPromotion,
        pendingCount: 1,
      });
    }
  }

  const classes = Array.from(byClass.values()).sort((a, b) => {
    if (a.displayOrder !== null && b.displayOrder !== null) {
      if (a.displayOrder !== b.displayOrder) return a.displayOrder - b.displayOrder;
    } else if (a.displayOrder !== null) {
      return -1;
    } else if (b.displayOrder !== null) {
      return 1;
    }
    return a.schoolClassName.localeCompare(b.schoolClassName, undefined, {
      numeric: true,
      sensitivity: "base",
    });
  });

  return {
    sessionId: session.id,
    sessionName: session.name,
    sessionStatus: session.status,
    totalPendingStudents: pendingEnrollments.length,
    classes,
  };
}

export async function deleteSession(
  actor: AuthAccountDto,
  sessionId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.academicSession.findFirst({
    where: { id: sessionId, branchId },
    include: {
      _count: {
        select: {
          studentEnrollments: true,
          classSubjects: true,
          classTeacherAssignments: true,
          cumulativeResultSnapshots: true,
          annualResults: true,
          reportCardGenerationBatches: true,
          generatedReportCards: true,
        },
      },
      terms: {
        select: {
          id: true,
          name: true,
          _count: {
            select: {
              promotionRecords: true,
              assessmentStructures: true,
              resultSheets: true,
              reportCardComments: true,
              reportCardGenerationBatches: true,
              generatedReportCards: true,
              termEnrollmentCharges: true,
              billingLedgerEntries: true,
              billingCredits: true,
            },
          },
        },
      },
    },
  });

  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic session not found in branch");
  }

  if (existing.status !== "DRAFT" && actor.scopeType !== "PLATFORM") {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      `Only DRAFT academic sessions can be deleted by organization or branch administrators. Contact Platform Super Admin to remove a ${existing.status.toLowerCase()} session.`,
    );
  }

  const hasSessionDeps =
    existing._count.studentEnrollments > 0 ||
    existing._count.classTeacherAssignments > 0 ||
    existing._count.cumulativeResultSnapshots > 0 ||
    existing._count.annualResults > 0 ||
    existing._count.reportCardGenerationBatches > 0 ||
    existing._count.generatedReportCards > 0;

  const usedClassSubjectCount =
    existing._count.classSubjects > 0
      ? await prisma.classSubject.count({
          where: {
            academicSessionId: existing.id,
            branchId,
            OR: [
              { teachingAssignments: { some: {} } },
              { teachingAssignmentRequests: { some: {} } },
              { assessmentStructures: { some: {} } },
              { resultSheets: { some: {} } },
              { annualResultSubjects: { some: {} } },
            ],
          },
        })
      : 0;

  const hasTermDeps = existing.terms.some(
    (t) =>
      t._count.promotionRecords > 0 ||
      t._count.assessmentStructures > 0 ||
      t._count.resultSheets > 0 ||
      t._count.reportCardComments > 0 ||
      t._count.reportCardGenerationBatches > 0 ||
      t._count.generatedReportCards > 0 ||
      t._count.termEnrollmentCharges > 0 ||
      t._count.billingLedgerEntries > 0 ||
      t._count.billingCredits > 0,
  );

  if (hasSessionDeps || usedClassSubjectCount > 0 || hasTermDeps) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `Cannot delete academic session "${existing.name}" because student enrollments, teacher assignments, results, reports, or billing records already reference it.`,
    );
  }

  await prisma.$transaction(async (tx) => {
    if (existing._count.classSubjects > 0) {
      await tx.classSubject.deleteMany({
        where: { academicSessionId: existing.id, branchId },
      });
    }
    if (existing.terms.length > 0) {
      await tx.academicTerm.deleteMany({
        where: { academicSessionId: existing.id, branchId },
      });
    }
    await tx.academicSession.delete({
      where: { id: existing.id },
    });
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "ACADEMIC_SESSION_DELETED",
    severity: "WARNING",
    targetType: "AcademicSession",
    targetId: existing.id,
    summary: `Deleted academic session "${existing.name}" (${existing.terms.length} term(s))`,
    metadata: { previousStatus: existing.status, deletedTermsCount: existing.terms.length },
  });

  return {
    removed: true,
    id: existing.id,
    name: existing.name,
  };
}

export async function listSessionTerms(
  actor: AuthAccountDto,
  sessionId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.academicTerm.findMany({
    where: { branchId, academicSessionId: sessionId },
    orderBy: { sequenceNumber: "asc" },
  });
}

export async function createSessionTerm(
  actor: AuthAccountDto,
  sessionId: string,
  input: CreateAcademicTermDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const startDate = parseIsoDateUtc(input.startDate);
  const endDate = parseIsoDateUtc(input.endDate);
  if (startDate >= endDate) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Term endDate must be strictly after startDate",
    );
  }

  const prisma = getPrismaClient();
  const session = await prisma.academicSession.findFirst({
    where: { id: sessionId, branchId },
    select: { id: true, name: true, status: true, branch: { select: { organizationId: true } } },
  });
  if (!session) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic session not found in branch");
  }
  await assertOrganizationWriteOperationsAllowed(prisma, session.branch.organizationId);
  if (session.status === "COMPLETED" || session.status === "ARCHIVED") {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `Cannot add terms to ${session.name} because it is ${session.status.toLowerCase()}.`,
    );
  }

  const createdTerm = await prisma.$transaction(async (tx) => {
    const agg = await tx.academicTerm.aggregate({
      where: { academicSessionId: session.id },
      _max: { sequenceNumber: true },
    });
    const nextSequenceNumber = input.sequenceNumber ?? (agg._max.sequenceNumber ?? 0) + 1;

    if (nextSequenceNumber > 12) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "An academic session can have at most 12 terms.",
      );
    }

    const conflictingTerm = await tx.academicTerm.findFirst({
      where: {
        academicSessionId: session.id,
        OR: [{ name: input.name }, { sequenceNumber: nextSequenceNumber }],
      },
      select: { name: true, sequenceNumber: true },
    });
    if (conflictingTerm) {
      const reason =
        conflictingTerm.name === input.name
          ? `A term named "${input.name}" already exists in this session.`
          : `Sequence #${nextSequenceNumber} is already used by "${conflictingTerm.name}" in this session.`;
      throw new ApiHttpError(409, ERROR_CODES.CONFLICT, reason);
    }

    if (input.isPromotionTerm) {
      await tx.academicTerm.updateMany({
        where: { academicSessionId: session.id, isPromotionTerm: true },
        data: { isPromotionTerm: false },
      });
    }

    return tx.academicTerm.create({
      data: {
        branchId,
        academicSessionId: session.id,
        name: input.name,
        sequenceNumber: nextSequenceNumber,
        startDate,
        endDate,
        isPromotionTerm: input.isPromotionTerm,
        status: "DRAFT",
      },
    });
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "ACADEMIC_TERM_CREATED",
    targetType: "AcademicTerm",
    targetId: createdTerm.id,
    summary: `Created term "${createdTerm.name}" (#${createdTerm.sequenceNumber})`,
  });

  return createdTerm;
}

export async function updateSessionTerm(
  actor: AuthAccountDto,
  termId: string,
  input: UpdateAcademicTermDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.academicTerm.findFirst({
    where: { id: termId, branchId },
    include: {
      academicSession: { select: { name: true, startDate: true } },
      branch: { select: { organizationId: true } },
    },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic term not found in branch");
  }
  if (existing.status === "COMPLETED") {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      "Completed academic terms cannot be edited.",
    );
  }

  const nextStart = input.startDate ? parseIsoDateUtc(input.startDate) : existing.startDate;
  const nextEnd = input.endDate ? parseIsoDateUtc(input.endDate) : existing.endDate;
  if (nextStart >= nextEnd) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Term endDate must be strictly after startDate",
    );
  }

  if (
    (input.name && input.name !== existing.name) ||
    (input.sequenceNumber !== undefined && input.sequenceNumber !== existing.sequenceNumber)
  ) {
    const nextName = input.name ?? existing.name;
    const nextSeq = input.sequenceNumber ?? existing.sequenceNumber;
    const conflict = await prisma.academicTerm.findFirst({
      where: {
        academicSessionId: existing.academicSessionId,
        id: { not: existing.id },
        OR: [{ name: nextName }, { sequenceNumber: nextSeq }],
      },
      select: { name: true, sequenceNumber: true },
    });
    if (conflict) {
      const reason =
        conflict.name === nextName
          ? `A term named "${nextName}" already exists in this session.`
          : `Sequence #${nextSeq} is already used by "${conflict.name}" in this session.`;
      throw new ApiHttpError(409, ERROR_CODES.CONFLICT, reason);
    }
  }

  const updatedTerm = await prisma.$transaction(async (tx) => {
    if (input.isPromotionTerm === true) {
      await tx.academicTerm.updateMany({
        where: {
          academicSessionId: existing.academicSessionId,
          isPromotionTerm: true,
          id: { not: existing.id },
        },
        data: { isPromotionTerm: false },
      });
    }

    const updated = await tx.academicTerm.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.sequenceNumber !== undefined ? { sequenceNumber: input.sequenceNumber } : {}),
        ...(input.startDate !== undefined ? { startDate: nextStart } : {}),
        ...(input.endDate !== undefined ? { endDate: nextEnd } : {}),
        ...(input.isPromotionTerm !== undefined ? { isPromotionTerm: input.isPromotionTerm } : {}),
      },
    });

    if (
      input.startDate !== undefined ||
      input.endDate !== undefined ||
      input.sequenceNumber !== undefined
    ) {
      await syncBillingPeriodDatesForTermTx(
        tx,
        existing.branch.organizationId,
        {
          academicSession: existing.academicSession,
          sequenceNumber: updated.sequenceNumber,
          startDate: updated.startDate,
          endDate: updated.endDate,
        },
        { allowResetLockedPeriod: actor.scopeType === "PLATFORM" },
      );
    }

    return updated;
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "ACADEMIC_TERM_UPDATED",
    targetType: "AcademicTerm",
    targetId: updatedTerm.id,
    summary: `Updated term "${updatedTerm.name}" (${updatedTerm.startDate.toISOString().slice(0, 10)} → ${updatedTerm.endDate.toISOString().slice(0, 10)})`,
  });

  return updatedTerm;
}

export async function setTermStatus(
  actor: AuthAccountDto,
  termId: string,
  status: "ACTIVE" | "COMPLETED",
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  if (status === "ACTIVE") {
    const branchRecord = await prisma.branch.findUniqueOrThrow({
      where: { id: branchId },
      select: { organizationId: true },
    });
    await assertOrganizationWriteOperationsAllowed(prisma, branchRecord.organizationId);
  }

  const existing = await prisma.academicTerm.findFirst({
    where: { id: termId, branchId },
    include: {
      academicSession: { select: { id: true, name: true, status: true } },
    },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic term not found in branch");
  }
  if (existing.status === "COMPLETED" && status === "ACTIVE") {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      "Completed academic terms cannot be re-activated.",
    );
  }
  if (status === "ACTIVE" && existing.academicSession.status !== "ACTIVE") {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `Activate academic session "${existing.academicSession.name}" before activating its terms.`,
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (status === "ACTIVE") {
      await tx.academicTerm.updateMany({
        where: {
          branchId,
          status: "ACTIVE",
          id: { not: existing.id },
        },
        data: { status: "COMPLETED" },
      });
    }

    const row = await tx.academicTerm.update({
      where: { id: existing.id },
      data: { status },
    });

    if (status === "ACTIVE") {
      await syncActiveEnrollmentsForTermTx(tx, row.id, actor.id);
    }

    return row;
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: status === "ACTIVE" ? "ACADEMIC_TERM_ACTIVATED" : "ACADEMIC_TERM_COMPLETED",
    targetType: "AcademicTerm",
    targetId: updated.id,
    summary: `${status === "ACTIVE" ? "Activated" : "Completed"} academic term "${updated.name}"`,
  });

  return updated;
}

export async function listClasses(actor: AuthAccountDto, requestedBranchId?: string) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.schoolClass.findMany({
    where: { branchId },
    include: {
      arms: { orderBy: [{ displayOrder: "asc" }, { name: "asc" }] },
      defaultNextClass: { select: { id: true, name: true, code: true } },
    },
    orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
  });
}

async function resolveDefaultNextClassId(
  prisma: ReturnType<typeof getPrismaClient>,
  branchId: string,
  requestedNextClassId: string | null | undefined,
  selfClassId?: string,
): Promise<string | null> {
  if (!requestedNextClassId) return null;
  if (selfClassId && requestedNextClassId === selfClassId) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Default next class cannot point to the same class.",
    );
  }
  const target = await prisma.schoolClass.findFirst({
    where: { id: requestedNextClassId, branchId },
    select: { id: true },
  });
  if (!target) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Default next class does not belong to this branch.",
    );
  }
  return target.id;
}

export async function createClass(actor: AuthAccountDto, input: CreateSchoolClassDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  const isGraduatingClass = Boolean(input.isGraduatingClass);
  const allowNextClassPromotion = isGraduatingClass ? Boolean(input.allowNextClassPromotion) : false;
  const defaultNextClassId =
    isGraduatingClass && !allowNextClassPromotion
      ? null
      : await resolveDefaultNextClassId(prisma, branchId, input.defaultNextClassId);

  const createdClass = await prisma.schoolClass.create({
    data: {
      branchId,
      name: input.name,
      code: input.code,
      displayOrder: input.displayOrder ?? null,
      isGraduatingClass,
      allowNextClassPromotion,
      defaultNextClassId,
    },
    include: {
      arms: true,
      defaultNextClass: { select: { id: true, name: true, code: true } },
    },
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "SCHOOL_CLASS_CREATED",
    targetType: "SchoolClass",
    targetId: createdClass.id,
    summary: `Created class "${createdClass.name}"`,
  });

  return createdClass;
}

async function assertCanManageBranchClass(
  prisma: ReturnType<typeof getPrismaClient>,
  actor: AuthAccountDto,
  branchId: string,
  classId: string,
) {
  const hasAdminManage =
    actor.permissions.includes(PERMISSIONS.ACADEMICS_MANAGE) ||
    actor.permissions.includes(PERMISSIONS.BRANCHES_UPDATE) ||
    actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE);
  if (hasAdminManage) return;

  const cta = await prisma.classTeacherAssignment.findFirst({
    where: {
      branchId,
      schoolClassId: classId,
      status: "ACTIVE",
      teacherProfile: { accountId: actor.id },
    },
    select: { id: true },
  });
  if (!cta) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only branch administrators or the active Class Teacher assigned to this class can update or delete it.",
    );
  }
}

export async function updateClass(
  actor: AuthAccountDto,
  classId: string,
  input: UpdateSchoolClassDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.schoolClass.findFirst({
    where: { id: classId, branchId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Class not found in branch");
  }

  await assertCanManageBranchClass(prisma, actor, branchId, existing.id);

  const nextIsGraduating =
    input.isGraduatingClass !== undefined ? input.isGraduatingClass : existing.isGraduatingClass;
  const nextAllowNextPromotion = nextIsGraduating
    ? input.allowNextClassPromotion !== undefined
      ? input.allowNextClassPromotion
      : existing.allowNextClassPromotion
    : false;
  let nextDefaultNextClassId = existing.defaultNextClassId;
  if (input.defaultNextClassId !== undefined) {
    nextDefaultNextClassId = await resolveDefaultNextClassId(
      prisma,
      branchId,
      input.defaultNextClassId,
      existing.id,
    );
  }
  if (nextIsGraduating && !nextAllowNextPromotion) {
    nextDefaultNextClassId = null;
  }

  const updatedClass = await prisma.schoolClass.update({
    where: { id: existing.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.code !== undefined ? { code: input.code } : {}),
      ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
      isGraduatingClass: nextIsGraduating,
      allowNextClassPromotion: nextAllowNextPromotion,
      defaultNextClassId: nextDefaultNextClassId,
      ...(input.status !== undefined ? { status: input.status } : {}),
    },
    include: {
      arms: true,
      defaultNextClass: { select: { id: true, name: true, code: true } },
    },
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "SCHOOL_CLASS_UPDATED",
    targetType: "SchoolClass",
    targetId: updatedClass.id,
    summary: `Updated class "${updatedClass.name}" (${updatedClass.code})`,
  });

  return updatedClass;
}

export async function deleteClass(
  actor: AuthAccountDto,
  classId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.schoolClass.findFirst({
    where: { id: classId, branchId },
    include: {
      _count: {
        select: {
          studentPlacements: true,
          classSubjects: true,
          classTeacherAssignments: true,
          reportCardGenerationBatches: true,
        },
      },
      arms: {
        select: {
          id: true,
          _count: {
            select: {
              studentPlacements: true,
              classTeacherAssignments: true,
              teachingAssignments: true,
              resultSheets: true,
            },
          },
        },
      },
    },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Class not found in branch");
  }

  await assertCanManageBranchClass(prisma, actor, branchId, existing.id);

  const hasArmDeps = existing.arms.some(
    (arm) =>
      arm._count.studentPlacements > 0 ||
      arm._count.classTeacherAssignments > 0 ||
      arm._count.teachingAssignments > 0 ||
      arm._count.resultSheets > 0,
  );
  if (
    existing._count.studentPlacements > 0 ||
    existing._count.classSubjects > 0 ||
    existing._count.classTeacherAssignments > 0 ||
    existing._count.reportCardGenerationBatches > 0 ||
    hasArmDeps
  ) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `Cannot delete class "${existing.name}" because student placements, subjects, teacher assignments, or report records reference it.`,
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.schoolClass.updateMany({
      where: { branchId, defaultNextClassId: existing.id },
      data: { defaultNextClassId: null },
    });
    if (existing.arms.length > 0) {
      await tx.classArm.deleteMany({
        where: { branchId, schoolClassId: existing.id },
      });
    }
    await tx.schoolClass.delete({
      where: { id: existing.id },
    });
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "SCHOOL_CLASS_DELETED",
    severity: "WARNING",
    targetType: "SchoolClass",
    targetId: existing.id,
    summary: `Deleted class "${existing.name}" (${existing.code})`,
  });

  return { removed: true, id: existing.id };
}

export async function reorderClasses(actor: AuthAccountDto, input: ReorderSchoolClassesDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  const uniqueIds = [...new Set(input.orderedClassIds)];

  const branchClasses = await prisma.schoolClass.findMany({
    where: { branchId },
    orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
    select: { id: true },
  });
  const branchClassIdSet = new Set(branchClasses.map((c) => c.id));
  for (const id of uniqueIds) {
    if (!branchClassIdSet.has(id)) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "One or more classes do not belong to this branch.",
      );
    }
  }

  const remainingIds = branchClasses.map((c) => c.id).filter((id) => !uniqueIds.includes(id));
  const finalOrderIds = [...uniqueIds, ...remainingIds];

  await prisma.$transaction(
    finalOrderIds.map((id, index) =>
      prisma.schoolClass.update({
        where: { id },
        data: { displayOrder: index + 1 },
      }),
    ),
  );

  await recordAcademicAudit(actor, branchId, {
    actionType: "SCHOOL_CLASSES_REORDERED",
    targetType: "Branch",
    targetId: branchId,
    summary: `Reordered ${finalOrderIds.length} branch classes`,
  });

  return listClasses(actor, branchId);
}

export async function createClassArm(
  actor: AuthAccountDto,
  classId: string,
  input: CreateClassArmDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const cls = await prisma.schoolClass.findFirst({
    where: { id: classId, branchId },
    select: { id: true },
  });
  if (!cls) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Class not found in branch");
  }

  return prisma.classArm.create({
    data: {
      branchId,
      schoolClassId: cls.id,
      name: input.name,
      code: input.code ?? null,
      displayOrder: input.displayOrder ?? null,
    },
  });
}

export async function listSubjects(actor: AuthAccountDto, requestedBranchId?: string) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.subject.findMany({
    where: { branchId },
    orderBy: { name: "asc" },
  });
}

function deriveSubjectCodeBase(name: string): string {
  const cleaned = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return (cleaned || "SUBJ").slice(0, 32);
}

async function allocateUniqueSubjectCode(
  db: Pick<ReturnType<typeof getPrismaClient>, "subject">,
  branchId: string,
  subjectName: string,
  explicitCode?: string,
): Promise<string> {
  if (explicitCode && explicitCode.trim().length > 0) {
    return explicitCode.trim().toUpperCase().slice(0, 40);
  }
  const base = deriveSubjectCodeBase(subjectName);
  for (let attempt = 1; attempt <= 50; attempt += 1) {
    const candidate = attempt === 1 ? base : `${base.slice(0, 28)}_${attempt}`;
    const existing = await db.subject.findFirst({
      where: { branchId, code: candidate },
      select: { id: true },
    });
    if (!existing) {
      return candidate;
    }
  }
  return `${base.slice(0, 24)}_${Date.now().toString(36).toUpperCase()}`;
}

export async function createSubject(actor: AuthAccountDto, input: CreateSubjectDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  const code = await allocateUniqueSubjectCode(prisma, branchId, input.name, input.code);

  return prisma.subject.create({
    data: {
      branchId,
      name: input.name,
      code,
      description: input.description ?? null,
    },
  });
}

async function assertCanManageBranchSubject(
  prisma: ReturnType<typeof getPrismaClient>,
  actor: AuthAccountDto,
  branchId: string,
  subjectId: string,
) {
  const hasBranchSubjectManage =
    actor.permissions.includes(PERMISSIONS.SUBJECTS_MANAGE) ||
    actor.permissions.includes(PERMISSIONS.ACADEMICS_MANAGE) ||
    actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE);

  if (hasBranchSubjectManage) return;

  const offeringForTeacher = await prisma.classSubject.findFirst({
    where: {
      branchId,
      subjectId,
      schoolClass: {
        classTeacherAssignments: {
          some: {
            branchId,
            status: "ACTIVE",
            teacherProfile: { accountId: actor.id },
          },
        },
      },
    },
    select: { id: true },
  });
  if (!offeringForTeacher) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only Branch Administrators or an active Class Teacher whose class offers this subject can manage it.",
    );
  }
}

export async function updateSubject(
  actor: AuthAccountDto,
  subjectId: string,
  input: UpdateSubjectDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.subject.findFirst({
    where: { id: subjectId, branchId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Subject not found in branch");
  }

  await assertCanManageBranchSubject(prisma, actor, branchId, existing.id);

  const nextName = input.name.trim();
  const duplicate = await prisma.subject.findFirst({
    where: {
      branchId,
      id: { not: existing.id },
      name: { equals: nextName, mode: "insensitive" },
    },
    select: { id: true, name: true },
  });
  if (duplicate) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `Another subject named "${duplicate.name}" already exists in this branch.`,
    );
  }

  const updated = await prisma.subject.update({
    where: { id: existing.id },
    data: { name: nextName },
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "SUBJECT_UPDATED",
    targetType: "Subject",
    targetId: updated.id,
    summary: `Updated subject "${existing.name}" → "${updated.name}"`,
  });

  return updated;
}

export async function deleteSubject(
  actor: AuthAccountDto,
  subjectId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.subject.findFirst({
    where: { id: subjectId, branchId },
    include: {
      _count: {
        select: { classSubjects: true },
      },
    },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Subject not found in branch");
  }

  await assertCanManageBranchSubject(prisma, actor, branchId, existing.id);

  if (existing._count.classSubjects > 0) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `Cannot delete subject "${existing.name}" while ${existing._count.classSubjects} class offering(s) still reference it. Remove it from all classes first.`,
    );
  }

  await prisma.subject.delete({
    where: { id: existing.id },
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "SUBJECT_DELETED",
    severity: "WARNING",
    targetType: "Subject",
    targetId: existing.id,
    summary: `Deleted catalog subject "${existing.name}" (${existing.code})`,
  });

  return { removed: true, id: existing.id };
}

async function assertCanManageClassSubjects(
  prisma: ReturnType<typeof getPrismaClient>,
  actor: AuthAccountDto,
  branchId: string,
  academicSessionId: string,
  schoolClassIds: string[],
) {
  const hasBranchSubjectManage =
    actor.permissions.includes(PERMISSIONS.SUBJECTS_MANAGE) ||
    actor.permissions.includes(PERMISSIONS.ACADEMICS_MANAGE) ||
    actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE);

  if (hasBranchSubjectManage) return;

  const assignments = await prisma.classTeacherAssignment.findMany({
    where: {
      branchId,
      academicSessionId,
      schoolClassId: { in: schoolClassIds },
      status: "ACTIVE",
      teacherProfile: { accountId: actor.id },
    },
    select: { schoolClassId: true },
  });
  const allowedClassIds = new Set(assignments.map((a) => a.schoolClassId));
  if (schoolClassIds.some((id) => !allowedClassIds.has(id))) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only Branch Administrators or the active Class Teacher assigned to this class can manage subjects under it.",
    );
  }
}

export async function createSubjectUnderClasses(
  actor: AuthAccountDto,
  input: CreateClassSubjectOfferingDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  const uniqueClassIds = [...new Set(input.schoolClassIds)];
  const subjectName = input.subjectName.trim();

  await assertCanManageClassSubjects(
    prisma,
    actor,
    branchId,
    input.academicSessionId,
    uniqueClassIds,
  );

  const [session, classes] = await Promise.all([
    prisma.academicSession.findFirst({
      where: { id: input.academicSessionId, branchId },
      select: { id: true, name: true, status: true },
    }),
    prisma.schoolClass.findMany({
      where: { branchId, id: { in: uniqueClassIds } },
      select: { id: true, name: true, code: true },
    }),
  ]);

  if (!session) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Selected academic session does not belong to this branch.",
    );
  }
  if (session.status === "COMPLETED" || session.status === "ARCHIVED") {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `Cannot add subjects to ${session.name} because it is ${session.status.toLowerCase()}. Select an active or draft session.`,
    );
  }
  if (classes.length !== uniqueClassIds.length) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "One or more selected classes do not belong to this branch.",
    );
  }

  const outcome = await prisma.$transaction(async (tx) => {
    let subject = await tx.subject.findFirst({
      where: {
        branchId,
        name: { equals: subjectName, mode: "insensitive" },
      },
    });

    if (!subject) {
      const code = await allocateUniqueSubjectCode(tx, branchId, subjectName);
      subject = await tx.subject.create({
        data: {
          branchId,
          name: subjectName,
          code,
          description: input.description?.trim() ? input.description.trim() : null,
        },
      });
    }

    const createdOfferings = [];
    let skippedCount = 0;

    for (const classId of uniqueClassIds) {
      const existingOffering = await tx.classSubject.findFirst({
        where: {
          branchId,
          schoolClassId: classId,
          subjectId: subject.id,
          academicSessionId: session.id,
        },
        select: { id: true },
      });

      if (existingOffering) {
        skippedCount += 1;
        continue;
      }

      const offering = await tx.classSubject.create({
        data: {
          branchId,
          schoolClassId: classId,
          subjectId: subject.id,
          academicSessionId: session.id,
        },
        include: {
          schoolClass: { select: { id: true, name: true, code: true } },
          subject: { select: { id: true, name: true, code: true } },
          academicSession: { select: { id: true, name: true, status: true } },
        },
      });
      createdOfferings.push(offering);
    }

    if (createdOfferings.length === 0) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `"${subject.name}" is already configured on the selected class(es) for ${session.name}.`,
      );
    }

    return { subject, createdOfferings, skippedCount };
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "CLASS_SUBJECT_ADDED",
    targetType: "Subject",
    targetId: outcome.subject.id,
    summary: `Added subject "${outcome.subject.name}" to ${outcome.createdOfferings.length} class(es) in ${session.name}`,
  });

  return outcome;
}

export async function listClassSubjects(
  actor: AuthAccountDto,
  filters: { branchId?: string; academicSessionId?: string; schoolClassId?: string },
) {
  const branchId = await resolveOperationalBranchId(actor, filters.branchId);
  const prisma = getPrismaClient();

  return prisma.classSubject.findMany({
    where: {
      branchId,
      ...(filters.academicSessionId ? { academicSessionId: filters.academicSessionId } : {}),
      ...(filters.schoolClassId ? { schoolClassId: filters.schoolClassId } : {}),
    },
    include: {
      schoolClass: { select: { id: true, name: true, code: true } },
      subject: { select: { id: true, name: true, code: true } },
      academicSession: { select: { id: true, name: true, status: true } },
    },
    orderBy: [{ displayOrder: "asc" }, { createdAt: "asc" }],
  });
}

export async function deleteClassSubjectOffering(
  actor: AuthAccountDto,
  classSubjectId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.classSubject.findFirst({
    where: { id: classSubjectId, branchId },
    include: {
      subject: { select: { id: true, name: true } },
      schoolClass: { select: { id: true, name: true } },
      _count: {
        select: {
          teachingAssignments: true,
          teachingAssignmentRequests: true,
          assessmentStructures: true,
          resultSheets: true,
          annualResultSubjects: true,
        },
      },
    },
  });

  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Class subject offering not found in branch");
  }

  await assertCanManageClassSubjects(
    prisma,
    actor,
    branchId,
    existing.academicSessionId,
    [existing.schoolClassId],
  );

  if (existing._count.teachingAssignments > 0) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `Cannot remove "${existing.subject.name}" from "${existing.schoolClass.name}" while a Subject Teacher is assigned. Remove the teacher's subject assignment first.`,
    );
  }

  if (
    existing._count.resultSheets > 0 ||
    existing._count.annualResultSubjects > 0 ||
    existing._count.assessmentStructures > 0 ||
    existing._count.teachingAssignmentRequests > 0
  ) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `Cannot remove "${existing.subject.name}" from "${existing.schoolClass.name}" because assessments, result sheets, or teaching requests already reference it.`,
    );
  }

  await prisma.classSubject.delete({
    where: { id: existing.id },
  });

  await recordAcademicAudit(actor, branchId, {
    actionType: "CLASS_SUBJECT_REMOVED",
    severity: "WARNING",
    targetType: "ClassSubject",
    targetId: existing.id,
    summary: `Removed subject "${existing.subject.name}" from "${existing.schoolClass.name}"`,
  });

  return {
    removed: true,
    id: existing.id,
    subjectName: existing.subject.name,
    className: existing.schoolClass.name,
  };
}

export async function assignClassSubject(actor: AuthAccountDto, input: AssignClassSubjectDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  const session = await prisma.academicSession.findFirst({
    where: { id: input.academicSessionId, branchId },
    select: { id: true, name: true, status: true },
  });
  if (!session) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic session not found in branch");
  }
  if (session.status === "COMPLETED" || session.status === "ARCHIVED") {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      `Cannot add subjects to ${session.name} because it is ${session.status.toLowerCase()}. Select an active or draft session.`,
    );
  }

  return prisma.classSubject.create({
    data: {
      branchId,
      schoolClassId: input.schoolClassId,
      subjectId: input.subjectId,
      academicSessionId: input.academicSessionId,
      displayOrder: input.displayOrder ?? null,
    },
    include: {
      schoolClass: { select: { id: true, name: true, code: true } },
      subject: { select: { id: true, name: true, code: true } },
      academicSession: { select: { id: true, name: true, status: true } },
    },
  });
}
