import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type ApplyBranchStandardAssessmentDto,
  type AuthAccountDto,
  type CreateAssessmentStructureDto,
  type CreateGradingScaleDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { recordPlatformAudit } from "../platform/audit.service.js";
import { ensureResultSheetWithRosterTx } from "../results/results.service.js";

export async function listGradingScales(actor: AuthAccountDto, requestedBranchId?: string) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.gradingScale.findMany({
    where: { branchId },
    include: {
      bands: { orderBy: { displayOrder: "asc" } },
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }, { version: "desc" }],
  });
}

export async function createGradingScale(actor: AuthAccountDto, input: CreateGradingScaleDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const sortedBands = [...input.bands].sort((a, b) => a.minPercentage - b.minPercentage);
  for (let i = 0; i < sortedBands.length; i++) {
    const band = sortedBands[i]!;
    if (band.minPercentage >= band.maxPercentage) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        `Band "${band.gradeLabel}" min percentage must be strictly less than max percentage.`,
      );
    }
    if (i > 0 && band.minPercentage <= sortedBands[i - 1]!.maxPercentage) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        `Grade bands "${sortedBands[i - 1]!.gradeLabel}" and "${band.gradeLabel}" overlap (${sortedBands[i - 1]!.maxPercentage}% vs ${band.minPercentage}%).`,
      );
    }
  }

  const prisma = getPrismaClient();
  const created = await prisma.$transaction(async (tx) => {
    let version = input.version;
    if (version === undefined) {
      const agg = await tx.gradingScale.aggregate({
        where: { branchId, name: input.name },
        _max: { version: true },
      });
      version = (agg._max.version ?? 0) + 1;
    } else {
      const conflict = await tx.gradingScale.findFirst({
        where: { branchId, name: input.name, version },
        select: { id: true },
      });
      if (conflict) {
        throw new ApiHttpError(
          409,
          ERROR_CODES.CONFLICT,
          `Grading scale "${input.name}" v${version} already exists in this branch.`,
        );
      }
    }

    if (input.activateImmediately && input.exclusive) {
      await tx.gradingScale.updateMany({
        where: { branchId, status: "ACTIVE" },
        data: { status: "ARCHIVED" },
      });
    }

    const scale = await tx.gradingScale.create({
      data: {
        branchId,
        name: input.name,
        version,
        status: input.activateImmediately ? "ACTIVE" : "DRAFT",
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

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: actor.organizationId ?? null,
    branchId,
    actionType: "GRADING_SCALE_CREATED",
    targetType: "GradingScale",
    targetId: created.id,
    summary: `Created grading scale "${created.name}" v${created.version} (${created.bands.length} bands)`,
  });

  return created;
}

export async function activateGradingScale(
  actor: AuthAccountDto,
  scaleId: string,
  requestedBranchId?: string,
  exclusive = false,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.gradingScale.findFirst({
    where: { id: scaleId, branchId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Grading scale not found");
  }

  return prisma.$transaction(async (tx) => {
    if (exclusive) {
      await tx.gradingScale.updateMany({
        where: { branchId, status: "ACTIVE", id: { not: existing.id } },
        data: { status: "ARCHIVED" },
      });
    }
    return tx.gradingScale.update({
      where: { id: existing.id },
      data: { status: "ACTIVE" },
      include: { bands: { orderBy: { displayOrder: "asc" } } },
    });
  });
}

export async function archiveGradingScale(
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
    data: { status: "ARCHIVED" },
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

export async function applyBranchStandardAssessment(
  actor: AuthAccountDto,
  input: ApplyBranchStandardAssessmentDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const totalMax = input.components.reduce((acc, c) => acc + c.maxScore, 0);
  if (Math.abs(totalMax - 100) > 0.001) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      `Assessment components must total 100 (currently ${totalMax}).`,
    );
  }

  const seenCodes = new Set<string>();
  for (const comp of input.components) {
    const normCode = comp.code.trim().toUpperCase();
    if (seenCodes.has(normCode)) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        `Duplicate component code "${normCode}" in assessment structure.`,
      );
    }
    seenCodes.add(normCode);
  }

  const prisma = getPrismaClient();
  const [term, gradingScale] = await Promise.all([
    prisma.academicTerm.findFirst({
      where: { id: input.academicTermId, branchId },
      select: { id: true, name: true, academicSessionId: true },
    }),
    prisma.gradingScale.findFirst({
      where: { id: input.gradingScaleId, branchId },
      select: { id: true, name: true, version: true, status: true },
    }),
  ]);

  if (!term) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic term not found in branch");
  }
  if (!gradingScale) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Grading scale not found in branch");
  }

  const classSubjects = await prisma.classSubject.findMany({
    where: {
      branchId,
      academicSessionId: term.academicSessionId,
      status: "ACTIVE",
      ...(input.classSubjectIds?.length ? { id: { in: input.classSubjectIds } } : {}),
    },
    select: { id: true },
  });

  if (classSubjects.length === 0) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      "No active subjects found for this term's academic session. Add subjects under Classes & Academics first.",
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    if (gradingScale.status !== "ACTIVE") {
      await tx.gradingScale.update({
        where: { id: gradingScale.id },
        data: { status: "ACTIVE" },
      });
    }

    const existingStructures = await tx.assessmentStructure.findMany({
      where: {
        branchId,
        academicTermId: term.id,
        classSubjectId: { in: classSubjects.map((cs) => cs.id) },
      },
      include: {
        _count: { select: { resultSheets: true } },
      },
    });
    const byCsId = new Map(existingStructures.map((s) => [s.classSubjectId, s]));

    let createdCount = 0;
    let updatedCount = 0;
    let skippedLockedCount = 0;

    for (const cs of classSubjects) {
      const existing = byCsId.get(cs.id);
      if (!existing) {
        const created = await tx.assessmentStructure.create({
          data: {
            branchId,
            classSubjectId: cs.id,
            academicTermId: term.id,
            gradingScaleId: gradingScale.id,
            name: input.name ?? "Branch Standard",
            status: "ACTIVE",
          },
        });
        await tx.assessmentComponent.createMany({
          data: input.components.map((c, idx) => ({
            branchId,
            assessmentStructureId: created.id,
            name: c.name,
            code: c.code,
            maxScore: c.maxScore,
            displayOrder: c.displayOrder ?? idx + 1,
            isRequired: c.isRequired,
          })),
        });
        await ensureResultSheetWithRosterTx(tx, {
          branchId,
          classSubjectId: cs.id,
          academicTermId: term.id,
          assessmentStructureId: created.id,
          actorAccountId: actor.id,
        });
        createdCount += 1;
        continue;
      }

      if (existing.status === "LOCKED" || existing._count.resultSheets > 0) {
        skippedLockedCount += 1;
        continue;
      }

      await tx.assessmentComponent.deleteMany({
        where: { assessmentStructureId: existing.id, branchId },
      });
      await tx.assessmentStructure.update({
        where: { id: existing.id },
        data: {
          gradingScaleId: gradingScale.id,
          name: input.name ?? existing.name ?? "Branch Standard",
          status: "ACTIVE",
        },
      });
      await tx.assessmentComponent.createMany({
        data: input.components.map((c, idx) => ({
          branchId,
          assessmentStructureId: existing.id,
          name: c.name,
          code: c.code,
          maxScore: c.maxScore,
          displayOrder: c.displayOrder ?? idx + 1,
          isRequired: c.isRequired,
        })),
      });
      await ensureResultSheetWithRosterTx(tx, {
        branchId,
        classSubjectId: cs.id,
        academicTermId: term.id,
        assessmentStructureId: existing.id,
        actorAccountId: actor.id,
      });
      updatedCount += 1;
    }

    return {
      createdCount,
      updatedCount,
      skippedLockedCount,
      totalTargeted: classSubjects.length,
    };
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: actor.organizationId ?? null,
    branchId,
    actionType: "ASSESSMENT_STANDARD_APPLIED",
    targetType: "AcademicTerm",
    targetId: term.id,
    summary: `Applied branch assessment standard (${input.components.map((c) => `${c.code}:${c.maxScore}`).join(" + ")}) for "${term.name}": ${result.createdCount} created, ${result.updatedCount} updated, ${result.skippedLockedCount} locked/in-use skipped`,
    metadata: result,
  });

  return result;
}
