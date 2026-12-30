import type { Prisma } from "@bolxolve/database";
import { PERMISSIONS, ERROR_CODES } from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";

export const ORGANIZATION_OWNER_DEFAULT_PERMISSIONS = [
  PERMISSIONS.ORGANIZATION_VIEW,
  PERMISSIONS.ORGANIZATION_UPDATE,
  PERMISSIONS.BRANCHES_VIEW,
  PERMISSIONS.BRANCHES_CREATE,
  PERMISSIONS.BRANCHES_UPDATE,
  PERMISSIONS.BRANCHES_ARCHIVE,
  PERMISSIONS.BRANCH_SETTINGS_MANAGE,
  PERMISSIONS.ACCOUNTS_VIEW,
  PERMISSIONS.ACCOUNTS_CREATE,
  PERMISSIONS.ACCOUNTS_UPDATE,
  PERMISSIONS.ACCOUNTS_SUSPEND,
  PERMISSIONS.ROLES_MANAGE,
  PERMISSIONS.STUDENTS_VIEW,
  PERMISSIONS.STUDENTS_CREATE,
  PERMISSIONS.STUDENTS_UPDATE,
  PERMISSIONS.STUDENTS_ENROLL,
  PERMISSIONS.TEACHERS_VIEW,
  PERMISSIONS.TEACHERS_CREATE,
  PERMISSIONS.TEACHERS_ASSIGN,
  PERMISSIONS.ACADEMICS_MANAGE,
  PERMISSIONS.SUBJECTS_MANAGE,
  PERMISSIONS.PORTAL_MANAGE,
  PERMISSIONS.RESULTS_VIEW,
  PERMISSIONS.REPORTS_VIEW,
  PERMISSIONS.SUBSCRIPTION_VIEW,
  PERMISSIONS.SUBSCRIPTION_MANAGE,
  PERMISSIONS.BILLING_PROFILE_VIEW,
  PERMISSIONS.BILLING_PROFILE_UPDATE,
  PERMISSIONS.INVOICES_VIEW,
  PERMISSIONS.DOMAINS_VIEW,
  PERMISSIONS.NOTIFICATIONS_VIEW,
  PERMISSIONS.NOTIFICATIONS_MANAGE,
];

export const BRANCH_HEAD_DEFAULT_PERMISSIONS = [
  PERMISSIONS.BRANCHES_VIEW,
  PERMISSIONS.BRANCHES_UPDATE,
  PERMISSIONS.ACCOUNTS_VIEW,
  PERMISSIONS.ACCOUNTS_CREATE,
  PERMISSIONS.ACCOUNTS_UPDATE,
  PERMISSIONS.ACCOUNTS_SUSPEND,
  PERMISSIONS.ROLES_MANAGE,
  PERMISSIONS.STUDENTS_VIEW,
  PERMISSIONS.STUDENTS_CREATE,
  PERMISSIONS.STUDENTS_UPDATE,
  PERMISSIONS.STUDENTS_ENROLL,
  PERMISSIONS.TEACHERS_VIEW,
  PERMISSIONS.TEACHERS_CREATE,
  PERMISSIONS.TEACHERS_ASSIGN,
  PERMISSIONS.ACADEMICS_MANAGE,
  PERMISSIONS.SUBJECTS_MANAGE,
  PERMISSIONS.BRANCH_SETTINGS_MANAGE,
  PERMISSIONS.GRADING_SCALE_MANAGE,
  PERMISSIONS.ASSESSMENT_CONFIGURE,
  PERMISSIONS.RESULTS_VIEW,
  PERMISSIONS.RESULTS_APPROVE,
  PERMISSIONS.RESULTS_PUBLISH,
  PERMISSIONS.RESULTS_CORRECT,
  PERMISSIONS.RESULTS_RESOLVE_EXCEPTION,
  PERMISSIONS.RESULTS_ANNUAL_FINALIZE,
  PERMISSIONS.REPORTS_VIEW,
  PERMISSIONS.REPORTS_MANAGE_TEMPLATES,
  PERMISSIONS.REPORTS_ACTIVATE_TEMPLATES,
  PERMISSIONS.REPORTS_COMMENTS_MANAGE,
  PERMISSIONS.REPORTS_GENERATE,
  PERMISSIONS.REPORTS_PUBLISH,
  PERMISSIONS.REPORTS_REVOKE,
  PERMISSIONS.REPORTS_SIGNATURE_MANAGE,
  PERMISSIONS.PORTAL_MANAGE,
  PERMISSIONS.DOMAINS_VIEW,
  PERMISSIONS.NOTIFICATIONS_VIEW,
  PERMISSIONS.NOTIFICATIONS_MANAGE,
];

export const CLASS_TEACHER_DEFAULT_PERMISSIONS = [
  PERMISSIONS.STUDENTS_VIEW,
  PERMISSIONS.STUDENTS_ENROLL,
  PERMISSIONS.STUDENTS_PROMOTE,
  PERMISSIONS.TEACHERS_VIEW,
  PERMISSIONS.TEACHING_REQUESTS_REVIEW,
  PERMISSIONS.RESULTS_VIEW,
  PERMISSIONS.RESULTS_ENTER,
  PERMISSIONS.RESULTS_SUBMIT,
  PERMISSIONS.RESULTS_SYNC_ROSTER,
  PERMISSIONS.RESULTS_REVIEW,
  PERMISSIONS.REPORTS_VIEW,
  PERMISSIONS.REPORTS_COMMENTS_MANAGE,
  PERMISSIONS.NOTIFICATIONS_VIEW,
  PERMISSIONS.NOTIFICATIONS_MANAGE,
];

export const SUBJECT_TEACHER_DEFAULT_PERMISSIONS = [
  PERMISSIONS.STUDENTS_VIEW,
  PERMISSIONS.TEACHERS_VIEW,
  PERMISSIONS.TEACHING_REQUESTS_SUBMIT,
  PERMISSIONS.RESULTS_VIEW,
  PERMISSIONS.RESULTS_ENTER,
  PERMISSIONS.RESULTS_SUBMIT,
  PERMISSIONS.REPORTS_VIEW,
  PERMISSIONS.NOTIFICATIONS_VIEW,
  PERMISSIONS.NOTIFICATIONS_MANAGE,
];

export const STUDENT_PORTAL_DEFAULT_PERMISSIONS = [
  PERMISSIONS.PORTAL_SELF_ACCESS,
  PERMISSIONS.NOTIFICATIONS_VIEW,
  PERMISSIONS.NOTIFICATIONS_MANAGE,
];

export async function assignPermissionsToRole(
  tx: Prisma.TransactionClient,
  roleId: string,
  permissionKeys: readonly string[],
): Promise<void> {
  const uniqueKeys = [...new Set(permissionKeys)];
  const permissions = await tx.permission.findMany({
    where: { key: { in: uniqueKeys } },
    select: { id: true, key: true },
  });

  if (permissions.length !== uniqueKeys.length) {
    const foundKeys = new Set(permissions.map((p) => p.key));
    const missing = uniqueKeys.filter((k) => !foundKeys.has(k));
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      `Unknown or unseeded permission key(s): ${missing.join(", ")}`,
    );
  }

  await tx.rolePermission.deleteMany({ where: { roleId } });
  await tx.rolePermission.createMany({
    data: permissions.map((perm) => ({
      roleId,
      permissionId: perm.id,
    })),
  });
}

async function findRoleByNameCi(
  tx: Prisma.TransactionClient,
  scopeType: "PLATFORM" | "ORGANIZATION" | "BRANCH",
  organizationId: string | null,
  branchId: string | null,
  name: string,
) {
  return tx.role.findFirst({
    where: {
      scopeType,
      ...(scopeType === "ORGANIZATION" ? { organizationId } : {}),
      ...(scopeType === "BRANCH" ? { branchId } : {}),
      name: { equals: name, mode: "insensitive" },
    },
    include: {
      rolePermissions: { select: { permissionId: true } },
    },
  });
}

async function allocateUniqueScopedRoleName(
  tx: Prisma.TransactionClient,
  scopeType: "PLATFORM" | "ORGANIZATION" | "BRANCH",
  organizationId: string | null,
  branchId: string | null,
  desiredName: string,
  username: string,
  excludeRoleId?: string,
): Promise<string> {
  const cleanDesired = desiredName.trim().slice(0, 100) || "Administrator";
  const directConflict = await findRoleByNameCi(
    tx,
    scopeType,
    organizationId,
    branchId,
    cleanDesired,
  );
  if (!directConflict || directConflict.id === excludeRoleId) {
    return cleanDesired;
  }

  for (let i = 1; i <= 50; i++) {
    const suffix = i === 1 ? ` (${username})` : ` (${username} ${i})`;
    const maxBase = Math.max(2, 100 - suffix.length);
    const candidate = `${cleanDesired.slice(0, maxBase).trimEnd()}${suffix}`;
    const clash = await findRoleByNameCi(tx, scopeType, organizationId, branchId, candidate);
    if (!clash || clash.id === excludeRoleId) {
      return candidate;
    }
  }

  throw new ApiHttpError(
    409,
    ERROR_CODES.CONFLICT,
    "Unable to allocate a unique role label for this user",
  );
}

export async function applyInlineAccountRole(
  tx: Prisma.TransactionClient,
  params: {
    actorAccountId: string;
    targetAccountId: string;
    username: string;
    scopeType: "PLATFORM" | "ORGANIZATION" | "BRANCH";
    organizationId: string | null;
    branchId: string | null;
    desiredRoleName: string;
    permissionIds: string[] | null;
    currentPrimaryRole: {
      id: string;
      name: string;
      isSystemRole: boolean;
      _count: { accountRoles: number };
    } | null;
  },
): Promise<{ roleId: string; roleName: string }> {
  const {
    actorAccountId,
    targetAccountId,
    username,
    scopeType,
    organizationId,
    branchId,
    desiredRoleName,
    permissionIds,
    currentPrimaryRole,
  } = params;

  const canEditInPlace = Boolean(
    currentPrimaryRole &&
      !currentPrimaryRole.isSystemRole &&
      currentPrimaryRole._count.accountRoles <= 1,
  );

  if (canEditInPlace && currentPrimaryRole) {
    const safeName = await allocateUniqueScopedRoleName(
      tx,
      scopeType,
      organizationId,
      branchId,
      desiredRoleName,
      username,
      currentPrimaryRole.id,
    );
    if (safeName !== currentPrimaryRole.name) {
      await tx.role.update({
        where: { id: currentPrimaryRole.id },
        data: { name: safeName },
      });
    }
    if (permissionIds !== null) {
      await tx.rolePermission.deleteMany({ where: { roleId: currentPrimaryRole.id } });
      if (permissionIds.length > 0) {
        await tx.rolePermission.createMany({
          data: permissionIds.map((permissionId) => ({
            roleId: currentPrimaryRole.id,
            permissionId,
          })),
        });
      }
    }
    return { roleId: currentPrimaryRole.id, roleName: safeName };
  }

  const effectivePermIds =
    permissionIds ??
    (currentPrimaryRole
      ? (
          await tx.rolePermission.findMany({
            where: { roleId: currentPrimaryRole.id },
            select: { permissionId: true },
          })
        ).map((rp) => rp.permissionId)
      : []);

  const existingByName = await findRoleByNameCi(
    tx,
    scopeType,
    organizationId,
    branchId,
    desiredRoleName.trim().slice(0, 100),
  );

  if (existingByName && !existingByName.isSystemRole) {
    const existingSet = new Set(existingByName.rolePermissions.map((rp) => rp.permissionId));
    const exactMatch =
      existingSet.size === effectivePermIds.length &&
      effectivePermIds.every((id) => existingSet.has(id));
    if (exactMatch) {
      await tx.accountRole.deleteMany({ where: { accountId: targetAccountId } });
      await tx.accountRole.create({
        data: {
          accountId: targetAccountId,
          roleId: existingByName.id,
          assignedByAccountId: actorAccountId,
        },
      });
      return { roleId: existingByName.id, roleName: existingByName.name };
    }
  }

  const safeName = await allocateUniqueScopedRoleName(
    tx,
    scopeType,
    organizationId,
    branchId,
    desiredRoleName,
    username,
  );

  const createdRole = await tx.role.create({
    data: {
      name: safeName,
      scopeType,
      organizationId: scopeType === "ORGANIZATION" ? organizationId : null,
      branchId: scopeType === "BRANCH" ? branchId : null,
      isSystemRole: false,
    },
    select: { id: true, name: true },
  });

  if (effectivePermIds.length > 0) {
    await tx.rolePermission.createMany({
      data: effectivePermIds.map((permissionId) => ({
        roleId: createdRole.id,
        permissionId,
      })),
    });
  }

  await tx.accountRole.deleteMany({ where: { accountId: targetAccountId } });
  await tx.accountRole.create({
    data: {
      accountId: targetAccountId,
      roleId: createdRole.id,
      assignedByAccountId: actorAccountId,
    },
  });

  return { roleId: createdRole.id, roleName: createdRole.name };
}
