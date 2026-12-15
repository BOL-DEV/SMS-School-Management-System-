import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AuthAccountDto,
  type CreateAssessmentStructureDto,
  type CreateGradingScaleDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";

export async function listGradingScales(actor: AuthAccountDto, requestedBranchId?: string) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.gradingScale.findMany({
    where: { branchId },
    include: {
      bands: { orderBy: { displayOrder: "asc" } },
    },
    orderBy: [{ name: "asc" }, { version: "desc" }],
  });
}

export async function createGradingScale(actor: AuthAccountDto, input: CreateGradingScaleDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  for (const band of input.bands) {
    if (band.minPercentage > band.maxPercentage) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        `Band ${band.gradeLabel} minPercentage cannot exceed maxPercentage`,
      );
    }
  }

  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const scale = await tx.gradingScale.create({
      data: {
        branchId,
        name: input.name,
        version: input.version,
        status: "DRAFT",
      },
    });

    await tx.gradingScaleBand.createMany({
      data: input.bands.map((b) => ({
        branchId,
        gradingScaleId: scale.id,
        minPercentage: b.minPercentage,
        maxPercentage: b.maxPercentage,
        gradeLabel: b.gradeLabel,
        remark: b.remark ?? null,
        displayOrder: b.displayOrder,
      })),
    });

    return tx.gradingScale.findUniqueOrThrow({
      where: { id: scale.id },
      include: { bands: { orderBy: { displayOrder: "asc" } } },
    });
  });
}

export async function activateGradingScale(
  actor: AuthAccountDto,
  scaleId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.gradingScale.findFirst({
    where: { id: scaleId, branchId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Grading scale not found");
  }

  return prisma.gradingScale.update({
    where: { id: existing.id },
    data: { status: "ACTIVE" },
    include: { bands: { orderBy: { displayOrder: "asc" } } },
  });
}

export async function listAssessmentStructures(
  actor: AuthAccountDto,
  filters: { branchId?: string; academicTermId?: string; classSubjectId?: string },
) {
  const branchId = await resolveOperationalBranchId(actor, filters.branchId);
  const prisma = getPrismaClient();

  return prisma.assessmentStructure.findMany({
    where: {
      branchId,
      ...(filters.academicTermId ? { academicTermId: filters.academicTermId } : {}),
      ...(filters.classSubjectId ? { classSubjectId: filters.classSubjectId } : {}),
    },
    include: {
      components: { orderBy: { displayOrder: "asc" } },
      gradingScale: { include: { bands: { orderBy: { displayOrder: "asc" } } } },
      classSubject: {
        include: {
          schoolClass: { select: { id: true, name: true } },
          subject: { select: { id: true, name: true, code: true } },
        },
      },
      academicTerm: { select: { id: true, name: true, sequenceNumber: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function createAssessmentStructure(
  actor: AuthAccountDto,
  input: CreateAssessmentStructureDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const structure = await tx.assessmentStructure.create({
      data: {
        branchId,
        classSubjectId: input.classSubjectId,
        academicTermId: input.academicTermId,
        gradingScaleId: input.gradingScaleId,
        name: input.name ?? null,
        status: "DRAFT",
      },
    });

    await tx.assessmentComponent.createMany({
      data: input.components.map((c) => ({
        branchId,
        assessmentStructureId: structure.id,
        name: c.name,
        code: c.code,
        maxScore: c.maxScore,
        displayOrder: c.displayOrder,
        isRequired: c.isRequired,
      })),
    });

    return tx.assessmentStructure.findUniqueOrThrow({
      where: { id: structure.id },
      include: {
        components: { orderBy: { displayOrder: "asc" } },
        gradingScale: { include: { bands: { orderBy: { displayOrder: "asc" } } } },
      },
    });
  });
}

export async function activateAssessmentStructure(
  actor: AuthAccountDto,
  structureId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.assessmentStructure.findFirst({
    where: { id: structureId, branchId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Assessment structure not found");
  }
  if (existing.status === "LOCKED") {
    throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "Locked structure cannot be modified");
  }

  return prisma.assessmentStructure.update({
    where: { id: existing.id },
    data: { status: "ACTIVE" },
    include: { components: { orderBy: { displayOrder: "asc" } } },
  });
}
