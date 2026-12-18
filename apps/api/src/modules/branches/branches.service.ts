import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AssignBranchHeadDto,
  type AuthAccountDto,
  type CreateBranchDto,
  type UpdateBranchDto,
  type UpdateBranchSettingsDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { hashPassword } from "../../security/password.js";
import {
  assertBranchAccess,
  resolveCreateOrganizationId,
} from "../../security/tenant-guard.js";
import { allocateUniqueUsername } from "../../security/username.js";
import {
  assignPermissionsToRole,
  BRANCH_HEAD_DEFAULT_PERMISSIONS,
  CLASS_TEACHER_DEFAULT_PERMISSIONS,
  STUDENT_PORTAL_DEFAULT_PERMISSIONS,
  SUBJECT_TEACHER_DEFAULT_PERMISSIONS,
} from "../access-control/role-defaults.js";
import { recordPlatformAudit } from "../platform/audit.service.js";

export async function listScopedBranches(
  actor: AuthAccountDto,
  filters: { organizationId?: string },
) {
  const prisma = getPrismaClient();

  if (actor.scopeType === "PLATFORM") {
    return prisma.branch.findMany({
      where: filters.organizationId ? { organizationId: filters.organizationId } : undefined,
      include: { branchSettings: true },
      orderBy: [{ organizationId: "asc" }, { createdAt: "asc" }],
    });
  }

  if (actor.scopeType === "ORGANIZATION" && actor.organizationId) {
    if (filters.organizationId && filters.organizationId !== actor.organizationId) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Cannot list branches outside your organization",
      );
    }
    return prisma.branch.findMany({
      where: { organizationId: actor.organizationId },
      include: { branchSettings: true },
      orderBy: { createdAt: "asc" },
    });
  }

  if (actor.scopeType === "BRANCH" && actor.branchId) {
    return prisma.branch.findMany({
      where: { id: actor.branchId },
      include: { branchSettings: true },
    });
  }

  throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Unsupported account scope");
}

export async function getScopedBranchById(actor: AuthAccountDto, branchId: string) {
  const prisma = getPrismaClient();
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    include: {
      branchSettings: true,
      studentPortalSettings: true,
      organization: { select: { id: true, name: true, slug: true, status: true } },
    },
  });

  if (!branch) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Branch not found");
  }

  assertBranchAccess(actor, branch.id, branch.organizationId);
  return branch;
}

export async function createBranchAtomic(actor: AuthAccountDto, input: CreateBranchDto) {
  const organizationId = resolveCreateOrganizationId(actor, input.organizationId);
  const prisma = getPrismaClient();

  const result = await prisma.$transaction(async (tx) => {
    const org = await tx.schoolOrganization.findUnique({
      where: { id: organizationId },
      select: { id: true, status: true },
    });
    if (!org) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Parent organization not found");
    }
    if (org.status === "ARCHIVED" || org.status === "SUSPENDED") {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        `Cannot create branch under ${org.status.toLowerCase()} organization`,
      );
    }

    const branch = await tx.branch.create({
      data: {
        organizationId,
        name: input.name,
        code: input.code,
        slug: input.slug,
        address: input.address ?? null,
        phoneNumber: input.phoneNumber ?? null,
        status: "ACTIVE",
      },
    });

    const settings = await tx.branchSettings.create({
      data: {
        branchId: branch.id,
        resultEntryMode: input.resultEntryMode,
        approvalMode: input.approvalMode,
        absentScorePolicy: "REQUIRE_RESOLUTION",
        excusedScorePolicy: "REQUIRE_RESOLUTION",
        cumulativeVisibilityMode: input.cumulativeVisibilityMode,
        annualResultMode: input.annualResultMode,
        allowSingleTermCumulative: false,
      },
    });

    const portalSettings = await tx.studentPortalSettings.create({
      data: {
        branchId: branch.id,
        portalEnabled: true,
        showPublishedResults: true,
        showPublishedReportCards: true,
        showHistoricalRecords: true,
        updatedByAccountId: actor.id,
      },
    });

    const systemRoles = [
      ["Branch Head", BRANCH_HEAD_DEFAULT_PERMISSIONS],
      ["Class Teacher", CLASS_TEACHER_DEFAULT_PERMISSIONS],
      ["Subject Teacher", SUBJECT_TEACHER_DEFAULT_PERMISSIONS],
      ["Student Portal", STUDENT_PORTAL_DEFAULT_PERMISSIONS],
    ] as const;

    const createdRoles: Array<{ id: string; name: string }> = [];
    for (const [roleName, permKeys] of systemRoles) {
      const role = await tx.role.create({
        data: {
          name: roleName,
          scopeType: "BRANCH",
          branchId: branch.id,
          isSystemRole: true,
        },
        select: { id: true, name: true },
      });
      await assignPermissionsToRole(tx, role.id, permKeys);
      createdRoles.push(role);
    }

    let createdHead: { id: string; username: string; fullName: string } | null = null;
    const branchHeadRole = createdRoles.find((r) => r.name === "Branch Head");
    if (input.initialHead && branchHeadRole) {
      const username = await allocateUniqueUsername(tx, input.initialHead.fullName);
      const passwordHash = await hashPassword(input.initialHead.password);
      createdHead = await tx.userAccount.create({
        data: {
          username,
          fullName: input.initialHead.fullName,
          email: input.initialHead.email ?? null,
          passwordHash,
          scopeType: "BRANCH",
          branchId: branch.id,
          status: "ACTIVE",
        },
        select: { id: true, username: true, fullName: true },
      });
      await tx.accountRole.create({
        data: {
          accountId: createdHead.id,
          roleId: branchHeadRole.id,
        },
      });
    }

    return {
      branch,
      branchSettings: settings,
      studentPortalSettings: portalSettings,
      systemRoles: createdRoles,
      initialHead: createdHead,
    };
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId,
    branchId: result.branch.id,
    actionType: "BRANCH_CREATED",
    severity: "INFO",
    targetType: "BRANCH",
    targetId: result.branch.id,
    summary: `Created campus branch "${result.branch.name}" (${result.branch.code})`,
  });

  return result;
}

export async function updateScopedBranch(
  actor: AuthAccountDto,
  branchId: string,
  input: UpdateBranchDto,
) {
  const existing = await getScopedBranchById(actor, branchId);
  const prisma = getPrismaClient();
  const shouldRevoke = input.status === "SUSPENDED" || input.status === "ARCHIVED";

  const updated = await prisma.$transaction(async (tx) => {
    if (shouldRevoke) {
      await tx.authSession.updateMany({
        where: {
          revokedAt: null,
          account: { branchId: existing.id },
        },
        data: { revokedAt: new Date() },
      });
    }

    return tx.branch.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.code !== undefined ? { code: input.code } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.phoneNumber !== undefined ? { phoneNumber: input.phoneNumber } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: existing.organizationId,
    branchId: existing.id,
    actionType:
      input.status && input.status !== existing.status
        ? "BRANCH_STATUS_CHANGED"
        : "BRANCH_UPDATED",
    severity:
      input.status === "SUSPENDED" || input.status === "ARCHIVED" ? "WARNING" : "INFO",
    targetType: "BRANCH",
    targetId: existing.id,
    summary:
      input.status && input.status !== existing.status
        ? `Changed branch "${existing.name}" status from ${existing.status} to ${input.status}`
        : `Updated branch "${updated.name}" profile details`,
  });

  return updated;
}

export async function getScopedBranchSettings(actor: AuthAccountDto, branchId: string) {
  const branch = await getScopedBranchById(actor, branchId);
  if (!branch.branchSettings) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Branch settings not initialized");
  }
  return branch.branchSettings;
}

export async function updateScopedBranchSettings(
  actor: AuthAccountDto,
  branchId: string,
  input: UpdateBranchSettingsDto,
) {
  const branch = await getScopedBranchById(actor, branchId);
  const prisma = getPrismaClient();

  return prisma.branchSettings.update({
    where: { branchId: branch.id },
    data: {
      ...(input.resultEntryMode !== undefined ? { resultEntryMode: input.resultEntryMode } : {}),
      ...(input.approvalMode !== undefined ? { approvalMode: input.approvalMode } : {}),
      ...(input.absentScorePolicy !== undefined
        ? { absentScorePolicy: input.absentScorePolicy }
        : {}),
      ...(input.excusedScorePolicy !== undefined
        ? { excusedScorePolicy: input.excusedScorePolicy }
        : {}),
      ...(input.cumulativeVisibilityMode !== undefined
        ? { cumulativeVisibilityMode: input.cumulativeVisibilityMode }
        : {}),
      ...(input.annualResultMode !== undefined ? { annualResultMode: input.annualResultMode } : {}),
      ...(input.allowSingleTermCumulative !== undefined
        ? { allowSingleTermCumulative: input.allowSingleTermCumulative }
        : {}),
    },
  });
}

export async function assignBranchHead(
  actor: AuthAccountDto,
  branchId: string,
  input: AssignBranchHeadDto,
) {
  const branch = await getScopedBranchById(actor, branchId);
  const prisma = getPrismaClient();

  const result = await prisma.$transaction(async (tx) => {
    let headRole = await tx.role.findFirst({
      where: { branchId: branch.id, scopeType: "BRANCH", name: "Branch Head" },
      select: { id: true },
    });
    if (!headRole) {
      headRole = await tx.role.create({
        data: {
          name: "Branch Head",
          scopeType: "BRANCH",
          branchId: branch.id,
          isSystemRole: true,
        },
        select: { id: true },
      });
      await assignPermissionsToRole(tx, headRole.id, BRANCH_HEAD_DEFAULT_PERMISSIONS);
    }

    await tx.accountRole.deleteMany({
      where: { roleId: headRole.id },
    });

    let assignedAccount: { id: string; username: string; fullName: string } | null = null;
    if (input.accountId) {
      const target = await tx.userAccount.findUnique({
        where: { id: input.accountId },
        select: {
          id: true,
          username: true,
          fullName: true,
          scopeType: true,
          branchId: true,
          teacherProfile: { select: { id: true } },
          studentPortalAccount: { select: { id: true } },
        },
      });
      if (
        !target ||
        target.scopeType !== "BRANCH" ||
        target.branchId !== branch.id ||
        target.teacherProfile ||
        target.studentPortalAccount
      ) {
        throw new ApiHttpError(
          422,
          ERROR_CODES.CONSTRAINT_VIOLATION,
          "Selected account must be a branch administrator account belonging to this branch (teachers and students cannot be assigned as Branch Head)",
        );
      }

      await tx.accountRole.create({
        data: { accountId: target.id, roleId: headRole.id },
      });
      assignedAccount = {
        id: target.id,
        username: target.username,
        fullName: target.fullName,
      };
    }

    return assignedAccount;
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: branch.organizationId,
    branchId: branch.id,
    actionType: "BRANCH_HEAD_UPDATED",
    severity: "INFO",
    targetType: "BRANCH",
    targetId: branch.id,
    summary: result
      ? `Assigned ${result.fullName} (@${result.username}) as Branch Head for ${branch.name}`
      : `Cleared Branch Head assignment for ${branch.name}`,
  });

  return { branchHead: result };
}
