import { getPrismaClient, Prisma } from "@bolxolve/database";

export type AuditSeverity = "INFO" | "WARNING" | "CRITICAL";

export interface RecordPlatformAuditInput {
  actorAccountId?: string | null;
  actorUsername?: string | null;
  organizationId?: string | null;
  branchId?: string | null;
  actionType: string;
  severity?: AuditSeverity;
  targetType?: string | null;
  targetId?: string | null;
  summary: string;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
}

export async function recordPlatformAudit(input: RecordPlatformAuditInput): Promise<void> {
  try {
    const prisma = getPrismaClient();
    await prisma.platformAuditLog.create({
      data: {
        actorAccountId: input.actorAccountId ?? null,
        actorUsername: input.actorUsername ?? null,
        organizationId: input.organizationId ?? null,
        branchId: input.branchId ?? null,
        actionType: input.actionType,
        severity: input.severity ?? "INFO",
        targetType: input.targetType ?? null,
        targetId: input.targetId ?? null,
        summary: input.summary,
        metadataJson: input.metadata
          ? (input.metadata as Prisma.InputJsonValue)
          : Prisma.JsonNull,
        ipAddress: input.ipAddress ?? null,
      },
    });
  } catch {
    // Non-blocking audit logger must never fail primary operations
  }
}

export async function recordBranchAudit(
  actor: { id: string; username: string; organizationId?: string | null },
  branchId: string,
  params: {
    actionType: string;
    severity?: AuditSeverity;
    targetType: string;
    targetId?: string | null;
    summary: string;
    metadata?: Record<string, unknown> | null;
  },
): Promise<void> {
  try {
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
  } catch {
    // Non-blocking audit logger must never fail primary operations
  }
}

export async function listPlatformAuditLogs(filters: {
  actor?: string;
  organizationId?: string;
  branchId?: string;
  actionType?: string;
  severity?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}) {
  const prisma = getPrismaClient();
  const safePage = Math.max(1, filters.page ?? 1);
  const safePageSize = Math.min(Math.max(1, filters.pageSize ?? 20), 100);

  const actorQuery = filters.actor?.trim();
  const fromDate = filters.from ? new Date(filters.from) : null;
  const toDate = filters.to ? new Date(`${filters.to}T23:59:59.999Z`) : null;

  const where: Prisma.PlatformAuditLogWhereInput = {
    ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
    ...(filters.branchId ? { branchId: filters.branchId } : {}),
    ...(filters.actionType ? { actionType: filters.actionType } : {}),
    ...(filters.severity && ["INFO", "WARNING", "CRITICAL"].includes(filters.severity)
      ? { severity: filters.severity }
      : {}),
    ...(fromDate || toDate
      ? {
          createdAt: {
            ...(fromDate && !Number.isNaN(fromDate.getTime()) ? { gte: fromDate } : {}),
            ...(toDate && !Number.isNaN(toDate.getTime()) ? { lte: toDate } : {}),
          },
        }
      : {}),
    ...(actorQuery
      ? {
          OR: [
            { actorUsername: { contains: actorQuery, mode: "insensitive" } },
            { actorAccount: { fullName: { contains: actorQuery, mode: "insensitive" } } },
            { summary: { contains: actorQuery, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [events, total, actionTypes] = await Promise.all([
    prisma.platformAuditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safePageSize,
      take: safePageSize,
      include: {
        actorAccount: {
          select: { id: true, username: true, fullName: true, scopeType: true },
        },
        organization: { select: { id: true, name: true, slug: true } },
        branch: { select: { id: true, name: true, code: true, slug: true } },
      },
    }),
    prisma.platformAuditLog.count({ where }),
    prisma.platformAuditLog.findMany({
      distinct: ["actionType"],
      select: { actionType: true },
      orderBy: { actionType: "asc" },
    }),
  ]);

  return {
    events,
    actionTypes: actionTypes.map((a) => a.actionType),
    pagination: {
      page: safePage,
      pageSize: safePageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / safePageSize)),
    },
  };
}
