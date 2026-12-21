import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AuthAccountDto,
  type PromoteStudentsDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { copyClassSubjectsToSessionTx, parseIsoDateUtc } from "../academics/academics.service.js";
import { recordBranchAudit } from "../platform/audit.service.js";
import { syncAllActiveTermsForEnrollmentTx } from "../saas/billing.service.js";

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

      if (item.action === "GRADUATE") {
        if (!sourcePlacement.schoolClass.isGraduatingClass) {
          throw new ApiHttpError(
            422,
            ERROR_CODES.CONSTRAINT_VIOLATION,
            `${sourcePlacement.schoolClass.name} is not configured as a graduating class.`,
          );
        }
        if (sourceEnrollment.academicSessionId !== promoTerm.academicSessionId) {
          throw new ApiHttpError(
            422,
            ERROR_CODES.CONSTRAINT_VIOLATION,
            "Graduating enrollment must belong to the Promotion Term session",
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
        if (!classTeacher) {
          throw new ApiHttpError(
            403,
            ERROR_CODES.FORBIDDEN,
            "Graduation must be performed by the active Class Teacher assigned to the student's class",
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
          classArmId: item.targetClassArmId ?? null,
          effectiveFrom: promoDate,
          changeReason: "PROMOTION",
          recordedByAccountId: actor.id,
        },
      });

      await tx.studentEnrollment.update({
        where: { id: sourceEnrollment.id },
        data: { status: "COMPLETED" },
      });

      // Trigger trg_student_promotion_provenance strictly verifies Class Teacher assignment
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
