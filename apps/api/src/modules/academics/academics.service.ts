import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AssignClassSubjectDto,
  type AuthAccountDto,
  type CreateAcademicSessionDto,
  type CreateAcademicTermDto,
  type CreateClassArmDto,
  type CreateClassSubjectOfferingDto,
  type CreateSchoolClassDto,
  type CreateSubjectDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { syncActiveEnrollmentsForTermTx } from "../saas/billing.service.js";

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

  return prisma.academicSession.create({
    data: {
      branchId,
      name: input.name,
      code: input.code ?? null,
      startDate,
      endDate,
      status: "DRAFT",
      createdByAccountId: actor.id,
    },
  });
}

export async function activateSession(
  actor: AuthAccountDto,
  sessionId: string,
  completePreviousActive: boolean,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const target = await tx.academicSession.findFirst({
      where: { id: sessionId, branchId },
    });
    if (!target) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic session not found in branch");
    }
    if (target.status === "ARCHIVED") {
      throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "Archived session cannot be activated");
    }

    if (completePreviousActive) {
      await tx.academicSession.updateMany({
        where: { branchId, status: "ACTIVE", id: { not: sessionId } },
        data: { status: "COMPLETED" },
      });
    } else {
      const activeOther = await tx.academicSession.findFirst({
        where: { branchId, status: "ACTIVE", id: { not: sessionId } },
        select: { id: true, name: true },
      });
      if (activeOther) {
        throw new ApiHttpError(
          409,
          ERROR_CODES.CONFLICT,
          `Cannot activate "${target.name}" while "${activeOther.name}" is still ACTIVE.`,
        );
      }
    }

    return tx.academicSession.update({
      where: { id: target.id },
      data: { status: "ACTIVE" },
    });
  });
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

  return prisma.academicSession.update({
    where: { id: existing.id },
    data: { status: "COMPLETED" },
  });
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
    select: { id: true },
  });
  if (!session) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic session not found in branch");
  }

  const conflictingTerm = await prisma.academicTerm.findFirst({
    where: {
      academicSessionId: session.id,
      OR: [{ name: input.name }, { sequenceNumber: input.sequenceNumber }],
    },
    select: { name: true, sequenceNumber: true },
  });
  if (conflictingTerm) {
    const reason =
      conflictingTerm.name === input.name
        ? `A term named "${input.name}" already exists in this session.`
        : `Sequence #${input.sequenceNumber} is already used by "${conflictingTerm.name}" in this session.`;
    throw new ApiHttpError(409, ERROR_CODES.CONFLICT, reason);
  }

  return prisma.academicTerm.create({
    data: {
      branchId,
      academicSessionId: session.id,
      name: input.name,
      sequenceNumber: input.sequenceNumber,
      startDate,
      endDate,
      isPromotionTerm: input.isPromotionTerm,
      status: "DRAFT",
    },
  });
}

export async function setTermStatus(
  actor: AuthAccountDto,
  termId: string,
  status: "ACTIVE" | "COMPLETED",
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.academicTerm.findFirst({
    where: { id: termId, branchId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic term not found in branch");
  }

  return prisma.$transaction(async (tx) => {
    if (status === "ACTIVE") {
      await tx.academicTerm.updateMany({
        where: {
          branchId,
          academicSessionId: existing.academicSessionId,
          status: "ACTIVE",
          id: { not: existing.id },
        },
        data: { status: "COMPLETED" },
      });
    }

    const updated = await tx.academicTerm.update({
      where: { id: existing.id },
      data: { status },
    });

    if (status === "ACTIVE") {
      await syncActiveEnrollmentsForTermTx(tx, updated.id, actor.id);
    }

    return updated;
  });
}

export async function listClasses(actor: AuthAccountDto, requestedBranchId?: string) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.schoolClass.findMany({
    where: { branchId },
    include: {
      arms: { orderBy: [{ displayOrder: "asc" }, { name: "asc" }] },
    },
    orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
  });
}

export async function createClass(actor: AuthAccountDto, input: CreateSchoolClassDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  return prisma.schoolClass.create({
    data: {
      branchId,
      name: input.name,
      code: input.code,
      displayOrder: input.displayOrder ?? null,
    },
    include: { arms: true },
  });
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

export async function createSubjectUnderClasses(
  actor: AuthAccountDto,
  input: CreateClassSubjectOfferingDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  const uniqueClassIds = [...new Set(input.schoolClassIds)];
  const subjectName = input.subjectName.trim();

  const [session, classes] = await Promise.all([
    prisma.academicSession.findFirst({
      where: { id: input.academicSessionId, branchId },
      select: { id: true, name: true },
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
  if (classes.length !== uniqueClassIds.length) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "One or more selected classes do not belong to this branch.",
    );
  }

  return prisma.$transaction(async (tx) => {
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

export async function assignClassSubject(actor: AuthAccountDto, input: AssignClassSubjectDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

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
