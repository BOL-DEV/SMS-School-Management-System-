import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AccountScopeDto,
  type AuthAccountDto,
  type CreateAccountDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { hashPassword } from "../../security/password.js";
import {
  assertBranchAccess,
  assertOrganizationAccess,
} from "../../security/tenant-guard.js";
import { allocateUniqueUsername } from "../../security/username.js";
import { recordPlatformAudit } from "../platform/audit.service.js";

const SAFE_ACCOUNT_SELECT = {
  id: true,
  username: true,
  fullName: true,
  email: true,
  phoneNumber: true,
  scopeType: true,
  organizationId: true,
  branchId: true,
  status: true,
  mustChangePassword: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  accountRoles: {
    include: {
      role: { select: { id: true, name: true, scopeType: true } },
    },
  },
} as const;

async function assertActorOwnsTargetAccount(actor: AuthAccountDto, targetAccountId: string) {
  const prisma = getPrismaClient();
  const target = await prisma.userAccount.findUnique({
    where: { id: targetAccountId },
    include: {
      branch: { select: { id: true, organizationId: true } },
    },
  });

  if (!target) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "User account not found");
  }

  if (actor.scopeType === "PLATFORM") {
    return target;
  }

  if (actor.scopeType === "ORGANIZATION" && actor.organizationId) {
    if (target.scopeType === "ORGANIZATION" && target.organizationId === actor.organizationId) {
      return target;
    }
    if (target.scopeType === "BRANCH" && target.branch?.organizationId === actor.organizationId) {
      return target;
    }
    throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Account belongs to another organization");
  }

  if (actor.scopeType === "BRANCH" && actor.branchId) {
    if (target.scopeType === "BRANCH" && target.branchId === actor.branchId) {
      return target;
    }
    throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Account belongs to another branch or scope");
  }

  throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Unauthorized account access");
}

async function resolveVerifiedRolesForTarget(
  roleIds: string[],
  target: { scopeType: AccountScopeDto; organizationId: string | null; branchId: string | null },
) {
  const prisma = getPrismaClient();
  const uniqueIds = [...new Set(roleIds)];
  const roles = await prisma.role.findMany({
    where: { id: { in: uniqueIds } },
    select: { id: true, scopeType: true, organizationId: true, branchId: true },
  });

  if (roles.length !== uniqueIds.length) {
    throw new ApiHttpError(400, ERROR_CODES.VALIDATION_ERROR, "One or more roleIds do not exist");
  }

  for (const role of roles) {
    if (
      role.scopeType !== target.scopeType ||
      role.organizationId !== target.organizationId ||
      role.branchId !== target.branchId
    ) {
      throw new ApiHttpError(
        422,
        ERROR_CODES.CONSTRAINT_VIOLATION,
        "Assigned role scope and tenant must exactly match the user account",
      );
    }
  }

  return uniqueIds;
}

export async function listScopedAccounts(
  actor: AuthAccountDto,
  filters: { organizationId?: string; branchId?: string },
) {
  const prisma = getPrismaClient();

  if (actor.scopeType === "PLATFORM") {
    return prisma.userAccount.findMany({
      where: {
        ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      },
      select: SAFE_ACCOUNT_SELECT,
      orderBy: { createdAt: "desc" },
    });
  }

  if (actor.scopeType === "ORGANIZATION" && actor.organizationId) {
    if (filters.branchId) {
      const branch = await prisma.branch.findUnique({
        where: { id: filters.branchId },
        select: { id: true, organizationId: true },
      });
      if (!branch || branch.organizationId !== actor.organizationId) {
        throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Branch is outside your organization");
      }
      return prisma.userAccount.findMany({
        where: { branchId: branch.id, scopeType: "BRANCH" },
        select: SAFE_ACCOUNT_SELECT,
        orderBy: { createdAt: "desc" },
      });
    }

    return prisma.userAccount.findMany({
      where: {
        OR: [
          { scopeType: "ORGANIZATION", organizationId: actor.organizationId },
          { scopeType: "BRANCH", branch: { organizationId: actor.organizationId } },
        ],
      },
      select: SAFE_ACCOUNT_SELECT,
      orderBy: { createdAt: "desc" },
    });
  }

  if (actor.scopeType === "BRANCH" && actor.branchId) {
    return prisma.userAccount.findMany({
      where: { scopeType: "BRANCH", branchId: actor.branchId },
      select: SAFE_ACCOUNT_SELECT,
      orderBy: { createdAt: "desc" },
    });
  }

  throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Unsupported account scope");
}

export async function createScopedAccount(actor: AuthAccountDto, input: CreateAccountDto) {
  const prisma = getPrismaClient();

  let targetOrgId: string | null = null;
  let targetBranchId: string | null = null;

  if (input.scopeType === "PLATFORM") {
    if (actor.scopeType !== "PLATFORM") {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Only platform administrators can create platform accounts",
      );
    }
    if (input.organizationId || input.branchId) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "Platform accounts cannot carry organizationId or branchId",
      );
    }
  } else if (input.scopeType === "ORGANIZATION") {
    if (actor.scopeType === "BRANCH") {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Branch accounts cannot create organization accounts",
      );
    }
    const orgId = input.organizationId ?? actor.organizationId;
    if (!orgId) {
      throw new ApiHttpError(400, ERROR_CODES.VALIDATION_ERROR, "organizationId is required");
    }
    assertOrganizationAccess(actor, orgId);
    targetOrgId = orgId;
  } else if (input.scopeType === "BRANCH") {
    const branchId = input.branchId ?? actor.branchId;
    if (!branchId) {
      throw new ApiHttpError(400, ERROR_CODES.VALIDATION_ERROR, "branchId is required");
    }
    const branch = await prisma.branch.findUnique({
      where: { id: branchId },
      select: { id: true, organizationId: true },
    });
    if (!branch) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Branch not found");
    }
    assertBranchAccess(actor, branch.id, branch.organizationId);
    targetBranchId = branch.id;
  }

  const verifiedRoleIds = await resolveVerifiedRolesForTarget(input.roleIds, {
    scopeType: input.scopeType,
    organizationId: targetOrgId,
    branchId: targetBranchId,
  });

  const passwordHash = await hashPassword(input.temporaryPassword);

  const createdAccount = await prisma.$transaction(async (tx) => {
    const username = await allocateUniqueUsername(tx, input.fullName, input.username);
    const created = await tx.userAccount.create({
      data: {
        username,
        fullName: input.fullName,
        email: input.email ?? null,
        phoneNumber: input.phoneNumber ?? null,
        passwordHash,
        scopeType: input.scopeType,
        organizationId: targetOrgId,
        branchId: targetBranchId,
        status: "PENDING_ACTIVATION",
        mustChangePassword: true,
      },
      select: { id: true },
    });

    await tx.accountRole.createMany({
      data: verifiedRoleIds.map((roleId) => ({
        accountId: created.id,
        roleId,
        assignedByAccountId: actor.id,
      })),
    });

    return tx.userAccount.findUniqueOrThrow({
      where: { id: created.id },
      select: SAFE_ACCOUNT_SELECT,
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: targetOrgId,
    branchId: targetBranchId,
    actionType: "ACCOUNT_CREATED",
    severity: "INFO",
    targetType: "USER_ACCOUNT",
    targetId: createdAccount.id,
    summary: `Provisioned ${input.scopeType.toLowerCase()} account @${createdAccount.username} (${createdAccount.fullName})`,
  });

  return createdAccount;
}

export async function updateScopedAccountStatus(
  actor: AuthAccountDto,
  accountId: string,
  status: "PENDING_ACTIVATION" | "ACTIVE" | "SUSPENDED" | "LOCKED",
) {
  const target = await assertActorOwnsTargetAccount(actor, accountId);

  if (target.id === actor.id && (status === "SUSPENDED" || status === "LOCKED")) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      "You cannot suspend or lock your own currently active account",
    );
  }

  const prisma = getPrismaClient();
  const shouldRevoke = status === "SUSPENDED" || status === "LOCKED";

  const updated = await prisma.$transaction(async (tx) => {
    if (shouldRevoke) {
      await tx.authSession.updateMany({
        where: { accountId: target.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    return tx.userAccount.update({
      where: { id: target.id },
      data: { status },
      select: SAFE_ACCOUNT_SELECT,
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: target.organizationId ?? target.branch?.organizationId ?? null,
    branchId: target.branchId ?? null,
    actionType: "ACCOUNT_STATUS_CHANGED",
    severity: status === "ACTIVE" ? "INFO" : "WARNING",
    targetType: "USER_ACCOUNT",
    targetId: target.id,
    summary: `Changed account @${target.username} status from ${target.status} to ${status}`,
  });

  return updated;
}

export async function resetScopedAccountPassword(
  actor: AuthAccountDto,
  accountId: string,
  temporaryPassword: string,
) {
  const target = await assertActorOwnsTargetAccount(actor, accountId);
  const prisma = getPrismaClient();
  const newHash = await hashPassword(temporaryPassword);

  const updated = await prisma.$transaction(async (tx) => {
    await tx.authSession.updateMany({
      where: { accountId: target.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    return tx.userAccount.update({
      where: { id: target.id },
      data: {
        passwordHash: newHash,
        mustChangePassword: true,
      },
      select: SAFE_ACCOUNT_SELECT,
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: target.organizationId ?? target.branch?.organizationId ?? null,
    branchId: target.branchId ?? null,
    actionType: "ACCOUNT_PASSWORD_RESET",
    severity: "WARNING",
    targetType: "USER_ACCOUNT",
    targetId: target.id,
    summary: `Issued temporary recovery password for @${target.username}`,
  });

  return updated;
}

export async function replaceAccountRoles(
  actor: AuthAccountDto,
  accountId: string,
  roleIds: string[],
) {
  const target = await assertActorOwnsTargetAccount(actor, accountId);
  const verifiedRoleIds = await resolveVerifiedRolesForTarget(roleIds, {
    scopeType: target.scopeType,
    organizationId: target.organizationId,
    branchId: target.branchId,
  });

  const prisma = getPrismaClient();
  const createdAccount = await prisma.$transaction(async (tx) => {
    await tx.accountRole.deleteMany({ where: { accountId: target.id } });
    await tx.accountRole.createMany({
      data: verifiedRoleIds.map((roleId) => ({
        accountId: target.id,
        roleId,
        assignedByAccountId: actor.id,
      })),
    });

    return tx.userAccount.findUniqueOrThrow({
      where: { id: target.id },
      select: SAFE_ACCOUNT_SELECT,
    });
  });
}
