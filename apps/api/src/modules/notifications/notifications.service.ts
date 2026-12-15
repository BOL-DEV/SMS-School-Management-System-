import { getPrismaClient, type Prisma } from "@bolxolve/database";
import { ERROR_CODES, type AccountScopeDto, type AuthAccountDto } from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";

export async function createInAppNotification(
  tx: Prisma.TransactionClient,
  params: {
    recipientAccountId: string;
    scopeType: AccountScopeDto;
    organizationId?: string | null;
    branchId?: string | null;
    type: string;
    title: string;
    body: string;
    linkPath?: string | null;
    metadataJson?: Prisma.InputJsonValue;
  },
) {
  return tx.inAppNotification.create({
    data: {
      recipientAccountId: params.recipientAccountId,
      scopeType: params.scopeType,
      organizationId: params.scopeType === "ORGANIZATION" ? (params.organizationId ?? null) : null,
      branchId: params.scopeType === "BRANCH" ? (params.branchId ?? null) : null,
      type: params.type,
      title: params.title,
      body: params.body,
      linkPath: params.linkPath ?? null,
      metadataJson: params.metadataJson ?? undefined,
    },
  });
}

export async function listOwnNotifications(actor: AuthAccountDto) {
  const prisma = getPrismaClient();
  const [items, unreadCount] = await Promise.all([
    prisma.inAppNotification.findMany({
      where: { recipientAccountId: actor.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.inAppNotification.count({
      where: { recipientAccountId: actor.id, readAt: null },
    }),
  ]);
  return { notifications: items, unreadCount };
}

export async function markNotificationRead(actor: AuthAccountDto, notificationId: string) {
  const prisma = getPrismaClient();
  const existing = await prisma.inAppNotification.findFirst({
    where: { id: notificationId, recipientAccountId: actor.id },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Notification not found");
  }

  return prisma.inAppNotification.update({
    where: { id: existing.id },
    data: { readAt: existing.readAt ?? new Date() },
  });
}

export async function markAllNotificationsRead(actor: AuthAccountDto) {
  const prisma = getPrismaClient();
  const result = await prisma.inAppNotification.updateMany({
    where: { recipientAccountId: actor.id, readAt: null },
    data: { readAt: new Date() },
  });
  return { markedCount: result.count };
}
