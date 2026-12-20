import { getPrismaClient, type Prisma } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AuthAccountDto,
  type FinalizeAnnualResultDto,
  type ResolveExceptionDto,
} from "@bolxolve/contracts";
import {
  CALCULATION_POLICY_VERSION,
  computeSessionCumulative,
  evaluateGradingScale,
  roundHalfUp2dp,
  type GradingBandInput,
  type SubjectInput,
} from "@bolxolve/utils";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { publishSheetVersionAtomic } from "./results.service.js";

export async function resolveGradingBandsForSession(
  tx: Prisma.TransactionClient,
  branchId: string,
  preferredScaleId?: string,
): Promise<{ scaleId: string | null; bands: GradingBandInput[] }> {
  const scale = preferredScaleId
    ? await tx.gradingScale.findFirst({
        where: { id: preferredScaleId, branchId },
        include: { bands: { orderBy: { displayOrder: "asc" } } },
      })
    : await tx.gradingScale.findFirst({
        where: { branchId, status: "ACTIVE" },
        include: { bands: { orderBy: { displayOrder: "asc" } } },
        orderBy: { version: "desc" },
      });

  if (!scale) {
    return { scaleId: null, bands: [] };
  }

  return {
    scaleId: scale.id,
    bands: scale.bands.map((b) => ({
      minPercentage: Number(b.minPercentage),
      maxPercentage: Number(b.maxPercentage),
      gradeLabel: b.gradeLabel,
      remark: b.remark,
    })),
  };
}

export async function computeCumulativeForEnrollment(
  tx: Prisma.TransactionClient,
  branchId: string,
  enrollmentId: string,
  throughTermSequence?: number,
  preferredScaleId?: string,
) {
  const enrollment = await tx.studentEnrollment.findFirst({
    where: { id: enrollmentId, branchId },
    include: {
      academicSession: {
        include: { terms: { orderBy: { sequenceNumber: "asc" } } },
      },
      student: {
        select: { id: true, admissionNumber: true, firstName: true, lastName: true },
      },
    },
  });
  if (!enrollment) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student enrollment not found in branch");
  }

  const publishedRows = await tx.studentSubjectResult.findMany({
    where: {
      branchId,
      studentEnrollmentId: enrollment.id,
      resultSheet: {
        status: "PUBLISHED",
        academicTerm: {
          academicSessionId: enrollment.academicSessionId,
          ...(throughTermSequence !== undefined
            ? { sequenceNumber: { lte: throughTermSequence } }
            : {}),
        },
      },
    },
    include: {
      resultSheet: {
        include: {
          academicTerm: true,
          classSubject: {
            include: {
              subject: { select: { id: true, name: true, code: true } },
            },
          },
          versions: {
            orderBy: { versionNumber: "desc" },
            take: 1,
            select: { id: true, versionNumber: true },
          },
        },
      },
    },
    orderBy: [{ resultSheet: { academicTerm: { sequenceNumber: "asc" } } }],
  });

  const subjectMap = new Map<string, SubjectInput>();
  const sourceVersionIds = new Set<string>();
  const termBreakdownBySubject = new Map<
    string,
    Array<{
      academicTermId: string;
      termName: string;
      termSequence: number;
      status: string;
      totalScore: number | null;
      percentage: number | null;
      resultSheetVersionId: string | null;
    }>
  >();

  let maxTermSeq = 0;

  for (const row of publishedRows) {
    const cs = row.resultSheet.classSubject;
    const term = row.resultSheet.academicTerm;
    const latestVer = row.resultSheet.versions[0];
    if (latestVer) sourceVersionIds.add(latestVer.id);
    if (term.sequenceNumber > maxTermSeq) maxTermSeq = term.sequenceNumber;

    let entry = subjectMap.get(cs.id);
    if (!entry) {
      entry = {
        classSubjectId: cs.id,
        subjectName: cs.subject.name,
        subjectCode: cs.subject.code,
        terms: [],
      };
      subjectMap.set(cs.id, entry);
      termBreakdownBySubject.set(cs.id, []);
    }

    // Percentage is already normalized 0..100 when SCORED; pass percentage as totalScore/100 to keep exact 4dp precision!
    const pctNum = row.percentage !== null ? Number(row.percentage) : null;
    entry.terms.push({
      termId: term.id,
      termSequence: term.sequenceNumber,
      status: row.subjectTermStatus,
      isPublished: true,
      totalScore: row.subjectTermStatus === "SCORED" ? pctNum : null,
      maxScore: 100,
    });

    termBreakdownBySubject.get(cs.id)!.push({
      academicTermId: term.id,
      termName: term.name,
      termSequence: term.sequenceNumber,
      status: row.subjectTermStatus,
      totalScore: row.totalScore !== null ? Number(row.totalScore) : null,
      percentage: pctNum,
      resultSheetVersionId: latestVer?.id ?? null,
    });
  }

  const { scaleId, bands } = await resolveGradingBandsForSession(tx, branchId, preferredScaleId);
  const calculation = computeSessionCumulative([...subjectMap.values()], bands);

  return {
    enrollment,
    maxTermSequenceObserved: maxTermSeq || throughTermSequence || 1,
    gradingScaleId: scaleId,
    calculation,
    sourceResultSheetVersionIds: [...sourceVersionIds],
    termBreakdownBySubject,
  };
}

export async function getEnrollmentCumulative(
  actor: AuthAccountDto,
  enrollmentId: string,
  throughTermSequence?: number,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const computed = await computeCumulativeForEnrollment(
      tx,
      branchId,
      enrollmentId,
      throughTermSequence,
    );
    const snapshots = await tx.cumulativeResultSnapshot.findMany({
      where: { branchId, studentEnrollmentId: enrollmentId },
      orderBy: [{ throughTermSequence: "desc" }, { versionNumber: "desc" }],
    });
    return {
      student: computed.enrollment.student,
      academicSession: {
        id: computed.enrollment.academicSession.id,
        name: computed.enrollment.academicSession.name,
      },
      calculation: computed.calculation,
      sourceResultSheetVersionIds: computed.sourceResultSheetVersionIds,
      snapshots,
    };
  });
}

export async function releaseCumulativeSnapshot(
  actor: AuthAccountDto,
  enrollmentId: string,
  throughTermSequence: number,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const computed = await computeCumulativeForEnrollment(
      tx,
      branchId,
      enrollmentId,
      throughTermSequence,
    );

    const latest = await tx.cumulativeResultSnapshot.findFirst({
      where: { studentEnrollmentId: enrollmentId, throughTermSequence },
      orderBy: { versionNumber: "desc" },
      select: { versionNumber: true },
    });

    const snapshot = await tx.cumulativeResultSnapshot.create({
      data: {
        branchId,
        studentEnrollmentId: enrollmentId,
        academicSessionId: computed.enrollment.academicSessionId,
        throughTermSequence,
        versionNumber: (latest?.versionNumber ?? 0) + 1,
        status: computed.calculation.hasUnresolvedEntries ? "PROVISIONAL" : "READY",
        overallAverageUnrounded: computed.calculation.overallAverageUnrounded,
        overallAverageDisplay: computed.calculation.overallAverageDisplay,
        gradeLabel: computed.calculation.gradeLabel,
        gradeRemark: computed.calculation.gradeRemark,
        calculationPolicyVersion: CALCULATION_POLICY_VERSION,
        sourceResultSheetVersionIds: computed.sourceResultSheetVersionIds,
        subjectBreakdown: computed.calculation.subjects as unknown as Prisma.InputJsonValue,
        hasUnresolvedEntries: computed.calculation.hasUnresolvedEntries,
        releasedAt: new Date(),
        releasedByAccountId: actor.id,
      },
    });

    return { snapshot, calculation: computed.calculation };
  });
}

export async function resolveSubjectResultException(
  actor: AuthAccountDto,
  studentSubjectResultId: string,
  input: ResolveExceptionDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const ssr = await tx.studentSubjectResult.findFirst({
      where: { id: studentSubjectResultId, branchId },
      include: {
        resultSheet: {
          include: {
            academicTerm: { select: { academicSessionId: true } },
            assessmentStructure: {
              include: {
                components: true,
                gradingScale: { include: { bands: { orderBy: { displayOrder: "asc" } } } },
              },
            },
          },
        },
        assessmentScores: true,
      },
    });

    if (!ssr) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student subject result not found");
    }

    if (ssr.subjectTermStatus !== "ABSENT" && ssr.subjectTermStatus !== "MISSING") {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "Exception resolution only applies to ABSENT or MISSING entries",
      );
    }

    const sheet = ssr.resultSheet;
    const wasPublished = sheet.status === "PUBLISHED";

    // Temporarily move sheet to REOPENED if PUBLISHED so score/result trigger permits update before republishing v+1
    if (wasPublished) {
      await tx.resultSheet.update({
        where: { id: sheet.id },
        data: { status: "REOPENED" },
      });
    }

    const beforeStatus = ssr.subjectTermStatus;
    let newTotal: number | null = null;
    let newPct: number | null = null;
    let gradeLabel: string | null = null;
    let gradeRemark: string | null = null;

    if (input.resolutionStatus === "EXEMPTED" || input.resolutionStatus === "NOT_APPLICABLE") {
      await tx.assessmentScore.updateMany({
        where: {
          studentSubjectResultId: ssr.id,
          entryStatus: { in: ["ABSENT", "MISSING"] },
        },
        data: {
          entryStatus: input.resolutionStatus,
          score: null,
          recordedByAccountId: actor.id,
        },
      });
    } else {
      const compMap = new Map(sheet.assessmentStructure.components.map((c) => [c.id, c]));
      for (const sc of input.componentScores ?? []) {
        const comp = compMap.get(sc.assessmentComponentId);
        if (!comp) {
          throw new ApiHttpError(422, ERROR_CODES.CONSTRAINT_VIOLATION, "Invalid component id");
        }
        if (sc.score > Number(comp.maxScore)) {
          throw new ApiHttpError(422, ERROR_CODES.CONSTRAINT_VIOLATION, "Score exceeds component maxScore");
        }
        await tx.assessmentScore.upsert({
          where: {
            studentSubjectResultId_assessmentComponentId: {
              studentSubjectResultId: ssr.id,
              assessmentComponentId: comp.id,
            },
          },
          update: {
            entryStatus: "SCORED",
            score: sc.score,
            recordedByAccountId: actor.id,
          },
          create: {
            branchId,
            studentSubjectResultId: ssr.id,
            assessmentComponentId: comp.id,
            entryStatus: "SCORED",
            score: sc.score,
            recordedByAccountId: actor.id,
          },
        });
      }

      const refreshedScores = await tx.assessmentScore.findMany({
        where: { studentSubjectResultId: ssr.id },
      });
      let sum = 0;
      let max = 0;
      for (const sc of refreshedScores) {
        const comp = compMap.get(sc.assessmentComponentId);
        if (comp && sc.entryStatus === "SCORED" && sc.score !== null) {
          sum += Number(sc.score);
          max += Number(comp.maxScore);
        }
      }
      newTotal = sum;
      newPct = max > 0 ? (sum / max) * 100 : 0;
      const bands = sheet.assessmentStructure.gradingScale.bands.map((b) => ({
        minPercentage: Number(b.minPercentage),
        maxPercentage: Number(b.maxPercentage),
        gradeLabel: b.gradeLabel,
        remark: b.remark,
      }));
      const g = evaluateGradingScale(newPct, bands);
      gradeLabel = g?.gradeLabel ?? null;
      gradeRemark = g?.remark ?? null;
    }

    const updatedSsr = await tx.studentSubjectResult.update({
      where: { id: ssr.id },
      data: {
        subjectTermStatus: input.resolutionStatus,
        totalScore: newTotal,
        percentage: newPct,
        gradeLabel,
        gradeRemark,
        calculatedAt: new Date(),
      },
    });

    await tx.resultAuditLog.create({
      data: {
        branchId,
        resultSheetId: sheet.id,
        studentSubjectResultId: ssr.id,
        actorAccountId: actor.id,
        action: "EXCEPTION_RESOLVED",
        beforeData: { subjectTermStatus: beforeStatus },
        afterData: {
          subjectTermStatus: input.resolutionStatus,
          totalScore: newTotal,
          percentage: newPct,
        },
        reason: input.reason,
      },
    });

    let republishedVersion = null;
    if (wasPublished) {
      const pub = await publishSheetVersionAtomic(
        tx,
        sheet.id,
        actor.id,
        "REPUBLISHED_AFTER_EXCEPTION_RESOLUTION",
      );
      republishedVersion = pub.version;
    }

    return { studentSubjectResult: updatedSsr, republishedVersion };
  });
}

export async function finalizeAnnualResultForEnrollmentTx(
  tx: Prisma.TransactionClient,
  params: {
    branchId: string;
    studentEnrollmentId: string;
    academicSessionId: string;
    actorAccountId: string;
    gradingScaleId?: string;
    reason?: string;
    studentLabel?: string;
  },
) {
  const computed = await computeCumulativeForEnrollment(
    tx,
    params.branchId,
    params.studentEnrollmentId,
    undefined,
    params.gradingScaleId,
  );
  const label = params.studentLabel ?? params.studentEnrollmentId;

  if (
    computed.calculation.eligibleSubjectCount === 0 ||
    computed.calculation.overallAverageUnrounded === null ||
    computed.calculation.overallAverageDisplay === null
  ) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      `${label} has no eligible published subjects to compute annual results.`,
    );
  }

  const activeExisting = await tx.annualResult.findFirst({
    where: {
      branchId: params.branchId,
      studentEnrollmentId: params.studentEnrollmentId,
      status: { in: ["FINALIZED", "NEEDS_RECALCULATION"] },
    },
    orderBy: { versionNumber: "desc" },
  });

  const latestAny = await tx.annualResult.findFirst({
    where: { studentEnrollmentId: params.studentEnrollmentId },
    orderBy: { versionNumber: "desc" },
    select: { versionNumber: true },
  });

  if (activeExisting) {
    await tx.annualResult.update({
      where: { id: activeExisting.id },
      data: { status: "SUPERSEDED" },
    });
  }

  const annual = await tx.annualResult.create({
    data: {
      branchId: params.branchId,
      studentEnrollmentId: params.studentEnrollmentId,
      academicSessionId: params.academicSessionId,
      versionNumber: (latestAny?.versionNumber ?? 0) + 1,
      status: "FINALIZED",
      overallAverageUnrounded: computed.calculation.overallAverageUnrounded,
      overallAverageDisplay: computed.calculation.overallAverageDisplay,
      gradingScaleId: computed.gradingScaleId,
      gradeLabel: computed.calculation.gradeLabel,
      gradeRemark: computed.calculation.gradeRemark,
      calculationPolicyVersion: CALCULATION_POLICY_VERSION,
      sourceResultSheetVersionIds: computed.sourceResultSheetVersionIds,
      finalizedByAccountId: params.actorAccountId,
      supersedesId: activeExisting?.id ?? null,
      reason:
        params.reason ??
        (activeExisting ? "Recalculated annual result" : "Automatic annual calculation"),
    },
  });

  for (const subj of computed.calculation.subjects) {
    if (
      subj.status === "EXCLUDED" ||
      subj.averageUnrounded === null ||
      subj.averageDisplay === null
    ) {
      continue;
    }
    await tx.annualResultSubject.create({
      data: {
        branchId: params.branchId,
        annualResultId: annual.id,
        classSubjectId: subj.classSubjectId,
        subjectNameSnapshot: subj.subjectName,
        subjectCodeSnapshot: subj.subjectCode,
        termBreakdown: (computed.termBreakdownBySubject.get(subj.classSubjectId) ??
          []) as unknown as Prisma.InputJsonValue,
        eligibleTermCount: subj.eligibleTermCount,
        cumulativeAverageUnrounded: subj.averageUnrounded,
        cumulativeAverageDisplay: subj.averageDisplay,
        gradeLabel: subj.gradeLabel,
        gradeRemark: subj.gradeRemark,
      },
    });
  }

  return tx.annualResult.findUniqueOrThrow({
    where: { id: annual.id },
    include: { subjects: true },
  });
}

export async function finalizeAnnualResults(
  actor: AuthAccountDto,
  input: FinalizeAnnualResultDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const enrollments = await tx.studentEnrollment.findMany({
      where: {
        branchId,
        academicSessionId: input.academicSessionId,
        ...(input.studentEnrollmentIds
          ? { id: { in: input.studentEnrollmentIds } }
          : {}),
      },
      include: {
        student: { select: { admissionNumber: true, firstName: true, lastName: true } },
      },
    });

    if (enrollments.length === 0) {
      throw new ApiHttpError(
        404,
        ERROR_CODES.NOT_FOUND,
        "No matching student enrollments found for session",
      );
    }

    const finalizedRecords = [];

    for (const enroll of enrollments) {
      const fullAnnual = await finalizeAnnualResultForEnrollmentTx(tx, {
        branchId,
        studentEnrollmentId: enroll.id,
        academicSessionId: input.academicSessionId,
        actorAccountId: actor.id,
        gradingScaleId: input.gradingScaleId,
        reason: input.reason,
        studentLabel: `${enroll.student.firstName} ${enroll.student.lastName} (${enroll.student.admissionNumber})`,
      });
      finalizedRecords.push(fullAnnual);
    }

    return { annualResults: finalizedRecords };
  });
}

export async function getEnrollmentAnnualResults(
  actor: AuthAccountDto,
  enrollmentId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.annualResult.findMany({
    where: { branchId, studentEnrollmentId: enrollmentId },
    include: { subjects: true },
    orderBy: { versionNumber: "desc" },
  });
}
