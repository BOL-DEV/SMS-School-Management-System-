import { getPrismaClient, type Prisma } from "@bolxolve/database";
import {
  ERROR_CODES,
  PERMISSIONS,
  type AuthAccountDto,
  type InitializeResultSheetDto,
  type OpenOrEnsureResultSheetDto,
  type SaveResultScoresDto,
} from "@bolxolve/contracts";
import {
  CALCULATION_POLICY_VERSION,
  computeCompetitionPositions,
  evaluateGradingScale,
  roundHalfUp2dp,
  type GradingBandInput,
} from "@bolxolve/utils";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { recordBranchAudit } from "../platform/audit.service.js";
import { tryAutoReleaseClassTermReports } from "../reports/reports.service.js";
import { assertOrganizationResultAccessAllowed } from "../saas/billing.service.js";

const EDITABLE_SHEET_STATUSES = new Set([
  "DRAFT",
  "RETURNED_FOR_CORRECTION",
  "REOPENED",
]);

async function assertResultUploadWindowOpen(
  tx: { branchSettings: Prisma.TransactionClient["branchSettings"] },
  branchId: string,
  actor: AuthAccountDto,
) {
  const canBypassUploadWindow =
    actor.permissions.includes(PERMISSIONS.RESULTS_APPROVE) ||
    actor.permissions.includes(PERMISSIONS.RESULTS_CORRECT) ||
    actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE);
  if (canBypassUploadWindow) return;

  const settings = await tx.branchSettings.findUnique({
    where: { branchId },
    select: { resultUploadOpen: true },
  });
  if (settings && !settings.resultUploadOpen) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "The result upload window is currently closed by Branch Administration.",
    );
  }
}

function armFilterCompatible(
  sheetArmId: string | null,
  assignmentArmId: string | null,
): boolean {
  if (sheetArmId === null) {
    return assignmentArmId === null;
  }
  return assignmentArmId === null || assignmentArmId === sheetArmId;
}

async function resolveSheetEditingAssignment(
  actor: AuthAccountDto,
  tx: Prisma.TransactionClient,
  sheet: {
    id: string;
    branchId: string;
    classArmId: string | null;
    resultEntryModeSnapshot: "CLASS_TEACHER" | "SUBJECT_TEACHER";
    classSubject: { schoolClassId: string; academicSessionId: string };
    academicTerm: { startDate: Date; endDate: Date };
    classSubjectId: string;
  },
) {
  const profile = await tx.teacherProfile.findFirst({
    where: { branchId: sheet.branchId, accountId: actor.id },
    select: { id: true },
  });
  if (!profile) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only teachers with a branch profile can modify or submit this result sheet",
    );
  }

  const termStart = sheet.academicTerm.startDate;
  const termEnd = sheet.academicTerm.endDate;

  if (sheet.resultEntryModeSnapshot === "CLASS_TEACHER") {
    const ctas = await tx.classTeacherAssignment.findMany({
      where: {
        branchId: sheet.branchId,
        teacherProfileId: profile.id,
        schoolClassId: sheet.classSubject.schoolClassId,
        academicSessionId: sheet.classSubject.academicSessionId,
        status: "ACTIVE",
        effectiveFrom: { lte: termEnd },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: termStart } }],
      },
    });
    const match = ctas.find((c) => armFilterCompatible(sheet.classArmId, c.classArmId));
    if (!match) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Active Class Teacher assignment is required for CLASS_TEACHER mode result entry",
      );
    }
    return {
      assignmentType: "CLASS_TEACHER" as const,
      classTeacherAssignmentId: match.id,
      teachingAssignmentId: null,
    };
  }

  const tas = await tx.teachingAssignment.findMany({
    where: {
      branchId: sheet.branchId,
      teacherProfileId: profile.id,
      classSubjectId: sheet.classSubjectId,
      status: "ACTIVE",
      effectiveFrom: { lte: termEnd },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: termStart } }],
    },
  });
  const match = tas.find((t) => armFilterCompatible(sheet.classArmId, t.classArmId));
  if (!match) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Active Subject Teaching assignment is required in SUBJECT_TEACHER mode (Class Teacher status alone cannot bypass)",
    );
  }
  return {
    assignmentType: "SUBJECT_TEACHER" as const,
    classTeacherAssignmentId: null,
    teachingAssignmentId: match.id,
  };
}

export async function publishSheetVersionAtomic(
  tx: Prisma.TransactionClient,
  sheetId: string,
  publisherAccountId: string,
  actionLabel = "PUBLISHED",
) {
  const fullSheet = await tx.resultSheet.findUniqueOrThrow({
    where: { id: sheetId },
    include: {
      classSubject: {
        include: {
          schoolClass: { select: { id: true, name: true, code: true } },
          subject: { select: { id: true, name: true, code: true } },
        },
      },
      academicTerm: { select: { id: true, name: true, sequenceNumber: true, academicSessionId: true } },
      classArm: { select: { id: true, name: true } },
      assessmentStructure: {
        include: {
          components: { orderBy: { displayOrder: "asc" } },
          gradingScale: { include: { bands: { orderBy: { displayOrder: "asc" } } } },
        },
      },
      studentSubjectResults: {
        include: {
          studentEnrollment: {
            include: {
              student: { select: { id: true, admissionNumber: true, firstName: true, lastName: true } },
            },
          },
          assessmentScores: {
            include: { assessmentComponent: { select: { id: true, code: true, maxScore: true } } },
          },
        },
      },
    },
  });

  const branchRecord = await tx.branch.findUniqueOrThrow({
    where: { id: fullSheet.branchId },
    select: { organizationId: true },
  });
  await assertOrganizationResultAccessAllowed(tx, branchRecord.organizationId, {
    academicTermId: fullSheet.academicTermId,
  });

  const nextVersion = fullSheet.currentVersion + 1;
  const publishedAt = new Date();

  const snapshot = {
    versionNumber: nextVersion,
    calculationPolicyVersion: CALCULATION_POLICY_VERSION,
    publishedAt: publishedAt.toISOString(),
    resultEntryMode: fullSheet.resultEntryModeSnapshot,
    approvalMode: fullSheet.approvalModeSnapshot,
    class: fullSheet.classSubject.schoolClass,
    classArm: fullSheet.classArm,
    subject: fullSheet.classSubject.subject,
    academicTerm: fullSheet.academicTerm,
    results: fullSheet.studentSubjectResults.map((ssr) => ({
      studentSubjectResultId: ssr.id,
      studentEnrollmentId: ssr.studentEnrollmentId,
      student: ssr.studentEnrollment.student,
      subjectTermStatus: ssr.subjectTermStatus,
      totalScore: ssr.totalScore !== null ? Number(ssr.totalScore) : null,
      percentageUnrounded: ssr.percentage !== null ? Number(ssr.percentage) : null,
      percentageDisplay: ssr.percentage !== null ? roundHalfUp2dp(Number(ssr.percentage)) : null,
      gradeLabel: ssr.gradeLabel,
      gradeRemark: ssr.gradeRemark,
      teacherRemark: ssr.teacherRemark,
      scores: ssr.assessmentScores.map((sc) => ({
        componentId: sc.assessmentComponentId,
        componentCode: sc.assessmentComponent.code,
        maxScore: Number(sc.assessmentComponent.maxScore),
        entryStatus: sc.entryStatus,
        score: sc.score !== null ? Number(sc.score) : null,
      })),
    })),
  };

  const version = await tx.resultSheetVersion.create({
    data: {
      branchId: fullSheet.branchId,
      resultSheetId: fullSheet.id,
      versionNumber: nextVersion,
      publishedSnapshot: snapshot,
      publishedByAccountId: publisherAccountId,
      publishedAt,
    },
  });

  const updatedSheet = await tx.resultSheet.update({
    where: { id: fullSheet.id },
    data: {
      status: "PUBLISHED",
      publishedByAccountId: publisherAccountId,
      publishedAt,
      currentVersion: nextVersion,
    },
  });

  await tx.resultAuditLog.create({
    data: {
      branchId: fullSheet.branchId,
      resultSheetId: fullSheet.id,
      actorAccountId: publisherAccountId,
      action: actionLabel,
      afterData: { versionNumber: nextVersion, publishedVersionId: version.id },
    },
  });

  // Mark any existing FINALIZED AnnualResult for enrolled students as NEEDS_RECALCULATION
  const enrollmentIds = fullSheet.studentSubjectResults.map((s) => s.studentEnrollmentId);
  if (enrollmentIds.length > 0) {
    await tx.annualResult.updateMany({
      where: {
        branchId: fullSheet.branchId,
        academicSessionId: fullSheet.academicTerm.academicSessionId,
        studentEnrollmentId: { in: enrollmentIds },
        status: "FINALIZED",
      },
      data: { status: "NEEDS_RECALCULATION" },
    });
  }

  return { sheet: updatedSheet, version };
}

export async function listResultSheets(
  actor: AuthAccountDto,
  filters: { branchId?: string; academicTermId?: string; status?: string },
) {
  const branchId = await resolveOperationalBranchId(actor, filters.branchId);
  const prisma = getPrismaClient();

  const hasBranchOversight =
    actor.scopeType === "ORGANIZATION" ||
    actor.scopeType === "PLATFORM" ||
    actor.permissions.includes(PERMISSIONS.RESULTS_APPROVE) ||
    actor.permissions.includes(PERMISSIONS.RESULTS_PUBLISH) ||
    actor.permissions.includes(PERMISSIONS.ACADEMICS_MANAGE) ||
    actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE);

  let teacherScopeFilter: Record<string, unknown> | undefined;
  if (!hasBranchOversight) {
    const profile = await prisma.teacherProfile.findFirst({
      where: { branchId, accountId: actor.id },
      include: {
        classTeacherAssignments: {
          where: { status: "ACTIVE" },
          select: { schoolClassId: true, academicSessionId: true },
        },
        teachingAssignments: {
          where: { status: "ACTIVE" },
          select: { classSubjectId: true },
        },
      },
    });
    const orFilters: Array<Record<string, unknown>> = [];
    if (profile?.teachingAssignments.length) {
      orFilters.push({
        classSubjectId: { in: profile.teachingAssignments.map((t) => t.classSubjectId) },
      });
    }
    if (profile?.classTeacherAssignments.length) {
      for (const cta of profile.classTeacherAssignments) {
        orFilters.push({
          classSubject: {
            schoolClassId: cta.schoolClassId,
            academicSessionId: cta.academicSessionId,
          },
        });
      }
    }
    teacherScopeFilter = orFilters.length > 0 ? { OR: orFilters } : { id: { in: [] } };
  }

  const sheets = await prisma.resultSheet.findMany({
    where: {
      branchId,
      ...(filters.academicTermId ? { academicTermId: filters.academicTermId } : {}),
      ...(filters.status ? { status: filters.status as never } : {}),
      ...(teacherScopeFilter ?? {}),
    },
    include: {
      classSubject: {
        include: {
          schoolClass: { select: { id: true, name: true, code: true } },
          subject: { select: { id: true, name: true, code: true } },
          teachingAssignments: {
            where: { status: "ACTIVE" },
            include: {
              teacherProfile: {
                include: { account: { select: { fullName: true } } },
              },
            },
          },
        },
      },
      academicTerm: {
        select: {
          id: true,
          name: true,
          sequenceNumber: true,
          status: true,
          academicSession: { select: { id: true, name: true, status: true } },
        },
      },
      classArm: { select: { id: true, name: true } },
      _count: { select: { studentSubjectResults: true, versions: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  const classSessionPairs = Array.from(
    new Set(
      sheets.map((s) => `${s.classSubject.schoolClassId}:${s.classSubject.academicSessionId}`),
    ),
  );
  const ctas =
    classSessionPairs.length > 0
      ? await prisma.classTeacherAssignment.findMany({
          where: {
            branchId,
            status: "ACTIVE",
            OR: classSessionPairs.map((k) => {
              const [schoolClassId, academicSessionId] = k.split(":");
              return { schoolClassId, academicSessionId };
            }),
          },
          include: {
            teacherProfile: {
              include: { account: { select: { fullName: true } } },
            },
          },
        })
      : [];

  const sheetIds = sheets.map((s) => s.id);
  const scoredRows =
    sheetIds.length > 0
      ? await prisma.studentSubjectResult.groupBy({
          by: ["resultSheetId"],
          where: {
            branchId,
            resultSheetId: { in: sheetIds },
            subjectTermStatus: "SCORED",
          },
          _count: { _all: true },
        })
      : [];
  const scoredCountMap = new Map(scoredRows.map((row) => [row.resultSheetId, row._count._all]));

  return sheets.map((s) => {
    let teacherName: string | null = null;
    if (s.resultEntryModeSnapshot === "SUBJECT_TEACHER") {
      const taMatch =
        s.classSubject.teachingAssignments.find((ta) =>
          armFilterCompatible(s.classArmId, ta.classArmId),
        ) ?? s.classSubject.teachingAssignments[0];
      teacherName = taMatch?.teacherProfile.account.fullName ?? null;
    } else {
      const ctaMatch = ctas.find(
        (c) =>
          c.schoolClassId === s.classSubject.schoolClassId &&
          c.academicSessionId === s.classSubject.academicSessionId &&
          armFilterCompatible(s.classArmId, c.classArmId),
      );
      teacherName = ctaMatch?.teacherProfile.account.fullName ?? null;
    }
    const { teachingAssignments: _ta, ...restClassSubject } = s.classSubject;
    return {
      ...s,
      classSubject: restClassSubject,
      teacherName,
      scoredCount: scoredCountMap.get(s.id) ?? 0,
    };
  });
}

export async function getResultSheetDetail(
  actor: AuthAccountDto,
  sheetId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const sheet = await prisma.resultSheet.findFirst({
    where: { id: sheetId, branchId },
    include: {
      classSubject: {
        include: {
          schoolClass: { select: { id: true, name: true, code: true } },
          subject: { select: { id: true, name: true, code: true } },
          teachingAssignments: {
            where: { status: "ACTIVE" },
            include: {
              teacherProfile: {
                include: { account: { select: { fullName: true } } },
              },
            },
          },
        },
      },
      academicTerm: true,
      classArm: true,
      assessmentStructure: {
        include: {
          components: { orderBy: { displayOrder: "asc" } },
          gradingScale: { include: { bands: { orderBy: { displayOrder: "asc" } } } },
        },
      },
      studentSubjectResults: {
        include: {
          studentEnrollment: {
            include: {
              student: { select: { id: true, admissionNumber: true, firstName: true, lastName: true } },
            },
          },
          assessmentScores: true,
        },
        orderBy: {
          studentEnrollment: { student: { lastName: "asc" } },
        },
      },
      submissions: { orderBy: { submissionNumber: "desc" } },
      resultReviews: { orderBy: { reviewedAt: "desc" } },
      versions: { orderBy: { versionNumber: "desc" } },
      auditLogs: { orderBy: { createdAt: "desc" }, take: 50 },
    },
  });

  if (!sheet) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Result sheet not found in branch");
  }

  let teacherName: string | null = null;
  if (sheet.resultEntryModeSnapshot === "SUBJECT_TEACHER") {
    const taMatch =
      sheet.classSubject.teachingAssignments.find((ta) =>
        armFilterCompatible(sheet.classArmId, ta.classArmId),
      ) ?? sheet.classSubject.teachingAssignments[0];
    teacherName = taMatch?.teacherProfile.account.fullName ?? null;
  } else {
    const ctas = await prisma.classTeacherAssignment.findMany({
      where: {
        branchId,
        schoolClassId: sheet.classSubject.schoolClassId,
        academicSessionId: sheet.classSubject.academicSessionId,
        status: "ACTIVE",
      },
      include: {
        teacherProfile: {
          include: { account: { select: { fullName: true } } },
        },
      },
    });
    const ctaMatch = ctas.find((c) => armFilterCompatible(sheet.classArmId, c.classArmId));
    teacherName = ctaMatch?.teacherProfile.account.fullName ?? null;
  }

  const { teachingAssignments: _ta, ...restClassSubject } = sheet.classSubject;
  return {
    ...sheet,
    classSubject: restClassSubject,
    teacherName,
  };
}

async function syncRosterIntoSheetTx(
  tx: Prisma.TransactionClient,
  params: {
    branchId: string;
    sheetId: string;
    schoolClassId: string;
    academicSessionId: string;
    termStartDate: Date;
    termEndDate: Date;
    classArmId: string | null;
  },
): Promise<number> {
  const existingRows = await tx.studentSubjectResult.findMany({
    where: { resultSheetId: params.sheetId },
    select: { studentEnrollmentId: true },
  });
  const existingSet = new Set(existingRows.map((r) => r.studentEnrollmentId));

  const placements = await tx.studentClassPlacement.findMany({
    where: {
      branchId: params.branchId,
      schoolClassId: params.schoolClassId,
      ...(params.classArmId ? { classArmId: params.classArmId } : {}),
      effectiveFrom: { lte: params.termEndDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: params.termStartDate } }],
      studentEnrollment: {
        academicSessionId: params.academicSessionId,
        status: "ACTIVE",
      },
    },
    orderBy: { effectiveFrom: "desc" },
  });

  let addedCount = 0;
  for (const placement of placements) {
    if (existingSet.has(placement.studentEnrollmentId)) continue;
    existingSet.add(placement.studentEnrollmentId);

    await tx.studentSubjectResult.create({
      data: {
        branchId: params.branchId,
        resultSheetId: params.sheetId,
        studentEnrollmentId: placement.studentEnrollmentId,
        studentClassPlacementId: placement.id,
        subjectTermStatus: "MISSING",
      },
    });
    addedCount += 1;
  }

  return addedCount;
}

export async function syncOpenResultSheetsForEnrollmentTx(
  tx: Prisma.TransactionClient,
  params: {
    branchId: string;
    academicSessionId: string;
    schoolClassId: string;
    classArmId: string | null;
    studentEnrollmentId: string;
    studentClassPlacementId: string;
    actorAccountId?: string | null;
  },
): Promise<number> {
  const sheets = await tx.resultSheet.findMany({
    where: {
      branchId: params.branchId,
      academicTerm: {
        academicSessionId: params.academicSessionId,
        status: { not: "COMPLETED" },
      },
      classSubject: {
        academicSessionId: params.academicSessionId,
        schoolClassId: params.schoolClassId,
      },
      status: {
        in: ["DRAFT", "RETURNED_FOR_CORRECTION", "REOPENED"],
      },
      ...(params.classArmId
        ? { OR: [{ classArmId: null }, { classArmId: params.classArmId }] }
        : { classArmId: null }),
    },
    select: { id: true },
  });

  let addedCount = 0;
  for (const sheet of sheets) {
    const existingRow = await tx.studentSubjectResult.findFirst({
      where: {
        resultSheetId: sheet.id,
        studentEnrollmentId: params.studentEnrollmentId,
      },
      select: { id: true },
    });
    if (existingRow) continue;

    await tx.studentSubjectResult.create({
      data: {
        branchId: params.branchId,
        resultSheetId: sheet.id,
        studentEnrollmentId: params.studentEnrollmentId,
        studentClassPlacementId: params.studentClassPlacementId,
        subjectTermStatus: "MISSING",
      },
    });
    addedCount += 1;
  }

  return addedCount;
}

export async function ensureResultSheetWithRosterTx(
  tx: Prisma.TransactionClient,
  params: {
    branchId: string;
    classSubjectId: string;
    academicTermId: string;
    assessmentStructureId: string;
    actorAccountId: string;
  },
): Promise<{ sheetId: string; created: boolean; addedCount: number }> {
  const existing = await tx.resultSheet.findFirst({
    where: {
      branchId: params.branchId,
      classSubjectId: params.classSubjectId,
      academicTermId: params.academicTermId,
      classArmId: null,
    },
    include: {
      classSubject: { select: { schoolClassId: true, academicSessionId: true } },
      academicTerm: { select: { startDate: true, endDate: true, academicSessionId: true } },
    },
  });

  if (existing) {
    if (!EDITABLE_SHEET_STATUSES.has(existing.status)) {
      return { sheetId: existing.id, created: false, addedCount: 0 };
    }
    const addedCount = await syncRosterIntoSheetTx(tx, {
      branchId: params.branchId,
      sheetId: existing.id,
      schoolClassId: existing.classSubject.schoolClassId,
      academicSessionId: existing.academicTerm.academicSessionId,
      termStartDate: existing.academicTerm.startDate,
      termEndDate: existing.academicTerm.endDate,
      classArmId: null,
    });
    return { sheetId: existing.id, created: false, addedCount };
  }

  const settings = await tx.branchSettings.findUnique({
    where: { branchId: params.branchId },
  });
  if (!settings) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "BranchSettings not initialized");
  }

  const cs = await tx.classSubject.findFirst({
    where: { id: params.classSubjectId, branchId: params.branchId },
    select: { id: true, schoolClassId: true, academicSessionId: true },
  });
  const term = await tx.academicTerm.findFirst({
    where: { id: params.academicTermId, branchId: params.branchId },
    select: { id: true, academicSessionId: true, startDate: true, endDate: true },
  });
  if (!cs || !term || cs.academicSessionId !== term.academicSessionId) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "ClassSubject and AcademicTerm must belong to the same branch and session",
    );
  }

  const sheet = await tx.resultSheet.create({
    data: {
      branchId: params.branchId,
      classSubjectId: cs.id,
      academicTermId: term.id,
      classArmId: null,
      assessmentStructureId: params.assessmentStructureId,
      resultEntryModeSnapshot: settings.resultEntryMode,
      approvalModeSnapshot: settings.approvalMode,
      status: "DRAFT",
      createdByAccountId: params.actorAccountId,
    },
  });

  const addedCount = await syncRosterIntoSheetTx(tx, {
    branchId: params.branchId,
    sheetId: sheet.id,
    schoolClassId: cs.schoolClassId,
    academicSessionId: term.academicSessionId,
    termStartDate: term.startDate,
    termEndDate: term.endDate,
    classArmId: null,
  });

  await tx.resultAuditLog.create({
    data: {
      branchId: params.branchId,
      resultSheetId: sheet.id,
      actorAccountId: params.actorAccountId,
      action: "SHEET_INITIALIZED",
      afterData: {
        rosterCount: addedCount,
        resultEntryMode: settings.resultEntryMode,
        approvalMode: settings.approvalMode,
      },
    },
  });

  return { sheetId: sheet.id, created: true, addedCount };
}

export async function openOrEnsureResultSheet(
  actor: AuthAccountDto,
  input: OpenOrEnsureResultSheetDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  const term = input.academicTermId
    ? await prisma.academicTerm.findFirst({
        where: { id: input.academicTermId, branchId },
        select: { id: true, academicSessionId: true, startDate: true, endDate: true },
      })
    : ((await prisma.academicTerm.findFirst({
        where: { branchId, status: "ACTIVE", academicSession: { status: "ACTIVE" } },
        select: { id: true, academicSessionId: true, startDate: true, endDate: true },
      })) ??
      (await prisma.academicTerm.findFirst({
        where: { branchId, status: "ACTIVE" },
        select: { id: true, academicSessionId: true, startDate: true, endDate: true },
      })));

  if (!term) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      "No active academic term found for this branch.",
    );
  }

  const cs = await prisma.classSubject.findFirst({
    where: { id: input.classSubjectId, branchId },
    select: { id: true, schoolClassId: true, academicSessionId: true },
  });
  if (!cs) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Class subject not found in branch");
  }
  if (cs.academicSessionId !== term.academicSessionId) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      "Selected subject does not belong to the active term's academic session.",
    );
  }

  await assertResultUploadWindowOpen(prisma, branchId, actor);

  const canBypassTeacherScope =
    actor.permissions.includes(PERMISSIONS.RESULTS_APPROVE) ||
    actor.permissions.includes(PERMISSIONS.ASSESSMENT_CONFIGURE);

  if (!canBypassTeacherScope) {
    await resolveSheetEditingAssignment(actor, prisma, {
      id: cs.id,
      branchId,
      classSubjectId: cs.id,
      classArmId: null,
      resultEntryModeSnapshot:
        (
          await prisma.branchSettings.findUnique({
            where: { branchId },
            select: { resultEntryMode: true },
          })
        )?.resultEntryMode ?? "CLASS_TEACHER",
      classSubject: {
        schoolClassId: cs.schoolClassId,
        academicSessionId: cs.academicSessionId,
      },
      academicTerm: {
        startDate: term.startDate,
        endDate: term.endDate,
      },
    });
  }

  const { sheetId } = await prisma.$transaction(async (tx) => {
    let structure = await tx.assessmentStructure.findFirst({
      where: {
        branchId,
        classSubjectId: cs.id,
        academicTermId: term.id,
      },
      include: { components: true },
    });

    if (structure && structure.status === "DRAFT") {
      structure = await tx.assessmentStructure.update({
        where: { id: structure.id },
        data: { status: "ACTIVE" },
        include: { components: true },
      });
    }

    if (!structure) {
      const sameTermTemplate = await tx.assessmentStructure.findFirst({
        where: {
          branchId,
          academicTermId: term.id,
          status: { in: ["ACTIVE", "LOCKED"] },
        },
        include: { components: { orderBy: { displayOrder: "asc" } } },
        orderBy: [{ updatedAt: "desc" }, { createdAt: "desc" }],
      });
      const branchTemplate =
        sameTermTemplate ??
        (await tx.assessmentStructure.findFirst({
          where: {
            branchId,
            status: { in: ["ACTIVE", "LOCKED"] },
          },
          include: { components: { orderBy: { displayOrder: "asc" } } },
          orderBy: [{ academicTerm: { startDate: "desc" } }, { updatedAt: "desc" }],
        }));

      if (!branchTemplate || branchTemplate.components.length === 0) {
        throw new ApiHttpError(
          409,
          ERROR_CODES.CONFLICT,
          "Branch assessment standard has not been configured yet. Configure it under Scales & Assessments first.",
        );
      }

      const activeScale = await tx.gradingScale.findFirst({
        where: { branchId, status: "ACTIVE" },
        select: { id: true },
        orderBy: { version: "desc" },
      });

      const createdStructure = await tx.assessmentStructure.create({
        data: {
          branchId,
          classSubjectId: cs.id,
          academicTermId: term.id,
          gradingScaleId: activeScale?.id ?? branchTemplate.gradingScaleId,
          name: branchTemplate.name ?? "Branch Standard",
          status: "ACTIVE",
        },
      });
      await tx.assessmentComponent.createMany({
        data: branchTemplate.components.map((c, idx) => ({
          branchId,
          assessmentStructureId: createdStructure.id,
          name: c.name,
          code: c.code,
          maxScore: c.maxScore,
          displayOrder: c.displayOrder ?? idx + 1,
          isRequired: c.isRequired,
        })),
      });
      structure = await tx.assessmentStructure.findUniqueOrThrow({
        where: { id: createdStructure.id },
        include: { components: true },
      });
    }

    return ensureResultSheetWithRosterTx(tx, {
      branchId,
      classSubjectId: cs.id,
      academicTermId: term.id,
      assessmentStructureId: structure.id,
      actorAccountId: actor.id,
    });
  });

  return getResultSheetDetail(actor, sheetId, branchId);
}

export async function initializeResultSheet(
  actor: AuthAccountDto,
  input: InitializeResultSheetDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  const createdSheetId = await prisma.$transaction(async (tx) => {
    await assertResultUploadWindowOpen(tx, branchId, actor);
    const settings = await tx.branchSettings.findUnique({
      where: { branchId },
    });
    if (!settings) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "BranchSettings not initialized");
    }

    const cs = await tx.classSubject.findFirst({
      where: { id: input.classSubjectId, branchId },
      select: { id: true, schoolClassId: true, academicSessionId: true },
    });
    const term = await tx.academicTerm.findFirst({
      where: { id: input.academicTermId, branchId },
      select: { id: true, academicSessionId: true, startDate: true, endDate: true },
    });
    if (!cs || !term || cs.academicSessionId !== term.academicSessionId) {
      throw new ApiHttpError(
        422,
        ERROR_CODES.CONSTRAINT_VIOLATION,
        "ClassSubject and AcademicTerm must belong to the same branch and session",
      );
    }

    const sheet = await tx.resultSheet.create({
      data: {
        branchId,
        classSubjectId: cs.id,
        academicTermId: term.id,
        classArmId: input.classArmId ?? null,
        assessmentStructureId: input.assessmentStructureId,
        resultEntryModeSnapshot: settings.resultEntryMode,
        approvalModeSnapshot: settings.approvalMode,
        status: "DRAFT",
        createdByAccountId: actor.id,
      },
    });

    const rosterCount = await syncRosterIntoSheetTx(tx, {
      branchId,
      sheetId: sheet.id,
      schoolClassId: cs.schoolClassId,
      academicSessionId: term.academicSessionId,
      termStartDate: term.startDate,
      termEndDate: term.endDate,
      classArmId: input.classArmId ?? null,
    });

    await tx.resultAuditLog.create({
      data: {
        branchId,
        resultSheetId: sheet.id,
        actorAccountId: actor.id,
        action: "SHEET_INITIALIZED",
        afterData: {
          rosterCount,
          resultEntryMode: settings.resultEntryMode,
          approvalMode: settings.approvalMode,
        },
      },
    });

    return sheet.id;
  });

  return getResultSheetDetail(actor, createdSheetId, branchId);
}

export async function syncResultSheetRoster(
  actor: AuthAccountDto,
  sheetId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    await assertResultUploadWindowOpen(tx, branchId, actor);
    const sheet = await tx.resultSheet.findFirst({
      where: { id: sheetId, branchId },
      include: {
        classSubject: { select: { schoolClassId: true, academicSessionId: true } },
        academicTerm: { select: { startDate: true, endDate: true, academicSessionId: true, status: true } },
      },
    });
    if (!sheet) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Result sheet not found");
    }
    const canModifyPublished =
      sheet.status === "PUBLISHED" && sheet.academicTerm.status !== "COMPLETED";
    if (!EDITABLE_SHEET_STATUSES.has(sheet.status) && !canModifyPublished) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "Cannot synchronize roster when result sheet is locked or in a completed term",
      );
    }

    if (sheet.status === "PUBLISHED") {
      // Transition PUBLISHED -> REOPENED temporarily so score/result trigger permits roster sync
      await tx.resultSheet.update({
        where: { id: sheet.id },
        data: { status: "REOPENED" },
      });
    }

    const addedCount = await syncRosterIntoSheetTx(tx, {
      branchId,
      sheetId: sheet.id,
      schoolClassId: sheet.classSubject.schoolClassId,
      academicSessionId: sheet.academicTerm.academicSessionId,
      termStartDate: sheet.academicTerm.startDate,
      termEndDate: sheet.academicTerm.endDate,
      classArmId: sheet.classArmId,
    });

    if (sheet.status === "PUBLISHED" && addedCount === 0) {
      await tx.resultSheet.update({
        where: { id: sheet.id },
        data: { status: "PUBLISHED" },
      });
    } else if (sheet.status === "PUBLISHED" && addedCount > 0) {
      await tx.resultAuditLog.create({
        data: {
          branchId,
          resultSheetId: sheet.id,
          actorAccountId: actor.id,
          action: "REOPENED",
          beforeData: { status: sheet.status, currentVersion: sheet.currentVersion },
          afterData: { status: "REOPENED", addedCount },
          reason: "Synced newly enrolled students while upload window is open",
        },
      });
    }

    await tx.resultAuditLog.create({
      data: {
        branchId,
        resultSheetId: sheet.id,
        actorAccountId: actor.id,
        action: "ROSTER_SYNCHRONIZED",
        afterData: { addedCount },
      },
    });

    return { addedCount };
  });
}

export async function saveResultSheetScores(
  actor: AuthAccountDto,
  sheetId: string,
  input: SaveResultScoresDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    await assertResultUploadWindowOpen(tx, branchId, actor);
    const sheet = await tx.resultSheet.findFirst({
      where: { id: sheetId, branchId },
      include: {
        classSubject: { select: { schoolClassId: true, academicSessionId: true } },
        academicTerm: { select: { startDate: true, endDate: true, status: true } },
        assessmentStructure: {
          include: {
            components: true,
            gradingScale: { include: { bands: { orderBy: { displayOrder: "asc" } } } },
          },
        },
      },
    });
    if (!sheet) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Result sheet not found");
    }
    const canEditSheet =
      EDITABLE_SHEET_STATUSES.has(sheet.status) ||
      (sheet.status === "PUBLISHED" && sheet.academicTerm.status !== "COMPLETED");
    if (!canEditSheet) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.IMMUTABLE_RECORD,
        `Scores cannot be modified while sheet status is ${sheet.status}`,
      );
    }

    await assertResultUploadWindowOpen(tx, branchId, actor);
    await resolveSheetEditingAssignment(actor, tx, sheet);

    let effectiveSheetStatus = sheet.status;
    if (sheet.status === "PUBLISHED") {
      // Move PUBLISHED -> REOPENED before mutating scores so enforce_result_sheet_editable trigger allows edits while preserving previous ResultSheetVersion snapshots until re-submission.
      await tx.resultSheet.update({
        where: { id: sheet.id },
        data: { status: "REOPENED" },
      });
      effectiveSheetStatus = "REOPENED";
      await tx.resultAuditLog.create({
        data: {
          branchId,
          resultSheetId: sheet.id,
          actorAccountId: actor.id,
          action: "REOPENED",
          beforeData: { status: sheet.status, currentVersion: sheet.currentVersion },
          afterData: { status: "REOPENED" },
          reason: input.reason ?? "Edited scores while result upload window is open",
        },
      });
    }

    const componentMap = new Map(sheet.assessmentStructure.components.map((c) => [c.id, c]));
    const touchedSsrIds = new Set<string>();

    for (const entry of input.entries) {
      const comp = componentMap.get(entry.assessmentComponentId);
      if (!comp) {
        throw new ApiHttpError(
          422,
          ERROR_CODES.CONSTRAINT_VIOLATION,
          "Assessment component does not belong to this sheet",
        );
      }
      if (entry.entryStatus === "SCORED" && entry.score !== null) {
        if (entry.score > Number(comp.maxScore)) {
          throw new ApiHttpError(
            422,
            ERROR_CODES.CONSTRAINT_VIOLATION,
            `Score ${entry.score} exceeds component maxScore ${Number(comp.maxScore)}`,
          );
        }
      }

      const ssr = await tx.studentSubjectResult.findFirst({
        where: { id: entry.studentSubjectResultId, resultSheetId: sheet.id, branchId },
        select: { id: true },
      });
      if (!ssr) {
        throw new ApiHttpError(
          422,
          ERROR_CODES.CONSTRAINT_VIOLATION,
          "Student result row does not belong to this result sheet",
        );
      }

      await tx.assessmentScore.upsert({
        where: {
          studentSubjectResultId_assessmentComponentId: {
            studentSubjectResultId: entry.studentSubjectResultId,
            assessmentComponentId: entry.assessmentComponentId,
          },
        },
        update: {
          entryStatus: entry.entryStatus,
          score: entry.score,
          recordedByAccountId: actor.id,
        },
        create: {
          branchId,
          studentSubjectResultId: entry.studentSubjectResultId,
          assessmentComponentId: entry.assessmentComponentId,
          entryStatus: entry.entryStatus,
          score: entry.score,
          recordedByAccountId: actor.id,
        },
      });

      if (entry.teacherRemark !== undefined) {
        await tx.studentSubjectResult.update({
          where: { id: entry.studentSubjectResultId },
          data: { teacherRemark: entry.teacherRemark },
        });
      }

      touchedSsrIds.add(entry.studentSubjectResultId);
    }

    const gradingBands: GradingBandInput[] = sheet.assessmentStructure.gradingScale.bands.map(
      (b) => ({
        minPercentage: Number(b.minPercentage),
        maxPercentage: Number(b.maxPercentage),
        gradeLabel: b.gradeLabel,
        remark: b.remark,
      }),
    );

    const allComponents = sheet.assessmentStructure.components;
    const now = new Date();

    for (const ssrId of touchedSsrIds) {
      const scores = await tx.assessmentScore.findMany({
        where: { studentSubjectResultId: ssrId },
      });
      const scoreByCompId = new Map(scores.map((s) => [s.assessmentComponentId, s]));

      let hasMissing = false;
      let hasAbsent = false;
      let scoredSum = 0;
      let scoredMax = 0;
      let scoredCount = 0;
      let exemptedCount = 0;
      let notApplicableCount = 0;

      for (const comp of allComponents) {
        const sc = scoreByCompId.get(comp.id);
        if (!sc || sc.entryStatus === "MISSING") {
          if (comp.isRequired) hasMissing = true;
          continue;
        }
        if (sc.entryStatus === "ABSENT") {
          hasAbsent = true;
          continue;
        }
        if (sc.entryStatus === "EXEMPTED") {
          exemptedCount += 1;
          continue;
        }
        if (sc.entryStatus === "NOT_APPLICABLE") {
          notApplicableCount += 1;
          continue;
        }
        if (sc.entryStatus === "SCORED" && sc.score !== null) {
          scoredSum += Number(sc.score);
          scoredMax += Number(comp.maxScore);
          scoredCount += 1;
        }
      }

      if (hasMissing) {
        await tx.studentSubjectResult.update({
          where: { id: ssrId },
          data: {
            subjectTermStatus: "MISSING",
            totalScore: null,
            percentage: null,
            gradeLabel: null,
            gradeRemark: null,
            calculatedAt: now,
          },
        });
      } else if (hasAbsent) {
        await tx.studentSubjectResult.update({
          where: { id: ssrId },
          data: {
            subjectTermStatus: "ABSENT",
            totalScore: null,
            percentage: null,
            gradeLabel: null,
            gradeRemark: null,
            calculatedAt: now,
          },
        });
      } else if (scoredCount === 0) {
        const terminalStatus =
          notApplicableCount > 0 && exemptedCount === 0 ? "NOT_APPLICABLE" : "EXEMPTED";
        await tx.studentSubjectResult.update({
          where: { id: ssrId },
          data: {
            subjectTermStatus: terminalStatus,
            totalScore: null,
            percentage: null,
            gradeLabel: null,
            gradeRemark: null,
            calculatedAt: now,
          },
        });
      } else {
        const pctUnrounded = scoredMax > 0 ? (scoredSum / scoredMax) * 100 : 0;
        const grade = evaluateGradingScale(pctUnrounded, gradingBands);
        await tx.studentSubjectResult.update({
          where: { id: ssrId },
          data: {
            subjectTermStatus: "SCORED",
            totalScore: scoredSum,
            percentage: pctUnrounded,
            gradeLabel: grade?.gradeLabel ?? null,
            gradeRemark: grade?.remark ?? null,
            calculatedAt: now,
          },
        });
      }
    }

    await tx.resultAuditLog.create({
      data: {
        branchId,
        resultSheetId: sheet.id,
        actorAccountId: actor.id,
        action: effectiveSheetStatus === "REOPENED" ? "REOPENED_SCORES_UPDATED" : "SCORES_SAVED",
        afterData: { updatedRows: [...touchedSsrIds] },
        reason: input.reason ?? null,
      },
    });

    return tx.studentSubjectResult.findMany({
      where: { id: { in: [...touchedSsrIds] } },
      include: { assessmentScores: true },
    });
  });
}

export async function submitResultSheet(
  actor: AuthAccountDto,
  sheetId: string,
  submissionNote?: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const submitted = await prisma.$transaction(async (tx) => {
    const sheet = await tx.resultSheet.findFirst({
      where: { id: sheetId, branchId },
      include: {
        classSubject: { select: { schoolClassId: true, academicSessionId: true } },
        academicTerm: { select: { startDate: true, endDate: true, status: true } },
        studentSubjectResults: { select: { id: true, subjectTermStatus: true } },
        _count: { select: { submissions: true } },
      },
    });
    if (!sheet) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Result sheet not found");
    }
    const canSubmitSheet =
      EDITABLE_SHEET_STATUSES.has(sheet.status) ||
      (sheet.status === "PUBLISHED" && sheet.academicTerm.status !== "COMPLETED");
    if (!canSubmitSheet) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "Result sheet is awaiting approval or in a completed term",
      );
    }

    const authority = await resolveSheetEditingAssignment(actor, tx, sheet);

    await assertResultUploadWindowOpen(tx, branchId, actor);

    await tx.assessmentStructure.update({
      where: { id: sheet.assessmentStructureId },
      data: { status: "LOCKED" },
    });

    const submission = await tx.resultSheetSubmission.create({
      data: {
        branchId,
        resultSheetId: sheet.id,
        submissionNumber: sheet._count.submissions + 1,
        submitterAccountId: actor.id,
        classTeacherAssignmentId: authority.classTeacherAssignmentId,
        teachingAssignmentId: authority.teachingAssignmentId,
        status: "SUBMITTED",
        submissionNote: submissionNote ?? null,
      },
    });

    const now = new Date();
    const nextStatus: "UNDER_BRANCH_REVIEW" | "PUBLISHED" =
      sheet.approvalModeSnapshot === "DIRECT_PUBLISH"
        ? "PUBLISHED"
        : "UNDER_BRANCH_REVIEW";

    if (nextStatus === "PUBLISHED") {
      await tx.resultSheetSubmission.update({
        where: { id: submission.id },
        data: { status: "ACCEPTED" },
      });
      await tx.resultSheet.update({
        where: { id: sheet.id },
        data: {
          submittedByAccountId: actor.id,
          submittedAt: now,
        },
      });
      const published = await publishSheetVersionAtomic(
        tx,
        sheet.id,
        actor.id,
        "DIRECT_PUBLISHED_ON_SUBMIT",
      );
      return { submission, ...published };
    }

    const updatedSheet = await tx.resultSheet.update({
      where: { id: sheet.id },
      data: {
        status: nextStatus,
        submittedByAccountId: actor.id,
        submittedAt: now,
      },
    });

    await tx.resultAuditLog.create({
      data: {
        branchId,
        resultSheetId: sheet.id,
        actorAccountId: actor.id,
        action: "SUBMITTED",
        afterData: {
          submissionId: submission.id,
          nextStatus,
        },
      },
    });

    return { sheet: updatedSheet, submission };
  });

  await recordBranchAudit(actor, branchId, {
    actionType:
      submitted.sheet.status === "PUBLISHED" ? "RESULT_SHEET_PUBLISHED" : "RESULT_SHEET_SUBMITTED",
    targetType: "RESULT_SHEET",
    targetId: sheetId,
    summary:
      submitted.sheet.status === "PUBLISHED"
        ? "Submitted and directly published result sheet"
        : "Submitted subject scores for Branch approval",
  });

  if (submitted.sheet.status === "PUBLISHED") {
    await tryAutoReleaseClassTermReports(actor, sheetId);
  }

  return submitted;
}

export async function decideAsBranchApprover(
  actor: AuthAccountDto,
  sheetId: string,
  decision: "APPROVED" | "RETURNED_FOR_CORRECTION",
  publishImmediately: boolean,
  reviewNote?: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const outcome = await prisma.$transaction(async (tx) => {
    const sheet = await tx.resultSheet.findFirst({
      where: { id: sheetId, branchId },
      include: {
        submissions: { orderBy: { submissionNumber: "desc" }, take: 1 },
      },
    });
    if (!sheet || sheet.status !== "UNDER_BRANCH_REVIEW" || !sheet.submissions[0]) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "Result sheet is not awaiting Branch approval",
      );
    }

    const submission = sheet.submissions[0];
    const reviewCount = await tx.resultReview.count({
      where: { submissionId: submission.id, reviewStage: "BRANCH_APPROVAL" },
    });

    const review = await tx.resultReview.create({
      data: {
        branchId,
        resultSheetId: sheet.id,
        submissionId: submission.id,
        reviewStage: "BRANCH_APPROVAL",
        decision,
        reviewedByAccountId: actor.id,
        reviewNote: reviewNote ?? null,
        reviewSequence: reviewCount + 1,
      },
    });

    if (decision === "RETURNED_FOR_CORRECTION") {
      await tx.resultSheetSubmission.update({
        where: { id: submission.id },
        data: { status: "RETURNED_FOR_CORRECTION" },
      });
      const updated = await tx.resultSheet.update({
        where: { id: sheet.id },
        data: { status: "RETURNED_FOR_CORRECTION" },
      });
      await tx.resultAuditLog.create({
        data: {
          branchId,
          resultSheetId: sheet.id,
          actorAccountId: actor.id,
          action: "BRANCH_RETURNED",
          reason: reviewNote ?? null,
        },
      });
      return { sheet: updated, review };
    }

    await tx.resultSheetSubmission.update({
      where: { id: submission.id },
      data: { status: "ACCEPTED" },
    });

    if (publishImmediately && actor.permissions.includes("results.publish")) {
      const published = await publishSheetVersionAtomic(
        tx,
        sheet.id,
        actor.id,
        "BRANCH_APPROVED_AND_PUBLISHED",
      );
      return { review, ...published };
    }

    const updated = await tx.resultSheet.update({
      where: { id: sheet.id },
      data: { status: "APPROVED" },
    });
    await tx.resultAuditLog.create({
      data: {
        branchId,
        resultSheetId: sheet.id,
        actorAccountId: actor.id,
        action: "BRANCH_APPROVED",
        reason: reviewNote ?? null,
      },
    });
    return { sheet: updated, review };
  });

  await recordBranchAudit(actor, branchId, {
    actionType:
      outcome.sheet.status === "PUBLISHED"
        ? "RESULT_SHEET_PUBLISHED"
        : decision === "APPROVED"
          ? "RESULT_SHEET_APPROVED"
          : "RESULT_SHEET_RETURNED",
    targetType: "RESULT_SHEET",
    targetId: sheetId,
    summary:
      outcome.sheet.status === "PUBLISHED"
        ? "Approved and published result sheet"
        : decision === "APPROVED"
          ? "Approved result sheet for publication"
          : "Returned result sheet for correction",
  });

  if (outcome.sheet.status === "PUBLISHED") {
    await tryAutoReleaseClassTermReports(actor, sheetId);
  }

  return outcome;
}

export async function publishApprovedResultSheet(
  actor: AuthAccountDto,
  sheetId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const published = await prisma.$transaction(async (tx) => {
    const sheet = await tx.resultSheet.findFirst({
      where: { id: sheetId, branchId },
      select: { id: true, status: true },
    });
    if (!sheet || sheet.status !== "APPROVED") {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "Only APPROVED result sheets can be explicitly published",
      );
    }

    return publishSheetVersionAtomic(tx, sheet.id, actor.id, "PUBLISHED");
  });

  await recordBranchAudit(actor, branchId, {
    actionType: "RESULT_SHEET_PUBLISHED",
    targetType: "RESULT_SHEET",
    targetId: sheetId,
    summary: `Published approved result sheet (version ${published.sheet.currentVersion})`,
  });

  await tryAutoReleaseClassTermReports(actor, sheetId);

  return published;
}

export async function reopenPublishedResultSheet(
  actor: AuthAccountDto,
  sheetId: string,
  reason: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const reopened = await prisma.$transaction(async (tx) => {
    await assertResultUploadWindowOpen(tx, branchId, actor);
    const sheet = await tx.resultSheet.findFirst({
      where: { id: sheetId, branchId },
      include: {
        classSubject: { select: { schoolClassId: true, academicSessionId: true } },
        academicTerm: { select: { startDate: true, endDate: true, academicSessionId: true, status: true } },
      },
    });
    if (!sheet || sheet.status !== "PUBLISHED") {
      throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "Only PUBLISHED result sheets can be reopened");
    }
    if (sheet.academicTerm.status === "COMPLETED") {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "Completed academic terms are closed and cannot be reopened for correction.",
      );
    }

    const hasBranchReopen =
      actor.permissions.includes(PERMISSIONS.RESULTS_CORRECT) ||
      actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE);
    if (!hasBranchReopen) {
      await assertResultUploadWindowOpen(tx, branchId, actor);
      await resolveSheetEditingAssignment(actor, tx, sheet);
    }

    const updated = await tx.resultSheet.update({
      where: { id: sheet.id },
      data: { status: "REOPENED" },
    });

    const addedCount = await syncRosterIntoSheetTx(tx, {
      branchId,
      sheetId: sheet.id,
      schoolClassId: sheet.classSubject.schoolClassId,
      academicSessionId: sheet.academicTerm.academicSessionId,
      termStartDate: sheet.academicTerm.startDate,
      termEndDate: sheet.academicTerm.endDate,
      classArmId: sheet.classArmId,
    });

    await tx.resultAuditLog.create({
      data: {
        branchId,
        resultSheetId: sheet.id,
        actorAccountId: actor.id,
        action: "REOPENED",
        beforeData: { status: sheet.status, currentVersion: sheet.currentVersion },
        afterData: { status: "REOPENED", syncedStudents: addedCount },
        reason,
      },
    });

    return { sheet: updated, addedCount };
  });

  await recordBranchAudit(actor, branchId, {
    actionType: "RESULT_SHEET_REOPENED",
    severity: "WARNING",
    targetType: "RESULT_SHEET",
    targetId: sheetId,
    summary: `Reopened published result sheet for correction: ${reason}`,
  });

  return reopened;
}

export async function withdrawSubmittedResultSheet(
  actor: AuthAccountDto,
  sheetId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const withdrawn = await prisma.$transaction(async (tx) => {
    await assertResultUploadWindowOpen(tx, branchId, actor);

    const sheet = await tx.resultSheet.findFirst({
      where: { id: sheetId, branchId },
      include: {
        classSubject: { select: { schoolClassId: true, academicSessionId: true } },
        academicTerm: { select: { startDate: true, endDate: true, academicSessionId: true } },
      },
    });
    if (!sheet) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Result sheet not found");
    }
    if (sheet.status !== "UNDER_BRANCH_REVIEW") {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "Only sheets awaiting branch approval can be withdrawn for editing.",
      );
    }

    await resolveSheetEditingAssignment(actor, tx, sheet);

    await tx.resultSheetSubmission.updateMany({
      where: { resultSheetId: sheet.id, status: "SUBMITTED" },
      data: { status: "SUPERSEDED" },
    });

    const nextStatus = sheet.currentVersion > 0 ? "REOPENED" : "DRAFT";
    const updated = await tx.resultSheet.update({
      where: { id: sheet.id },
      data: { status: nextStatus },
    });

    const addedCount = await syncRosterIntoSheetTx(tx, {
      branchId,
      sheetId: sheet.id,
      schoolClassId: sheet.classSubject.schoolClassId,
      academicSessionId: sheet.academicTerm.academicSessionId,
      termStartDate: sheet.academicTerm.startDate,
      termEndDate: sheet.academicTerm.endDate,
      classArmId: sheet.classArmId,
    });

    await tx.resultAuditLog.create({
      data: {
        branchId,
        resultSheetId: sheet.id,
        actorAccountId: actor.id,
        action: "SUBMISSION_WITHDRAWN",
        beforeData: { status: sheet.status },
        afterData: { status: nextStatus, syncedStudents: addedCount },
      },
    });

    return { sheet: updated, addedCount };
  });

  await recordBranchAudit(actor, branchId, {
    actionType: "RESULT_SHEET_WITHDRAWN",
    targetType: "RESULT_SHEET",
    targetId: sheetId,
    summary: "Teacher withdrew submitted result sheet back to editable status while upload window is open",
  });

  return withdrawn;
}

export async function getBranchStudentResultsOverview(
  actor: AuthAccountDto,
  filters: {
    branchId?: string;
    academicSessionId?: string;
    termIds?: string[];
    schoolClassId?: string;
  },
) {
  const branchId = await resolveOperationalBranchId(actor, filters.branchId);
  const prisma = getPrismaClient();

  const hasBranchOversight =
    actor.scopeType === "ORGANIZATION" ||
    actor.scopeType === "PLATFORM" ||
    actor.permissions.includes(PERMISSIONS.RESULTS_APPROVE) ||
    actor.permissions.includes(PERMISSIONS.RESULTS_PUBLISH) ||
    actor.permissions.includes(PERMISSIONS.ACADEMICS_MANAGE) ||
    actor.permissions.includes(PERMISSIONS.BRANCHES_VIEW) ||
    actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW);

  let allowedClassIds: Set<string> | null = null;
  if (!hasBranchOversight) {
    const profile = await prisma.teacherProfile.findFirst({
      where: { branchId, accountId: actor.id },
      select: {
        classTeacherAssignments: {
          where: { status: "ACTIVE" },
          select: { schoolClassId: true },
        },
        teachingAssignments: {
          where: { status: "ACTIVE" },
          select: { classSubject: { select: { schoolClassId: true } } },
        },
      },
    });
    allowedClassIds = new Set<string>([
      ...(profile?.classTeacherAssignments.map((c) => c.schoolClassId) ?? []),
      ...(profile?.teachingAssignments.map((t) => t.classSubject.schoolClassId) ?? []),
    ]);
  }

  const sessions = await prisma.academicSession.findMany({
    where: { branchId },
    orderBy: { startDate: "desc" },
    include: {
      terms: { orderBy: { sequenceNumber: "asc" } },
    },
  });

  const targetSession =
    (filters.academicSessionId
      ? sessions.find((s) => s.id === filters.academicSessionId)
      : undefined) ??
    sessions.find((s) => s.status === "ACTIVE") ??
    sessions.find((s) => s.terms.length > 0) ??
    sessions[0] ??
    null;

  if (!targetSession) {
    return {
      session: null,
      availableTerms: [],
      selectedTermIds: [] as string[],
      students: [],
    };
  }

  const requestedSet = new Set(filters.termIds ?? []);
  let selectedTerms = targetSession.terms.filter((t) => requestedSet.has(t.id));
  if (selectedTerms.length === 0 && targetSession.terms.length > 0) {
    const defaultTerm =
      targetSession.terms.find((t) => t.status === "ACTIVE") ??
      targetSession.terms.find((t) => t.status === "COMPLETED") ??
      targetSession.terms[0];
    if (defaultTerm) {
      selectedTerms = [defaultTerm];
    }
  }
  const selectedTermIds = selectedTerms.map((t) => t.id);

  const [activeScale, enrollments, classSubjects, sheets] = await Promise.all([
    prisma.gradingScale.findFirst({
      where: { branchId, status: "ACTIVE" },
      include: { bands: { orderBy: { displayOrder: "asc" } } },
      orderBy: { version: "desc" },
    }),
    prisma.studentEnrollment.findMany({
      where: {
        branchId,
        academicSessionId: targetSession.id,
        ...(filters.schoolClassId
          ? { classPlacements: { some: { schoolClassId: filters.schoolClassId } } }
          : {}),
      },
      include: {
        student: {
          select: {
            id: true,
            admissionNumber: true,
            firstName: true,
            lastName: true,
            status: true,
          },
        },
        classPlacements: {
          orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
          include: {
            schoolClass: { select: { id: true, name: true, code: true, displayOrder: true } },
            classArm: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }],
    }),
    prisma.classSubject.findMany({
      where: {
        branchId,
        academicSessionId: targetSession.id,
        status: "ACTIVE",
        ...(filters.schoolClassId ? { schoolClassId: filters.schoolClassId } : {}),
      },
      include: {
        subject: { select: { id: true, name: true, code: true } },
      },
      orderBy: { subject: { name: "asc" } },
    }),
    selectedTermIds.length > 0
      ? prisma.resultSheet.findMany({
          where: {
            branchId,
            academicTermId: { in: selectedTermIds },
            ...(filters.schoolClassId
              ? { classSubject: { schoolClassId: filters.schoolClassId } }
              : {}),
          },
          include: {
            classSubject: {
              include: {
                schoolClass: { select: { id: true, name: true, code: true } },
                subject: { select: { id: true, name: true, code: true } },
              },
            },
            academicTerm: {
              select: { id: true, name: true, sequenceNumber: true, status: true },
            },
            assessmentStructure: {
              include: {
                components: { orderBy: { displayOrder: "asc" } },
                gradingScale: { include: { bands: { orderBy: { displayOrder: "asc" } } } },
              },
            },
            studentSubjectResults: {
              select: {
                studentEnrollmentId: true,
                subjectTermStatus: true,
                totalScore: true,
                percentage: true,
                gradeLabel: true,
                gradeRemark: true,
                assessmentScores: {
                  select: {
                    assessmentComponentId: true,
                    entryStatus: true,
                    score: true,
                  },
                },
              },
            },
          },
        })
      : Promise.resolve([]),
  ]);

  let gradingBands: GradingBandInput[] =
    activeScale?.bands.map((b) => ({
      minPercentage: Number(b.minPercentage),
      maxPercentage: Number(b.maxPercentage),
      gradeLabel: b.gradeLabel,
      remark: b.remark,
    })) ?? [];
  if (gradingBands.length === 0) {
    const firstSheetWithBands = sheets.find(
      (sh) => (sh.assessmentStructure.gradingScale?.bands.length ?? 0) > 0,
    );
    gradingBands =
      firstSheetWithBands?.assessmentStructure.gradingScale?.bands.map((b) => ({
        minPercentage: Number(b.minPercentage),
        maxPercentage: Number(b.maxPercentage),
        gradeLabel: b.gradeLabel,
        remark: b.remark,
      })) ?? [];
  }

  const subjectsByClassId = new Map<
    string,
    Array<{ classSubjectId: string; subjectId: string; name: string; code: string }>
  >();
  for (const cs of classSubjects) {
    const list = subjectsByClassId.get(cs.schoolClassId) ?? [];
    list.push({
      classSubjectId: cs.id,
      subjectId: cs.subject.id,
      name: cs.subject.name,
      code: cs.subject.code,
    });
    subjectsByClassId.set(cs.schoolClassId, list);
  }

  // Index result rows by enrollmentId -> classSubjectId -> termId
  const rowMap = new Map<
    string,
    Map<
      string,
      Map<
        string,
        {
          sheetId: string;
          sheetStatus: string;
          subjectTermStatus: string;
          totalScore: number | null;
          percentage: number | null;
          gradeLabel: string | null;
          gradeRemark: string | null;
          components: Array<{
            id: string;
            code: string;
            name: string;
            maxScore: number;
            entryStatus: string;
            score: number | null;
          }>;
        }
      >
    >
  >();

  for (const sh of sheets) {
    for (const ssr of sh.studentSubjectResults) {
      let bySubject = rowMap.get(ssr.studentEnrollmentId);
      if (!bySubject) {
        bySubject = new Map();
        rowMap.set(ssr.studentEnrollmentId, bySubject);
      }
      let byTerm = bySubject.get(sh.classSubjectId);
      if (!byTerm) {
        byTerm = new Map();
        bySubject.set(sh.classSubjectId, byTerm);
      }
      byTerm.set(sh.academicTermId, {
        sheetId: sh.id,
        sheetStatus: sh.status,
        subjectTermStatus: ssr.subjectTermStatus,
        totalScore: ssr.totalScore !== null ? Number(ssr.totalScore) : null,
        percentage: ssr.percentage !== null ? Number(ssr.percentage) : null,
        gradeLabel: ssr.gradeLabel,
        gradeRemark: ssr.gradeRemark,
        components: sh.assessmentStructure.components.map((c) => {
          const scoreRow = ssr.assessmentScores.find((sc) => sc.assessmentComponentId === c.id);
          return {
            id: c.id,
            code: c.code,
            name: c.name,
            maxScore: Number(c.maxScore),
            entryStatus: scoreRow?.entryStatus ?? ssr.subjectTermStatus,
            score:
              scoreRow?.entryStatus === "SCORED" && scoreRow.score !== null
                ? Number(scoreRow.score)
                : null,
          };
        }),
      });
    }
  }

  const studentDrafts = enrollments
    .map((enr) => {
      const activePlacement =
        enr.classPlacements.find((p) => p.effectiveTo === null) ?? enr.classPlacements[0] ?? null;
      if (!activePlacement) return null;
      if (allowedClassIds && !allowedClassIds.has(activePlacement.schoolClassId)) return null;
      if (filters.schoolClassId && activePlacement.schoolClassId !== filters.schoolClassId) {
        return null;
      }

      const classId = activePlacement.schoolClassId;
      const offered = subjectsByClassId.get(classId) ?? [];
      const enrRows = rowMap.get(enr.id);

      const subjectList = offered.map((sub) => {
        const byTerm = enrRows?.get(sub.classSubjectId);
        const termEntries = selectedTerms.map((term) => {
          const r = byTerm?.get(term.id);
          return {
            termId: term.id,
            termName: term.name,
            sheetStatus: r?.sheetStatus ?? "NOT_STARTED",
            subjectTermStatus: r?.subjectTermStatus ?? "MISSING",
            totalScore: r?.totalScore ?? null,
            percentage: r?.percentage ?? null,
            gradeLabel: r?.gradeLabel ?? null,
            gradeRemark: r?.gradeRemark ?? null,
            components: r?.components ?? [],
          };
        });

        const scoredTerms = termEntries.filter((te) => te.percentage !== null);
        const combinedPercentage =
          scoredTerms.length > 0
            ? scoredTerms.reduce((sum, te) => sum + (te.percentage ?? 0), 0) / scoredTerms.length
            : null;
        const singleTermMatch =
          selectedTerms.length === 1 && termEntries[0]?.gradeLabel
            ? {
                gradeLabel: termEntries[0].gradeLabel,
                remark: termEntries[0].gradeRemark,
              }
            : null;
        const evaluated =
          singleTermMatch ??
          (combinedPercentage !== null && gradingBands.length > 0
            ? evaluateGradingScale(combinedPercentage, gradingBands)
            : null);

        return {
          classSubjectId: sub.classSubjectId,
          subjectId: sub.subjectId,
          subjectName: sub.name,
          subjectCode: sub.code,
          termScores: termEntries,
          combinedPercentage:
            combinedPercentage !== null ? Number(combinedPercentage.toFixed(1)) : null,
          combinedPercentageRaw: combinedPercentage,
          combinedGradeLabel: evaluated?.gradeLabel ?? null,
          combinedGradeRemark: evaluated?.remark ?? null,
          subjectPosition: null as string | null,
        };
      });

      const scoredSubjects = subjectList.filter((s) => s.combinedPercentageRaw !== null);
      const overallAverageRaw =
        scoredSubjects.length > 0
          ? scoredSubjects.reduce((sum, s) => sum + (s.combinedPercentageRaw ?? 0), 0) /
            scoredSubjects.length
          : null;
      const overallEval =
        overallAverageRaw !== null && gradingBands.length > 0
          ? evaluateGradingScale(overallAverageRaw, gradingBands)
          : null;

      return {
        studentId: enr.student.id,
        enrollmentId: enr.id,
        admissionNumber: enr.student.admissionNumber,
        firstName: enr.student.firstName,
        lastName: enr.student.lastName,
        fullName: `${enr.student.lastName} ${enr.student.firstName}`,
        studentStatus: enr.student.status,
        enrollmentStatus: enr.status,
        schoolClass: activePlacement.schoolClass,
        classArm: activePlacement.classArm,
        offeredSubjectCount: subjectList.length,
        scoredSubjectCount: scoredSubjects.length,
        overallAverage: overallAverageRaw !== null ? Number(overallAverageRaw.toFixed(1)) : null,
        overallAverageRaw,
        overallGrade: overallEval?.gradeLabel ?? null,
        classPosition: null as string | null,
        subjects: subjectList,
      };
    })
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  // Rank students within each class for class position & each subject position
  const byClassMap = new Map<string, typeof studentDrafts>();
  for (const stu of studentDrafts) {
    const arr = byClassMap.get(stu.schoolClass.id) ?? [];
    arr.push(stu);
    byClassMap.set(stu.schoolClass.id, arr);
  }

  for (const classStudents of byClassMap.values()) {
    const classRanks = computeCompetitionPositions(
      classStudents
        .filter((s) => s.overallAverageRaw !== null)
        .map((s) => ({ key: s.enrollmentId, score: s.overallAverageRaw! })),
    );
    for (const s of classStudents) {
      s.classPosition = classRanks.get(s.enrollmentId)?.ordinal ?? null;
    }

    const csIds = new Set(classStudents.flatMap((s) => s.subjects.map((sub) => sub.classSubjectId)));
    for (const csId of csIds) {
      const subRanks = computeCompetitionPositions(
        classStudents
          .map((s) => {
            const sub = s.subjects.find((x) => x.classSubjectId === csId);
            return sub && sub.combinedPercentageRaw !== null
              ? { key: s.enrollmentId, score: sub.combinedPercentageRaw }
              : null;
          })
          .filter((x): x is { key: string; score: number } => Boolean(x)),
      );
      for (const s of classStudents) {
        const sub = s.subjects.find((x) => x.classSubjectId === csId);
        if (sub) {
          sub.subjectPosition = subRanks.get(s.enrollmentId)?.ordinal ?? null;
        }
      }
    }
  }

  return {
    session: {
      id: targetSession.id,
      name: targetSession.name,
      status: targetSession.status,
    },
    availableTerms: targetSession.terms.map((t) => ({
      id: t.id,
      name: t.name,
      sequenceNumber: t.sequenceNumber,
      status: t.status,
      isPromotionTerm: t.isPromotionTerm,
    })),
    selectedTermIds,
    students: studentDrafts.map(({ overallAverageRaw: _raw, subjects, ...rest }) => ({
      ...rest,
      subjects: subjects.map(({ combinedPercentageRaw: _sRaw, ...sRest }) => sRest),
    })),
  };
}
