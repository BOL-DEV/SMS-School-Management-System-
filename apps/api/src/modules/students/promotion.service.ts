import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AuthAccountDto,
  type PromoteStudentsDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { parseIsoDateUtc } from "../academics/academics.service.js";
import { syncAllActiveTermsForEnrollmentTx } from "../saas/billing.service.js";

export async function promoteStudentsManual(
  actor: AuthAccountDto,
  input: PromoteStudentsDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const promoDate = input.promotionDate
    ? parseIsoDateUtc(input.promotionDate)
    : parseIsoDateUtc(new Date().toISOString().slice(0, 10));

  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const promoTerm = await tx.academicTerm.findFirst({
      where: { id: input.promotionTermId, branchId },
    });
    if (!promoTerm || !promoTerm.isPromotionTerm) {
      throw new ApiHttpError(
        422,
        ERROR_CODES.CONSTRAINT_VIOLATION,
        "Promotion requires a configured AcademicTerm with isPromotionTerm = true",
      );
    }

    const records = [];

    for (const item of input.items) {
      const sourceEnrollment = await tx.studentEnrollment.findFirst({
        where: {
          id: item.sourceEnrollmentId,
          studentId: item.studentId,
          branchId,
        },
        include: {
          classPlacements: {
            where: { effectiveTo: null },
            take: 1,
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

      const targetEnrollment = await tx.studentEnrollment.create({
        data: {
          branchId,
          studentId: item.studentId,
          academicSessionId: input.targetAcademicSessionId,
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

    return { promotions: records };
  });
}
