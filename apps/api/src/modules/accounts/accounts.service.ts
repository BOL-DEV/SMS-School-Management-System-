import { getPrismaClient } from "@bolxolve/database";
import {
  BRANCH_ADMIN_PERMISSION_DEFINITIONS,
  ERROR_CODES,
  ORGANIZATION_ADMIN_PERMISSION_DEFINITIONS,
  PERMISSIONS,
  PLATFORM_PERMISSION_DEFINITIONS,
  type AccountScopeDto,
  type AuthAccountDto,
  type CreateAccountDto,
  type UpdateAccountDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { applyInlineAccountRole } from "../access-control/role-defaults.js";
import { hashPassword } from "../../security/password.js";
import {
  assertBranchAccess,
  assertOrganizationAccess,
} from "../../security/tenant-guard.js";
import {
  allocateUniqueUsername,
  assertUniqueAccountEmail,
} from "../../security/username.js";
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
  branch: { select: { id: true, name: true, code: true, slug: true } },
  status: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  accountRoles: {
    include: {
      role: {
        select: {
          id: true,
          name: true,
          scopeType: true,
          isSystemRole: true,
          rolePermissions: {
            include: { permission: { select: { key: true } } },
          },
        },
      },
    },
  },
  teacherProfile: { select: { id: true } },
  studentPortalAccount: { select: { id: true } },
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

async function resolveValidInlinePermissionsForTarget(
  actor: AuthAccountDto,
  targetScope: AccountScopeDto,
  permissionKeys: string[],
) {
  const allowedDefs =
    targetScope === "PLATFORM"
      ? PLATFORM_PERMISSION_DEFINITIONS
      : targetScope === "ORGANIZATION"
        ? ORGANIZATION_ADMIN_PERMISSION_DEFINITIONS
        : BRANCH_ADMIN_PERMISSION_DEFINITIONS;

  const allowedSet = new Set<string>(allowedDefs.map((d) => d.key));
  const actorPermSet = new Set<string>(actor.permissions);
  const uniqueKeys = [...new Set(permissionKeys)];

  for (const key of uniqueKeys) {
    if (!allowedSet.has(key)) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        `Permission "${key}" is not valid for ${targetScope.toLowerCase()} administrator accounts`,
      );
    }
    if (actor.scopeType === targetScope && !actorPermSet.has(key)) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        `Cannot grant permission "${key}" that your own account does not hold`,
      );
    }
  }

  const prisma = getPrismaClient();
  const perms = await prisma.permission.findMany({
    where: { key: { in: uniqueKeys } },
    select: { id: true, key: true },
  });
  if (perms.length === 0) {
    throw new ApiHttpError(400, ERROR_CODES.VALIDATION_ERROR, "Select at least one valid permission");
  }
  return perms;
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

  let verifiedRoleIds: string[] | null = null;
  let inlinePerms: Array<{ id: string; key: string }> | null = null;

  if (input.permissionKeys && input.permissionKeys.length > 0) {
    inlinePerms = await resolveValidInlinePermissionsForTarget(
      actor,
      input.scopeType,
      input.permissionKeys,
    );
  } else if (input.roleIds && input.roleIds.length > 0) {
    verifiedRoleIds = await resolveVerifiedRolesForTarget(input.roleIds, {
      scopeType: input.scopeType,
      organizationId: targetOrgId,
      branchId: targetBranchId,
    });
  } else {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Either roleIds or inline permissionKeys is required",
    );
  }

  const resolvedRoleName =
    input.roleName?.trim() ||
    (input.scopeType === "ORGANIZATION"
      ? "Organization Administrator"
      : input.scopeType === "BRANCH"
        ? "Branch Administrator"
        : "Platform Administrator");

  if (
    actor.scopeType !== "PLATFORM" &&
    resolvedRoleName.trim().toLowerCase() === "organization owner"
  ) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only Platform Super Administrators can provision an Organization Owner",
    );
  }

  const passwordHash = await hashPassword(input.password);

  const createdAccount = await prisma.$transaction(async (tx) => {
    const username = await allocateUniqueUsername(tx, input.fullName, input.username);
    const email = await assertUniqueAccountEmail(tx, input.email);
    const created = await tx.userAccount.create({
      data: {
        username,
        fullName: input.fullName,
        email,
        passwordHash,
        scopeType: input.scopeType,
        organizationId: targetOrgId,
        branchId: targetBranchId,
        status: "ACTIVE",
      },
      select: { id: true },
    });

    if (inlinePerms) {
      await applyInlineAccountRole(tx, {
        actorAccountId: actor.id,
        targetAccountId: created.id,
        username,
        scopeType: input.scopeType,
        organizationId: targetOrgId,
        branchId: targetBranchId,
        desiredRoleName: resolvedRoleName,
        permissionIds: inlinePerms.map((p) => p.id),
        currentPrimaryRole: null,
      });
    } else if (verifiedRoleIds) {
      await tx.accountRole.createMany({
        data: verifiedRoleIds.map((roleId) => ({
          accountId: created.id,
          roleId,
          assignedByAccountId: actor.id,
        })),
      });
    }

    return tx.userAccount.findUniqueOrThrow({
      where: { id: created.id },
      select: SAFE_ACCOUNT_SELECT,
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: targetOrgId ?? createdAccount.organizationId ?? null,
    branchId: targetBranchId,
    actionType: "ACCOUNT_CREATED",
    severity: "INFO",
    targetType: "USER_ACCOUNT",
    targetId: createdAccount.id,
    summary: `Provisioned ${input.scopeType.toLowerCase()} account ${createdAccount.username} (${createdAccount.fullName}) as ${resolvedRoleName}`,
  });

  return createdAccount;
}

export async function updateScopedAccount(
  actor: AuthAccountDto,
  accountId: string,
  input: UpdateAccountDto,
) {
  const target = await assertActorOwnsTargetAccount(actor, accountId);
  const prisma = getPrismaClient();

  const targetFull = await prisma.userAccount.findUniqueOrThrow({
    where: { id: target.id },
    include: {
      branch: { select: { id: true, organizationId: true } },
      teacherProfile: { select: { id: true } },
      studentPortalAccount: { select: { id: true } },
      accountRoles: {
        include: {
          role: {
            include: {
              _count: { select: { accountRoles: true } },
            },
          },
        },
      },
    },
  });

  const isTeacherOrStudent = Boolean(targetFull.teacherProfile || targetFull.studentPortalAccount);
  if (isTeacherOrStudent && (input.permissionKeys !== undefined || input.roleName !== undefined)) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Teachers and student portal accounts use fixed assignment-based permissions",
    );
  }

  let inlinePerms: Array<{ id: string; key: string }> | null = null;
  if (input.permissionKeys !== undefined) {
    inlinePerms = await resolveValidInlinePermissionsForTarget(
      actor,
      targetFull.scopeType,
      input.permissionKeys,
    );
    if (
      targetFull.id === actor.id &&
      !inlinePerms.some((p) => p.key === PERMISSIONS.ACCOUNTS_UPDATE || p.key === PERMISSIONS.ROLES_MANAGE)
    ) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "You cannot remove account management permissions from your own active account",
      );
    }
  }

  const currentPrimaryRole = targetFull.accountRoles[0]?.role ?? null;
  const resolvedRoleName =
    input.roleName?.trim() ||
    currentPrimaryRole?.name ||
    (targetFull.scopeType === "ORGANIZATION" ? "Organization Administrator" : "Branch Administrator");

  if (
    actor.scopeType !== "PLATFORM" &&
    input.roleName !== undefined &&
    input.roleName.trim().toLowerCase() === "organization owner"
  ) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only Platform Super Administrators can assign the Organization Owner role",
    );
  }

  const updated = await prisma.$transaction(async (tx) => {
    const nextEmail =
      input.email !== undefined
        ? await assertUniqueAccountEmail(tx, input.email, targetFull.id)
        : undefined;
    await tx.userAccount.update({
      where: { id: targetFull.id },
      data: {
        ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
        ...(nextEmail !== undefined ? { email: nextEmail } : {}),
      },
    });

    if (input.permissionKeys !== undefined || input.roleName !== undefined) {
      await applyInlineAccountRole(tx, {
        actorAccountId: actor.id,
        targetAccountId: targetFull.id,
        username: targetFull.username,
        scopeType: targetFull.scopeType,
        organizationId: targetFull.organizationId,
        branchId: targetFull.branchId,
        desiredRoleName: resolvedRoleName,
        permissionIds: inlinePerms ? inlinePerms.map((p) => p.id) : null,
        currentPrimaryRole,
      });
    }

    return tx.userAccount.findUniqueOrThrow({
      where: { id: targetFull.id },
      select: SAFE_ACCOUNT_SELECT,
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: targetFull.organizationId ?? targetFull.branch?.organizationId ?? null,
    branchId: targetFull.branchId ?? null,
    actionType: "ACCOUNT_UPDATED",
    severity: "INFO",
    targetType: "USER_ACCOUNT",
    targetId: updated.id,
    summary: `Updated ${targetFull.scopeType.toLowerCase()} account ${updated.username} (${resolvedRoleName})`,
  });

  return updated;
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

    const account = await tx.userAccount.update({
      where: { id: target.id },
      data: { status },
      select: SAFE_ACCOUNT_SELECT,
    });

    if (account.studentPortalAccount?.id) {
      if (status === "SUSPENDED") {
        await tx.student.updateMany({
          where: {
            portalAccount: { id: account.studentPortalAccount.id },
            status: "ACTIVE",
          },
          data: { status: "SUSPENDED" },
        });
      } else if (status === "ACTIVE") {
        await tx.student.updateMany({
          where: {
            portalAccount: { id: account.studentPortalAccount.id },
            status: "SUSPENDED",
          },
          data: { status: "ACTIVE", suspensionReason: null },
        });
      }
    }

    return account;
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
    summary: `Changed account ${target.username} status from ${target.status} to ${status}`,
  });

  return updated;
}

export async function resetScopedAccountPassword(
  actor: AuthAccountDto,
  accountId: string,
  password: string,
) {
  const target = await assertActorOwnsTargetAccount(actor, accountId);
  const prisma = getPrismaClient();
  const newHash = await hashPassword(password);

  const updated = await prisma.$transaction(async (tx) => {
    await tx.authSession.updateMany({
      where: { accountId: target.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });

    return tx.userAccount.update({
      where: { id: target.id },
      data: {
        passwordHash: newHash,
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
    summary: `Issued temporary recovery password for ${target.username}`,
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

  return createdAccount;
}
