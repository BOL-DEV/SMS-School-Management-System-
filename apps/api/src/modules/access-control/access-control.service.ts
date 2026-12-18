import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AuthAccountDto,
  type CreateRoleDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import {
  assertBranchAccess,
  assertOrganizationAccess,
} from "../../security/tenant-guard.js";
import { assignPermissionsToRole } from "./role-defaults.js";

export async function listAllPermissions() {
  const prisma = getPrismaClient();
  return prisma.permission.findMany({
    orderBy: [{ module: "asc" }, { key: "asc" }],
  });
}

export async function listScopedRoles(
  actor: AuthAccountDto,
  filters: { organizationId?: string; branchId?: string },
) {
  const prisma = getPrismaClient();

  if (actor.scopeType === "PLATFORM") {
    return prisma.role.findMany({
      where: {
        ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      },
      include: {
        rolePermissions: { include: { permission: { select: { key: true } } } },
      },
      orderBy: [{ scopeType: "asc" }, { name: "asc" }],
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
    }

    return prisma.role.findMany({
      where: filters.branchId
        ? { branchId: filters.branchId }
        : {
            OR: [
              { organizationId: actor.organizationId },
              { branch: { organizationId: actor.organizationId } },
            ],
          },
      include: {
        rolePermissions: { include: { permission: { select: { key: true } } } },
      },
      orderBy: [{ scopeType: "asc" }, { name: "asc" }],
    });
  }

  if (actor.scopeType === "BRANCH" && actor.branchId) {
    return prisma.role.findMany({
      where: { branchId: actor.branchId, scopeType: "BRANCH" },
      include: {
        rolePermissions: { include: { permission: { select: { key: true } } } },
      },
      orderBy: { name: "asc" },
    });
  }

  throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Unsupported account scope");
}

export async function createScopedRole(actor: AuthAccountDto, input: CreateRoleDto) {
  if (
    actor.scopeType !== "PLATFORM" &&
    input.name.trim().toLowerCase() === "organization owner"
  ) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only Platform Super Administrators can create an Organization Owner role",
    );
  }
  const prisma = getPrismaClient();

  let targetOrgId: string | null = null;
  let targetBranchId: string | null = null;

  if (input.scopeType === "PLATFORM") {
    if (actor.scopeType !== "PLATFORM") {
      throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Only platform admins can create platform roles");
    }
  } else if (input.scopeType === "ORGANIZATION") {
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

  return prisma.$transaction(async (tx) => {
    const role = await tx.role.create({
      data: {
        name: input.name,
        scopeType: input.scopeType,
        organizationId: targetOrgId,
        branchId: targetBranchId,
        isSystemRole: false,
      },
    });
    await assignPermissionsToRole(tx, role.id, input.permissionKeys);
    return tx.role.findUniqueOrThrow({
      where: { id: role.id },
      include: {
        rolePermissions: { include: { permission: { select: { key: true } } } },
      },
    });
  });
}

export async function updateScopedRolePermissions(
  actor: AuthAccountDto,
  roleId: string,
  permissionKeys: string[],
) {
  const prisma = getPrismaClient();
  const role = await prisma.role.findUnique({
    where: { id: roleId },
    include: { branch: { select: { organizationId: true } } },
  });
  if (!role) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Role not found");
  }

  if (role.scopeType === "PLATFORM") {
    if (actor.scopeType !== "PLATFORM") {
      throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Cannot modify platform role");
    }
  } else if (role.scopeType === "ORGANIZATION" && role.organizationId) {
    assertOrganizationAccess(actor, role.organizationId);
  } else if (role.scopeType === "BRANCH" && role.branchId && role.branch) {
    assertBranchAccess(actor, role.branchId, role.branch.organizationId);
  } else {
    throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Invalid role scope ownership");
  }

  return prisma.$transaction(async (tx) => {
    await assignPermissionsToRole(tx, role.id, permissionKeys);
    return tx.role.findUniqueOrThrow({
      where: { id: role.id },
      include: {
        rolePermissions: { include: { permission: { select: { key: true } } } },
      },
    });
  });
}
