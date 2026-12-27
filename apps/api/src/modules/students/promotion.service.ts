import { getPrismaClient, type Prisma } from "@bolxolve/database";
import {
  ERROR_CODES,
  PERMISSIONS,
  type AuthAccountDto,
  type PromoteStudentsDto,
} from "@bolxolve/contracts";
import { evaluateGradingScale, resolveNextClassId, sortClassesByHierarchy } from "@bolxolve/utils";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { copyClassSubjectsToSessionTx, parseIsoDateUtc } from "../academics/academics.service.js";
import { recordBranchAudit } from "../platform/audit.service.js";
import { resolveGradingBandsForSession } from "../results/cumulative.service.js";
import { syncAllActiveTermsForEnrollmentTx } from "../saas/billing.service.js";

function canAdminCatchupCompletedSession(actor: AuthAccountDto): boolean {
  return (
    actor.permissions.includes(PERMISSIONS.ACADEMICS_MANAGE) ||
    actor.permissions.includes(PERMISSIONS.TEACHERS_ASSIGN) ||
    actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE)
  );
}

async function syncPromotedStudentIntoOpenSheetsTx(
  tx: Prisma.TransactionClient,
  params: {
    branchId: string;
    targetSessionId: string;
    targetClassId: string;
    targetArmId: string | null;
    targetEnrollmentId: string;
    targetPlacementId: string;
  },
): Promise<void> {
  const openSheets = await tx.resultSheet.findMany({
    where: {
      branchId: params.branchId,
      status: {
        in: ["DRAFT", "RETURNED_FOR_CORRECTION", "REOPENED", "UNDER_BRANCH_REVIEW"],
      },
      classSubject: {
        academicSessionId: params.targetSessionId,
        schoolClassId: params.targetClassId,
      },
      ...(params.targetArmId
        ? { OR: [{ classArmId: null }, { classArmId: params.targetArmId }] }
        : { classArmId: null }),
    },
    select: { id: true },
  });

  for (const sheet of openSheets) {
    const existingRow = await tx.studentSubjectResult.findFirst({
      where: {
        resultSheetId: sheet.id,
        studentEnrollmentId: params.targetEnrollmentId,
      },
      select: { id: true },
    });
    if (existingRow) continue;

    await tx.studentSubjectResult.create({
      data: {
        branchId: params.branchId,
        resultSheetId: sheet.id,
        studentEnrollmentId: params.targetEnrollmentId,
        studentClassPlacementId: params.targetPlacementId,
        subjectTermStatus: "MISSING",
      },
    });
  }
}

function deriveNextSessionNameAndDates(source: { name: string; endDate: Date }) {
  const startDate = new Date(source.endDate.getTime() + 86_400_000);
  const endDate = new Date(startDate.getTime());
  endDate.setUTCFullYear(endDate.getUTCFullYear() + 1);
  endDate.setUTCDate(endDate.getUTCDate() - 30);

  const match = source.name.match(/(\d{4})\s*\/\s*(\d{4})/);
  const baseName = match
    ? source.name.replace(match[0], `${Number(match[1]) + 1}/${Number(match[2]) + 1}`)
    : `${startDate.getUTCFullYear()}/${endDate.getUTCFullYear()}`;
  return { baseName: baseName.slice(0, 95), startDate, endDate };
}

export async function promoteStudentsManual(
  actor: AuthAccountDto,
  input: PromoteStudentsDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const promoDate = input.promotionDate
    ? parseIsoDateUtc(input.promotionDate)
    : parseIsoDateUtc(new Date().toISOString().slice(0, 10));

  const prisma = getPrismaClient();

  const outcome = await prisma.$transaction(async (tx) => {
    const promoTerm = await tx.academicTerm.findFirst({
      where: { id: input.promotionTermId, branchId },
      include: { academicSession: true },
    });
    if (!promoTerm || !promoTerm.isPromotionTerm) {
      throw new ApiHttpError(
        422,
        ERROR_CODES.CONSTRAINT_VIOLATION,
        "Promotion requires a configured AcademicTerm with isPromotionTerm = true",
      );
    }

    const needsTargetSession = input.items.some((item) => item.action !== "GRADUATE");
    let targetSessionRecord: { id: string; name: string } | null = null;

    if (needsTargetSession) {
      if (input.targetAcademicSessionId) {
        targetSessionRecord = await tx.academicSession.findFirst({
          where: { id: input.targetAcademicSessionId, branchId },
          select: { id: true, name: true },
        });
        if (!targetSessionRecord) {
          throw new ApiHttpError(
            422,
            ERROR_CODES.CONSTRAINT_VIOLATION,
            "Target academic session does not belong to this branch.",
          );
        }
      } else if (input.autoCreateNextSession) {
        const existingNext = await tx.academicSession.findFirst({
          where: {
            branchId,
            id: { not: promoTerm.academicSessionId },
            status: "DRAFT",
            startDate: { gte: promoTerm.academicSession.startDate },
          },
          orderBy: { startDate: "asc" },
          select: { id: true, name: true },
        });
        if (existingNext) {
          targetSessionRecord = existingNext;
        } else {
          const derived = deriveNextSessionNameAndDates(promoTerm.academicSession);
          let nextName = derived.baseName;
          const clash = await tx.academicSession.findFirst({
            where: { branchId, name: nextName },
            select: { id: true },
          });
          if (clash) {
            nextName = `${derived.baseName} (${Date.now().toString(36).slice(-4).toUpperCase()})`.slice(0, 100);
          }
          const createdSession = await tx.academicSession.create({
            data: {
              branchId,
              name: nextName,
              startDate: derived.startDate,
              endDate: derived.endDate,
              status: "DRAFT",
              createdByAccountId: actor.id,
            },
            select: { id: true, name: true },
          });
          await copyClassSubjectsToSessionTx(tx, branchId, createdSession.id, promoTerm.academicSessionId);
          targetSessionRecord = createdSession;
        }
      } else {
        throw new ApiHttpError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          "Target academic session (or auto-create next session) is required for promotion.",
        );
      }
    }

    const isCompletedSession = promoTerm.academicSession.status === "COMPLETED";
    const isCatchupAdmin = canAdminCatchupCompletedSession(actor);

    const records = [];
    const graduatedStudents = [];

    for (const item of input.items) {
      const sourceEnrollment = await tx.studentEnrollment.findFirst({
        where: {
          id: item.sourceEnrollmentId,
          studentId: item.studentId,
          branchId,
        },
        include: {
          student: { select: { firstName: true, lastName: true, admissionNumber: true } },
          classPlacements: {
            where: { effectiveTo: null },
            take: 1,
            include: {
              schoolClass: {
                select: {
                  id: true,
                  name: true,
                  isGraduatingClass: true,
                  allowNextClassPromotion: true,
                },
              },
              classArm: { select: { id: true, name: true } },
            },
          },
        },
      });

      const sourcePlacement = sourceEnrollment?.classPlacements[0];
      if (!sourceEnrollment || !sourcePlacement) {
        throw new ApiHttpError(
          404,
          ERROR_CODES.NOT_FOUND,
          `Active source enrollment/placement not found for student ${item.studentId}`,
        );
      }
      if (sourceEnrollment.status === "COMPLETED") {
        throw new ApiHttpError(
          409,
          ERROR_CODES.CONFLICT,
          `${sourceEnrollment.student.firstName} ${sourceEnrollment.student.lastName} has already been processed for this session.`,
        );
      }
      if (sourceEnrollment.academicSessionId !== promoTerm.academicSessionId) {
        throw new ApiHttpError(
          422,
          ERROR_CODES.CONSTRAINT_VIOLATION,
          "Source enrollment must belong to the Promotion Term session",
        );
      }

      const classTeacher = await tx.classTeacherAssignment.findFirst({
        where: {
          branchId,
          academicSessionId: sourceEnrollment.academicSessionId,
          schoolClassId: sourcePlacement.schoolClassId,
          status: "ACTIVE",
          teacherProfile: { accountId: actor.id },
        },
        select: { id: true },
      });
      const canActOnItem = Boolean(classTeacher) || (isCompletedSession && isCatchupAdmin);

      if (item.action === "GRADUATE") {
        if (!sourcePlacement.schoolClass.isGraduatingClass) {
          throw new ApiHttpError(
            422,
            ERROR_CODES.CONSTRAINT_VIOLATION,
            `${sourcePlacement.schoolClass.name} is not configured as a graduating class.`,
          );
        }
        if (!canActOnItem) {
          throw new ApiHttpError(
            403,
            ERROR_CODES.FORBIDDEN,
            "Graduation must be performed by the active Class Teacher assigned to the student's class (or an administrator for completed sessions).",
          );
        }

        await tx.studentClassPlacement.update({
          where: { id: sourcePlacement.id },
          data: { effectiveTo: promoDate },
        });
        await tx.studentEnrollment.update({
          where: { id: sourceEnrollment.id },
          data: { status: "COMPLETED" },
        });
        const student = await tx.student.update({
          where: { id: item.studentId },
          data: { status: "GRADUATED" },
        });
        graduatedStudents.push({ student, enrollmentId: sourceEnrollment.id });
        continue;
      }

      if (!canActOnItem) {
        throw new ApiHttpError(
          403,
          ERROR_CODES.FORBIDDEN,
          "Promotion must be performed by the active Class Teacher assigned to the student's class (or an administrator for completed sessions).",
        );
      }

      if (!targetSessionRecord || !item.targetClassId) {
        throw new ApiHttpError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          "Target academic session and destination class are required for promotion.",
        );
      }

      if (
        item.targetClassId !== sourcePlacement.schoolClassId &&
        sourcePlacement.schoolClass.isGraduatingClass &&
        !sourcePlacement.schoolClass.allowNextClassPromotion
      ) {
        throw new ApiHttpError(
          422,
          ERROR_CODES.CONSTRAINT_VIOLATION,
          `${sourcePlacement.schoolClass.name} is configured as a terminal graduating class — graduate students or keep them repeating in the same class.`,
        );
      }

      const existingTargetEnrollment = await tx.studentEnrollment.findFirst({
        where: {
          branchId,
          studentId: item.studentId,
          academicSessionId: targetSessionRecord.id,
        },
        select: { id: true },
      });
      if (existingTargetEnrollment) {
        throw new ApiHttpError(
          409,
          ERROR_CODES.CONFLICT,
          `${sourceEnrollment.student.firstName} ${sourceEnrollment.student.lastName} already has an enrollment in ${targetSessionRecord.name}.`,
        );
      }

      let resolvedTargetArmId = item.targetClassArmId ?? null;
      if (!resolvedTargetArmId && sourcePlacement.classArm?.name) {
        const targetArms = await tx.classArm.findMany({
          where: { branchId, schoolClassId: item.targetClassId },
          select: { id: true, name: true },
        });
        const sourceArmName = sourcePlacement.classArm.name.trim().toLowerCase();
        const matchingArm = targetArms.find((a) => a.name.trim().toLowerCase() === sourceArmName);
        if (matchingArm) {
          resolvedTargetArmId = matchingArm.id;
        }
      }

      const targetEnrollment = await tx.studentEnrollment.create({
        data: {
          branchId,
          studentId: item.studentId,
          academicSessionId: targetSessionRecord.id,
          enrollmentDate: promoDate,
          status: "ACTIVE",
          createdByAccountId: actor.id,
        },
      });

      const targetPlacement = await tx.studentClassPlacement.create({
        data: {
          branchId,
          studentEnrollmentId: targetEnrollment.id,
          schoolClassId: item.targetClassId,
          classArmId: resolvedTargetArmId,
          effectiveFrom: promoDate,
          changeReason: "PROMOTION",
          recordedByAccountId: actor.id,
        },
      });

      await tx.studentEnrollment.update({
        where: { id: sourceEnrollment.id },
        data: { status: "COMPLETED" },
      });

      // Trigger trg_student_promotion_provenance verifies Class Teacher or admin completed-session catch-up
      const promotionRecord = await tx.studentPromotionRecord.create({
        data: {
          branchId,
          studentId: item.studentId,
          promotionTermId: promoTerm.id,
          sourceEnrollmentId: sourceEnrollment.id,
          sourcePlacementId: sourcePlacement.id,
          targetEnrollmentId: targetEnrollment.id,
          targetPlacementId: targetPlacement.id,
          performedByAccountId: actor.id,
          note: item.note ?? null,
        },
      });

      records.push({
        promotionRecord,
        targetEnrollment,
        targetPlacement,
      });

      await syncAllActiveTermsForEnrollmentTx(tx, targetEnrollment.id, actor.id);
      await syncPromotedStudentIntoOpenSheetsTx(tx, {
        branchId,
        targetSessionId: targetSessionRecord.id,
        targetClassId: item.targetClassId,
        targetArmId: resolvedTargetArmId,
        targetEnrollmentId: targetEnrollment.id,
        targetPlacementId: targetPlacement.id,
      });
    }

    return {
      promotions: records,
      graduated: graduatedStudents,
      targetAcademicSession: targetSessionRecord,
    };
  });

  if (outcome.promotions.length > 0 || outcome.graduated.length > 0) {
    await recordBranchAudit(actor, branchId, {
      actionType: "STUDENT_PROMOTION_BATCH",
      targetType: "ACADEMIC_TERM",
      targetId: input.promotionTermId,
      summary: `Processed ${outcome.promotions.length} promotion(s) and ${outcome.graduated.length} graduation(s)`,
    });
  }

  return outcome;
}

export async function listCatchupPromotions(
  actor: AuthAccountDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const [sessions, branchClasses] = await Promise.all([
    prisma.academicSession.findMany({
      where: { branchId },
      include: { terms: { orderBy: { sequenceNumber: "asc" } } },
      orderBy: { startDate: "desc" },
    }),
    prisma.schoolClass.findMany({
      where: { branchId },
      select: {
        id: true,
        name: true,
        code: true,
        displayOrder: true,
        isGraduatingClass: true,
        allowNextClassPromotion: true,
        defaultNextClassId: true,
      },
    }),
  ]);

  const sortedClasses = sortClassesByHierarchy(branchClasses);
  const activeTargetSession = sessions.find((s) => s.status === "ACTIVE") ?? null;
  const completedSessions = sessions.filter((s) => s.status === "COMPLETED");

  if (completedSessions.length === 0) {
    return {
      activeTargetSession: activeTargetSession
        ? { id: activeTargetSession.id, name: activeTargetSession.name }
        : null,
      classes: sortedClasses,
      sessions: [],
      totalPendingStudents: 0,
    };
  }

  const completedSessionIds = completedSessions.map((s) => s.id);
  const pendingEnrollments = await prisma.studentEnrollment.findMany({
    where: {
      branchId,
      academicSessionId: { in: completedSessionIds },
      status: "ACTIVE",
      student: {
        status: "ACTIVE",
        ...(activeTargetSession
          ? {
              enrollments: {
                none: {
                  branchId,
                  academicSessionId: activeTargetSession.id,
                },
              },
            }
          : {}),
      },
    },
    include: {
      student: {
        select: {
          id: true,
          firstName: true,
          lastName: true,
          middleName: true,
          admissionNumber: true,
        },
      },
      classPlacements: {
        where: { effectiveTo: null },
        take: 1,
        include: {
          schoolClass: {
            select: {
              id: true,
              name: true,
              isGraduatingClass: true,
              allowNextClassPromotion: true,
              defaultNextClassId: true,
            },
          },
          classArm: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }],
  });

  const enrollmentIds = pendingEnrollments.map((e) => e.id);
  const scoreRows =
    enrollmentIds.length > 0
      ? await prisma.studentSubjectResult.findMany({
          where: {
            branchId,
            studentEnrollmentId: { in: enrollmentIds },
            percentage: { not: null },
          },
          select: {
            studentEnrollmentId: true,
            percentage: true,
          },
        })
      : [];

  const avgByEnrollment = new Map<string, number>();
  const scoreAgg = new Map<string, { sum: number; count: number }>();
  for (const row of scoreRows) {
    if (row.percentage === null) continue;
    const agg = scoreAgg.get(row.studentEnrollmentId) ?? { sum: 0, count: 0 };
    agg.sum += Number(row.percentage);
    agg.count += 1;
    scoreAgg.set(row.studentEnrollmentId, agg);
  }
  for (const [enrId, agg] of scoreAgg.entries()) {
    avgByEnrollment.set(enrId, agg.sum / agg.count);
  }

  const resolvedBandsBySession = new Map<string, Awaited<ReturnType<typeof resolveGradingBandsForSession>>["bands"]>();
  for (const ses of completedSessions) {
    const hasPending = pendingEnrollments.some((e) => e.academicSessionId === ses.id);
    if (!hasPending) continue;
    const resolved = await resolveGradingBandsForSession(prisma, branchId, ses.id);
    resolvedBandsBySession.set(ses.id, resolved.bands);
  }

  const sessionMap = new Map<
    string,
    {
      sessionId: string;
      sessionName: string;
      promotionTermId: string | null;
      promotionTermName: string | null;
      classes: Map<
        string,
        {
          schoolClassId: string;
          schoolClassName: string;
          isGraduatingClass: boolean;
          allowNextClassPromotion: boolean;
          suggestedTargetClassId: string;
          students: Array<{
            studentId: string;
            enrollmentId: string;
            admissionNumber: string;
            fullName: string;
            armName: string | null;
            cumulativeAverage: number | null;
            gradeLabel: string | null;
          }>;
        }
      >;
    }
  >();

  for (const ses of completedSessions) {
    const promoTerm = ses.terms.find((t) => t.isPromotionTerm) ?? null;
    sessionMap.set(ses.id, {
      sessionId: ses.id,
      sessionName: ses.name,
      promotionTermId: promoTerm?.id ?? null,
      promotionTermName: promoTerm?.name ?? null,
      classes: new Map(),
    });
  }

  for (const enr of pendingEnrollments) {
    const pl = enr.classPlacements[0];
    if (!pl) continue;
    const sesEntry = sessionMap.get(enr.academicSessionId);
    if (!sesEntry) continue;

    let classEntry = sesEntry.classes.get(pl.schoolClassId);
    if (!classEntry) {
      const node = sortedClasses.find((c) => c.id === pl.schoolClassId) ?? pl.schoolClass;
      classEntry = {
        schoolClassId: pl.schoolClassId,
        schoolClassName: pl.schoolClass.name,
        isGraduatingClass: pl.schoolClass.isGraduatingClass,
        allowNextClassPromotion: pl.schoolClass.allowNextClassPromotion,
        suggestedTargetClassId: resolveNextClassId(node, sortedClasses),
        students: [],
      };
      sesEntry.classes.set(pl.schoolClassId, classEntry);
    }

    const avg = avgByEnrollment.get(enr.id) ?? null;
    const bands = resolvedBandsBySession.get(enr.academicSessionId) ?? [];
    const gradeLabel =
      avg !== null && bands.length > 0 ? (evaluateGradingScale(avg, bands)?.gradeLabel ?? null) : null;
    const fullName = [enr.student.lastName, enr.student.firstName, enr.student.middleName]
      .filter(Boolean)
      .join(" ");

    classEntry.students.push({
      studentId: enr.student.id,
      enrollmentId: enr.id,
      admissionNumber: enr.student.admissionNumber,
      fullName,
      armName: pl.classArm?.name ?? null,
      cumulativeAverage: avg,
      gradeLabel,
    });
  }

  const classRank = new Map(sortedClasses.map((c, idx) => [c.id, idx]));
  const resultSessions = Array.from(sessionMap.values())
    .map((s) => ({
      sessionId: s.sessionId,
      sessionName: s.sessionName,
      promotionTermId: s.promotionTermId,
      promotionTermName: s.promotionTermName,
      pendingCount: Array.from(s.classes.values()).reduce((sum, c) => sum + c.students.length, 0),
      classes: Array.from(s.classes.values()).sort(
        (a, b) => (classRank.get(a.schoolClassId) ?? 999) - (classRank.get(b.schoolClassId) ?? 999),
      ),
    }))
    .filter((s) => s.pendingCount > 0);

  return {
    activeTargetSession: activeTargetSession
      ? { id: activeTargetSession.id, name: activeTargetSession.name }
      : null,
    classes: sortedClasses,
    sessions: resultSessions,
    totalPendingStudents: resultSessions.reduce((sum, s) => sum + s.pendingCount, 0),
  };
}
