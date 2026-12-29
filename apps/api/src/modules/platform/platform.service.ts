import dns from "node:dns/promises";
import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  PERMISSIONS,
  PLATFORM_PERMISSION_DEFINITIONS,
  type AuthAccountDto,
  type CreateOrganizationDomainDto,
  type CreatePlatformAdminDto,
  type UpdateOrganizationDomainDto,
  type UpdatePlatformAdminDto,
  type UpdatePlatformConfigDto,
  type VerifyOrganizationDomainDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { applyInlineAccountRole } from "../access-control/role-defaults.js";
import { generateOpaqueToken, hashPassword, sha256Hex } from "../../security/password.js";
import {
  allocateUniqueUsername,
  assertUniqueAccountEmail,
} from "../../security/username.js";
import { recordPlatformAudit } from "./audit.service.js";
import { listPlatformOrganizationsBilling } from "../saas/billing.service.js";
import { resolveOrganizationId } from "../organizations/organizations.service.js";

function assertPlatformScope(actor: AuthAccountDto) {
  if (actor.scopeType !== "PLATFORM") {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Platform administrator scope is required",
    );
  }
}

export async function getPlatformConfig() {
  const prisma = getPrismaClient();
  let config = await prisma.platformConfig.findFirst({
    include: {
      updatedBy: { select: { id: true, username: true, fullName: true } },
    },
  });
  if (!config) {
    config = await prisma.platformConfig.create({
      data: {
        platformName: "BOLXOLVE",
        platformBaseDomain: process.env.PLATFORM_BASE_DOMAIN?.trim().toLowerCase() ?? "",
        defaultCurrencyCode: "NGN",
        defaultOrganizationStatus: "ACTIVE",
        allowCustomDomains: true,
        maintenanceMode: false,
        requireBranchApprovalDefault: true,
        defaultResultEntryMode: "SUBJECT_TEACHER",
        notificationEmailEnabled: false,
      },
      include: {
        updatedBy: { select: { id: true, username: true, fullName: true } },
      },
    });
  }
  return config;
}

export async function updatePlatformConfig(
  actor: AuthAccountDto,
  input: UpdatePlatformConfigDto,
  ipAddress?: string,
) {
  assertPlatformScope(actor);
  const current = await getPlatformConfig();
  const prisma = getPrismaClient();

  const updated = await prisma.platformConfig.update({
    where: { id: current.id },
    data: {
      ...(input.platformName !== undefined ? { platformName: input.platformName } : {}),
      ...(input.supportEmail !== undefined ? { supportEmail: input.supportEmail } : {}),
      ...(input.platformBaseDomain !== undefined
        ? { platformBaseDomain: input.platformBaseDomain.toLowerCase() }
        : {}),
      ...(input.defaultOrganizationStatus !== undefined
        ? { defaultOrganizationStatus: input.defaultOrganizationStatus }
        : {}),
      ...(input.allowCustomDomains !== undefined
        ? { allowCustomDomains: input.allowCustomDomains }
        : {}),
      ...(input.maintenanceMode !== undefined ? { maintenanceMode: input.maintenanceMode } : {}),
      ...(input.requireBranchApprovalDefault !== undefined
        ? { requireBranchApprovalDefault: input.requireBranchApprovalDefault }
        : {}),
      ...(input.defaultResultEntryMode !== undefined
        ? { defaultResultEntryMode: input.defaultResultEntryMode }
        : {}),
      ...(input.notificationEmailEnabled !== undefined
        ? { notificationEmailEnabled: input.notificationEmailEnabled }
        : {}),
      updatedByAccountId: actor.id,
    },
    include: {
      updatedBy: { select: { id: true, username: true, fullName: true } },
    },
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    actionType: "PLATFORM_CONFIG_UPDATED",
    severity: input.maintenanceMode !== undefined ? "CRITICAL" : "INFO",
    targetType: "PLATFORM_CONFIG",
    targetId: updated.id,
    summary: `Updated platform configuration (${Object.keys(input).join(", ")})`,
    metadata: { updatedFields: Object.keys(input) },
    ipAddress,
  });

  return updated;
}

export async function getPlatformOverview(actor: AuthAccountDto) {
  assertPlatformScope(actor);
  const prisma = getPrismaClient();

  const [orgs, activeRate, billingResult, recentActivity, teacherCount, studentCount] =
    await Promise.all([
      prisma.schoolOrganization.findMany({
        orderBy: { createdAt: "desc" },
        include: {
          branches: {
            select: {
              id: true,
              status: true,
              _count: { select: { students: true, teacherProfiles: true } },
            },
          },
          userAccounts: {
            where: { scopeType: "ORGANIZATION" },
            take: 1,
            orderBy: { createdAt: "asc" },
            select: { fullName: true, username: true },
          },
        },
      }),
      prisma.platformPricingRate.findFirst({
        where: { status: "ACTIVE" },
        orderBy: { effectiveFrom: "desc" },
      }),
      listPlatformOrganizationsBilling(actor),
      prisma.platformAuditLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 10,
        include: {
          actorAccount: { select: { id: true, username: true, fullName: true } },
          organization: { select: { id: true, name: true, slug: true } },
          branch: { select: { id: true, name: true, slug: true } },
        },
      }),
      prisma.teacherProfile.count(),
      prisma.student.count(),
    ]);

  const billingSummaries = billingResult.organizations;
  const billingByOrgId = new Map(billingSummaries.map((b) => [b.organizationId, b]));

  const totalBranches = orgs.reduce((sum, o) => sum + o.branches.length, 0);
  const activeBranches = orgs.reduce(
    (sum, o) => sum + o.branches.filter((b) => b.status === "ACTIVE").length,
    0,
  );
  const totalChargesMinor = billingSummaries.reduce((sum, b) => sum + b.totalChargesMinor, 0);
  const totalCreditsMinor = billingSummaries.reduce((sum, b) => sum + b.totalCreditsMinor, 0);
  const totalPaymentsMinor = billingSummaries.reduce((sum, b) => sum + b.totalPaymentsMinor, 0);
  const outstandingBalanceMinor = billingSummaries.reduce(
    (sum, b) => sum + b.outstandingBalanceMinor,
    0,
  );

  const enrichedOrgs = orgs.map((o) => {
    const bill = billingByOrgId.get(o.id);
    const orgTeachers = o.branches.reduce((s, b) => s + b._count.teacherProfiles, 0);
    const orgStudents = o.branches.reduce((s, b) => s + b._count.students, 0);
    const owner = o.userAccounts[0] ?? null;
    return {
      id: o.id,
      name: o.name,
      slug: o.slug,
      status: o.status,
      createdAt: o.createdAt,
      ownerFullName: owner?.fullName ?? null,
      ownerUsername: owner?.username ?? null,
      branchCount: o.branches.length,
      teacherCount: orgTeachers,
      studentCount: orgStudents,
      outstandingBalanceMinor: bill?.outstandingBalanceMinor ?? 0,
      totalPaymentsMinor: bill?.totalPaymentsMinor ?? 0,
    };
  });

  const attentionOrganizations = enrichedOrgs
    .filter(
      (o) =>
        o.status === "SUSPENDED" ||
        o.status === "SETUP" ||
        o.outstandingBalanceMinor > 0 ||
        !o.ownerUsername,
    )
    .slice(0, 12)
    .map((o) => {
      const reasons: string[] = [];
      if (o.status === "SUSPENDED") reasons.push("Organization Suspended");
      if (o.status === "SETUP") reasons.push("Setup Incomplete");
      if (!o.ownerUsername) reasons.push("No Organization Owner");
      if (o.outstandingBalanceMinor > 0) reasons.push("Outstanding Balance");
      return { ...o, reasons };
    });

  return {
    metrics: {
      totalOrganizations: orgs.length,
      activeOrganizations: orgs.filter((o) => o.status === "ACTIVE").length,
      setupOrganizations: orgs.filter((o) => o.status === "SETUP").length,
      suspendedOrganizations: orgs.filter((o) => o.status === "SUSPENDED").length,
      archivedOrganizations: orgs.filter((o) => o.status === "ARCHIVED").length,
      totalBranches,
      activeBranches,
      totalTeachers: teacherCount,
      totalStudents: studentCount,
      activeStandardRateMinor: activeRate ? Number(activeRate.unitAmountMinor) : null,
      totalChargesMinor,
      totalCreditsMinor,
      totalPaymentsMinor,
      outstandingBalanceMinor,
    },
    attentionOrganizations,
    recentOrganizations: enrichedOrgs.slice(0, 8),
    recentActivity,
  };
}

export async function globalPlatformSearch(actor: AuthAccountDto, rawQuery: string) {
  assertPlatformScope(actor);
  const q = rawQuery.trim();
  if (q.length < 2) {
    return { results: [] };
  }

  const prisma = getPrismaClient();

  const [organizations, branches, accounts, students] = await Promise.all([
    prisma.schoolOrganization.findMany({
      where: {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { slug: { contains: q, mode: "insensitive" } },
        ],
      },
      take: 6,
      orderBy: { name: "asc" },
      select: { id: true, name: true, slug: true, status: true },
    }),
    prisma.branch.findMany({
      where: {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { code: { contains: q, mode: "insensitive" } },
          { slug: { contains: q, mode: "insensitive" } },
        ],
      },
      take: 6,
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        code: true,
        slug: true,
        status: true,
        organization: { select: { name: true, slug: true } },
      },
    }),
    prisma.userAccount.findMany({
      where: {
        scopeType: { in: ["ORGANIZATION", "BRANCH"] },
        studentPortalAccount: null,
        OR: [
          { fullName: { contains: q, mode: "insensitive" } },
          { username: { contains: q, mode: "insensitive" } },
          { email: { contains: q, mode: "insensitive" } },
        ],
      },
      take: 10,
      orderBy: { fullName: "asc" },
      select: {
        id: true,
        fullName: true,
        username: true,
        scopeType: true,
        status: true,
        organization: { select: { name: true, slug: true } },
        branch: {
          select: {
            name: true,
            slug: true,
            organization: { select: { name: true, slug: true } },
          },
        },
        teacherProfile: { select: { id: true, employeeNumber: true } },
        accountRoles: { include: { role: { select: { name: true } } } },
      },
    }),
    prisma.student.findMany({
      where: {
        OR: [
          { firstName: { contains: q, mode: "insensitive" } },
          { lastName: { contains: q, mode: "insensitive" } },
          { admissionNumber: { contains: q, mode: "insensitive" } },
        ],
      },
      take: 8,
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: {
        id: true,
        firstName: true,
        lastName: true,
        admissionNumber: true,
        status: true,
        branch: {
          select: {
            name: true,
            slug: true,
            organization: { select: { name: true, slug: true } },
          },
        },
      },
    }),
  ]);

  const results = [
    ...organizations.map((org) => ({
      entityType: "ORGANIZATION" as const,
      id: org.id,
      title: org.name,
      subtitle: org.slug,
      organizationName: org.name,
      organizationSlug: org.slug,
      branchName: null,
      branchSlug: null,
      status: org.status,
      href: `/platform/organizations/${org.slug}`,
    })),
    ...branches.map((b) => ({
      entityType: "BRANCH" as const,
      id: b.id,
      title: b.name,
      subtitle: `${b.code} · ${b.organization.name}`,
      organizationName: b.organization.name,
      organizationSlug: b.organization.slug,
      branchName: b.name,
      branchSlug: b.slug,
      status: b.status,
      href: `/platform/organizations/${b.organization.slug}/branches/${b.slug}`,
    })),
    ...accounts.map((acc) => {
      const orgName = acc.organization?.name ?? acc.branch?.organization.name ?? "Unknown Org";
      const orgSlug = acc.organization?.slug ?? acc.branch?.organization.slug ?? "";
      const roleNames = acc.accountRoles.map((r) => r.role.name).join(", ");
      const isTeacher = Boolean(acc.teacherProfile);
      const entityType =
        acc.scopeType === "ORGANIZATION"
          ? ("ORGANIZATION_ADMIN" as const)
          : isTeacher
            ? ("TEACHER" as const)
            : ("BRANCH_ADMIN" as const);
      return {
        entityType,
        id: acc.id,
        title: acc.fullName,
        subtitle: `${acc.username}${roleNames ? ` · ${roleNames}` : ""}`,
        organizationName: orgName,
        organizationSlug: orgSlug,
        branchName: acc.branch?.name ?? null,
        branchSlug: acc.branch?.slug ?? null,
        status: acc.status,
        href: acc.branch
          ? `/platform/organizations/${orgSlug}/branches/${acc.branch.slug}?section=${isTeacher ? "teachers" : "administrators"}`
          : `/platform/organizations/${orgSlug}?tab=people`,
      };
    }),
    ...students.map((st) => ({
      entityType: "STUDENT" as const,
      id: st.id,
      title: `${st.lastName} ${st.firstName}`,
      subtitle: `${st.admissionNumber} · ${st.branch.name}`,
      organizationName: st.branch.organization.name,
      organizationSlug: st.branch.organization.slug,
      branchName: st.branch.name,
      branchSlug: st.branch.slug,
      status: st.status,
      href: `/platform/organizations/${st.branch.organization.slug}/branches/${st.branch.slug}?section=students`,
    })),
  ];

  return { results };
}

export async function listPlatformAdmins(actor: AuthAccountDto) {
  assertPlatformScope(actor);
  const prisma = getPrismaClient();

  const [admins, roles] = await Promise.all([
    prisma.userAccount.findMany({
      where: { scopeType: "PLATFORM" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
        accountRoles: {
          include: {
            role: {
              select: {
                id: true,
                name: true,
                isSystemRole: true,
                rolePermissions: {
                  include: { permission: { select: { key: true } } },
                },
              },
            },
          },
        },
      },
    }),
    prisma.role.findMany({
      where: { scopeType: "PLATFORM" },
      orderBy: { name: "asc" },
      include: {
        rolePermissions: {
          include: { permission: { select: { key: true, description: true } } },
        },
        _count: { select: { accountRoles: true } },
      },
    }),
  ]);

  const platformPermissions = await prisma.permission.findMany({
    where: { key: { startsWith: "platform." } },
    orderBy: { key: "asc" },
  });

  return { admins, roles, platformPermissions };
}

async function resolveValidPlatformPermissions(
  prisma: ReturnType<typeof getPrismaClient>,
  permissionKeys: string[],
) {
  const allowedKeys = new Set<string>(PLATFORM_PERMISSION_DEFINITIONS.map((p) => p.key));
  const uniqueKeys = [...new Set(permissionKeys)];
  for (const key of uniqueKeys) {
    if (!allowedKeys.has(key)) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        `Platform administrators may only receive valid platform.* permissions (invalid: ${key})`,
      );
    }
  }
  const perms = await prisma.permission.findMany({
    where: { key: { in: uniqueKeys } },
    select: { id: true, key: true },
  });
  if (perms.length === 0) {
    throw new ApiHttpError(400, ERROR_CODES.VALIDATION_ERROR, "Select at least one valid permission");
  }
  return perms;
}

export async function createPlatformAdmin(
  actor: AuthAccountDto,
  input: CreatePlatformAdminDto,
  ipAddress?: string,
) {
  assertPlatformScope(actor);
  const prisma = getPrismaClient();

  let existingRole: { id: string; name: string } | null = null;
  let permsToAssign: Array<{ id: string; key: string }> | null = null;

  if (input.permissionKeys && input.permissionKeys.length > 0) {
    permsToAssign = await resolveValidPlatformPermissions(prisma, input.permissionKeys);
  } else {
    existingRole = input.roleId
      ? await prisma.role.findFirst({
          where: { id: input.roleId, scopeType: "PLATFORM" },
          select: { id: true, name: true },
        })
      : await prisma.role.findFirst({
          where: { scopeType: "PLATFORM", name: "Platform Super Admin" },
          select: { id: true, name: true },
        });
    if (!existingRole) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Target platform role not found");
    }
  }

  const resolvedRoleName = input.roleName?.trim() || existingRole?.name || "Platform Administrator";
  const passwordHash = await hashPassword(input.password);

  const created = await prisma.$transaction(async (tx) => {
    const username = await allocateUniqueUsername(tx, input.fullName, input.username);
    const email = await assertUniqueAccountEmail(tx, input.email);
    const acc = await tx.userAccount.create({
      data: {
        username,
        fullName: input.fullName,
        email,
        passwordHash,
        scopeType: "PLATFORM",
        status: "ACTIVE",
      },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        status: true,
        createdAt: true,
      },
    });

    if (permsToAssign) {
      await applyInlineAccountRole(tx, {
        actorAccountId: actor.id,
        targetAccountId: acc.id,
        username: acc.username,
        scopeType: "PLATFORM",
        organizationId: null,
        branchId: null,
        desiredRoleName: resolvedRoleName,
        permissionIds: permsToAssign.map((p) => p.id),
        currentPrimaryRole: null,
      });
    } else {
      await tx.accountRole.create({
        data: {
          accountId: acc.id,
          roleId: existingRole!.id,
          assignedByAccountId: actor.id,
        },
      });
    }
    return acc;
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    actionType: "PLATFORM_ADMIN_CREATED",
    severity: "WARNING",
    targetType: "PLATFORM_ADMIN",
    targetId: created.id,
    summary: `Created platform administrator ${created.username} (${resolvedRoleName})`,
    metadata: {
      roleName: resolvedRoleName,
      ...(permsToAssign ? { permissionKeys: permsToAssign.map((p) => p.key) } : {}),
    },
    ipAddress,
  });

  return created;
}

export async function updatePlatformAdmin(
  actor: AuthAccountDto,
  adminAccountId: string,
  input: UpdatePlatformAdminDto,
  ipAddress?: string,
) {
  assertPlatformScope(actor);
  const prisma = getPrismaClient();

  const target = await prisma.userAccount.findFirst({
    where: { id: adminAccountId, scopeType: "PLATFORM" },
    include: {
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
  if (!target) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Platform administrator not found");
  }

  let permsToAssign: Array<{ id: string; key: string }> | null = null;
  if (input.permissionKeys !== undefined) {
    permsToAssign = await resolveValidPlatformPermissions(prisma, input.permissionKeys);
    if (
      target.id === actor.id &&
      !permsToAssign.some((p) => p.key === PERMISSIONS.PLATFORM_ADMINS_MANAGE)
    ) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "You cannot remove platform.admins.manage from your own active account",
      );
    }
  }

  const currentPrimaryRole = target.accountRoles[0]?.role ?? null;
  const resolvedRoleName =
    input.roleName?.trim() || currentPrimaryRole?.name || "Platform Administrator";

  const updated = await prisma.$transaction(async (tx) => {
    const nextEmail =
      input.email !== undefined
        ? await assertUniqueAccountEmail(tx, input.email, target.id)
        : undefined;
    await tx.userAccount.update({
      where: { id: target.id },
      data: {
        ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
        ...(nextEmail !== undefined ? { email: nextEmail } : {}),
      },
    });

    if (input.permissionKeys !== undefined || input.roleName !== undefined) {
      await applyInlineAccountRole(tx, {
        actorAccountId: actor.id,
        targetAccountId: target.id,
        username: target.username,
        scopeType: "PLATFORM",
        organizationId: null,
        branchId: null,
        desiredRoleName: resolvedRoleName,
        permissionIds: permsToAssign ? permsToAssign.map((p) => p.id) : null,
        currentPrimaryRole,
      });
    }

    return tx.userAccount.findUniqueOrThrow({
      where: { id: target.id },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        status: true,
        createdAt: true,
        accountRoles: {
          include: {
            role: {
              select: {
                id: true,
                name: true,
                isSystemRole: true,
                rolePermissions: {
                  include: { permission: { select: { key: true } } },
                },
              },
            },
          },
        },
      },
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    actionType: "PLATFORM_ADMIN_UPDATED",
    severity: "WARNING",
    targetType: "PLATFORM_ADMIN",
    targetId: target.id,
    summary: `Updated platform administrator ${target.username} (${resolvedRoleName})`,
    metadata: {
      roleName: resolvedRoleName,
      ...(permsToAssign ? { permissionKeys: permsToAssign.map((p) => p.key) } : {}),
    },
    ipAddress,
  });

  return updated;
}

export async function updatePlatformAdminStatus(
  actor: AuthAccountDto,
  adminAccountId: string,
  status: "ACTIVE" | "SUSPENDED" | "LOCKED",
  ipAddress?: string,
) {
  assertPlatformScope(actor);
  if (adminAccountId === actor.id && status !== "ACTIVE") {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      "You cannot suspend or lock your own platform administrator account",
    );
  }

  const prisma = getPrismaClient();
  const target = await prisma.userAccount.findFirst({
    where: { id: adminAccountId, scopeType: "PLATFORM" },
  });
  if (!target) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Platform administrator not found");
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (status !== "ACTIVE") {
      await tx.authSession.updateMany({
        where: { accountId: target.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    return tx.userAccount.update({
      where: { id: target.id },
      data: { status },
      select: {
        id: true,
        username: true,
        fullName: true,
        status: true,
      },
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    actionType: "PLATFORM_ADMIN_STATUS_CHANGED",
    severity: status === "ACTIVE" ? "INFO" : "CRITICAL",
    targetType: "PLATFORM_ADMIN",
    targetId: target.id,
    summary: `Changed platform admin ${target.username} status from ${target.status} to ${status}`,
    metadata: { previousStatus: target.status, nextStatus: status },
    ipAddress,
  });

  return updated;
}

export async function resetPlatformAdminPassword(
  actor: AuthAccountDto,
  adminAccountId: string,
  password: string,
  ipAddress?: string,
) {
  assertPlatformScope(actor);
  const prisma = getPrismaClient();
  const target = await prisma.userAccount.findFirst({
    where: { id: adminAccountId, scopeType: "PLATFORM" },
  });
  if (!target) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Platform administrator not found");
  }

  const newHash = await hashPassword(password);
  const updated = await prisma.$transaction(async (tx) => {
    await tx.authSession.updateMany({
      where: { accountId: target.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return tx.userAccount.update({
      where: { id: target.id },
      data: { passwordHash: newHash },
      select: { id: true, username: true, fullName: true, status: true },
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    actionType: "PLATFORM_ADMIN_PASSWORD_RESET",
    severity: "CRITICAL",
    targetType: "PLATFORM_ADMIN",
    targetId: target.id,
    summary: `Reset password for platform admin ${target.username}`,
    ipAddress,
  });

  return updated;
}

const RESERVED_SUBDOMAIN_LABELS = new Set(["app", "www", "api", "admin", "platform"]);

export async function listOrganizationDomains(actor: AuthAccountDto, orgIdOrSlug: string) {
  const orgId = await resolveOrganizationId(actor, orgIdOrSlug);
  const prisma = getPrismaClient();
  const [org, config, domains] = await Promise.all([
    prisma.schoolOrganization.findUniqueOrThrow({
      where: { id: orgId },
      select: { id: true, name: true, slug: true, status: true },
    }),
    getPlatformConfig(),
    prisma.organizationDomain.findMany({
      where: { organizationId: orgId },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "desc" }],
      include: {
        branch: { select: { id: true, name: true, code: true, slug: true } },
      },
    }),
  ]);

  const baseDomain = config.platformBaseDomain.trim().toLowerCase();

  return {
    defaultSubdomain: baseDomain ? `${org.slug}.${baseDomain}` : null,
    platformBaseDomain: baseDomain || null,
    allowCustomDomains: config.allowCustomDomains,
    domains,
  };
}

export async function createOrganizationDomain(
  actor: AuthAccountDto,
  orgIdOrSlug: string,
  input: CreateOrganizationDomainDto,
  ipAddress?: string,
) {
  assertPlatformScope(actor);
  const orgId = await resolveOrganizationId(actor, orgIdOrSlug);
  const prisma = getPrismaClient();
  const config = await getPlatformConfig();
  const baseDomain = config.platformBaseDomain.trim().toLowerCase();
  const normalizedHostname = input.hostname.trim().toLowerCase();
  const isPlatformManagedSubdomain =
    Boolean(baseDomain) && normalizedHostname.endsWith(`.${baseDomain}`);

  if (baseDomain && normalizedHostname === baseDomain) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Cannot register the root platform domain directly",
    );
  }

  if (isPlatformManagedSubdomain) {
    const sub = normalizedHostname.slice(0, -(`.${baseDomain}`).length);
    const firstLabel = sub.split(".")[0] ?? "";
    if (!sub || RESERVED_SUBDOMAIN_LABELS.has(sub) || RESERVED_SUBDOMAIN_LABELS.has(firstLabel)) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "This platform subdomain label is reserved for platform operations",
      );
    }
  } else if (!config.allowCustomDomains) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Custom domains are currently disabled in Platform Configuration",
    );
  }

  let targetBranch: { id: string; name: string; slug: string } | null = null;
  if (input.branchId) {
    if (isPlatformManagedSubdomain) {
      throw new ApiHttpError(
        422,
        ERROR_CODES.CONSTRAINT_VIOLATION,
        "Branch-targeted domains/subdomains are only available on school-owned custom domains. Schools on the platform domain share one organization subdomain.",
      );
    }
    targetBranch = await prisma.branch.findFirst({
      where: { id: input.branchId, organizationId: orgId, status: { not: "ARCHIVED" } },
      select: { id: true, name: true, slug: true },
    });
    if (!targetBranch) {
      throw new ApiHttpError(
        404,
        ERROR_CODES.NOT_FOUND,
        "Target branch not found in this school organization",
      );
    }
  }

  const existing = await prisma.organizationDomain.findUnique({
    where: { hostname: normalizedHostname },
    select: { id: true },
  });
  if (existing) {
    throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "This hostname is already registered");
  }

  const verificationToken = isPlatformManagedSubdomain
    ? null
    : `bolxolve-verify-${generateOpaqueToken().slice(0, 24)}`;
  const tokenHash = verificationToken ? sha256Hex(verificationToken) : null;

  const created = await prisma.$transaction(async (tx) => {
    if (isPlatformManagedSubdomain && input.isPrimary) {
      await tx.organizationDomain.updateMany({
        where: {
          organizationId: orgId,
          branchId: targetBranch?.id ?? null,
        },
        data: { isPrimary: false },
      });
    }

    return tx.organizationDomain.create({
      data: {
        organizationId: orgId,
        branchId: targetBranch?.id ?? null,
        hostname: normalizedHostname,
        domainType: "CUSTOM_DOMAIN",
        status: isPlatformManagedSubdomain ? "ACTIVE" : "PENDING_VERIFICATION",
        verificationMethod: "DNS_TXT",
        verificationTokenHash: tokenHash,
        verificationExpiresAt: isPlatformManagedSubdomain
          ? null
          : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        verifiedAt: isPlatformManagedSubdomain ? new Date() : null,
        sslStatus: isPlatformManagedSubdomain ? "ACTIVE" : "NOT_REQUESTED",
        isPrimary: input.isPrimary ?? false,
      },
      include: {
        branch: { select: { id: true, name: true, code: true, slug: true } },
      },
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: orgId,
    branchId: targetBranch?.id ?? null,
    actionType: "DOMAIN_REGISTERED",
    severity: "INFO",
    targetType: "ORGANIZATION_DOMAIN",
    targetId: created.id,
    summary: isPlatformManagedSubdomain
      ? `Provisioned active platform subdomain ${created.hostname}${targetBranch ? ` for branch ${targetBranch.name}` : ""}`
      : `Registered custom domain ${created.hostname}${targetBranch ? ` for branch ${targetBranch.name}` : ""} (pending DNS TXT verification)`,
    ipAddress,
  });

  return {
    domain: created,
    dnsInstructions: verificationToken
      ? {
          recordType: "TXT" as const,
          txtHost: `_bolxolve.${created.hostname}`,
          txtValue: verificationToken,
          cnameTarget: baseDomain || null,
        }
      : null,
  };
}

export async function verifyOrganizationDomain(
  actor: AuthAccountDto,
  orgIdOrSlug: string,
  domainId: string,
  input: VerifyOrganizationDomainDto,
  ipAddress?: string,
) {
  assertPlatformScope(actor);
  const orgId = await resolveOrganizationId(actor, orgIdOrSlug);
  const prisma = getPrismaClient();

  const domain = await prisma.organizationDomain.findFirst({
    where: { id: domainId, organizationId: orgId },
  });
  if (!domain) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Domain record not found");
  }

  if (
    domain.verificationExpiresAt &&
    domain.verificationExpiresAt.getTime() < Date.now() &&
    !input.forceAdminApprove
  ) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Verification token has expired. Regenerate a fresh DNS TXT token before verifying.",
    );
  }

  let verifiedVia: "DNS_TXT" | "TOKEN_MATCH" | "ADMIN_OVERRIDE" | null = null;

  if (input.verificationToken && domain.verificationTokenHash) {
    if (sha256Hex(input.verificationToken) === domain.verificationTokenHash) {
      verifiedVia = "TOKEN_MATCH";
    } else {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "Verification token does not match issued TXT token",
      );
    }
  } else {
    // Attempt live DNS TXT verification first
    try {
      const records = await dns.resolveTxt(`_bolxolve.${domain.hostname}`);
      const flat = records.flat();
      if (
        domain.verificationTokenHash &&
        flat.some((val) => sha256Hex(val.trim()) === domain.verificationTokenHash)
      ) {
        verifiedVia = "DNS_TXT";
      }
    } catch {
      // DNS lookup unavailable or TXT record not propagated yet
    }

    if (!verifiedVia) {
      if (actor.scopeType === "PLATFORM" && input.forceAdminApprove) {
        verifiedVia = "ADMIN_OVERRIDE";
      } else {
        throw new ApiHttpError(
          422,
          ERROR_CODES.CONSTRAINT_VIOLATION,
          `DNS TXT verification record not found at _bolxolve.${domain.hostname}. Configure the TXT record or confirm manually with the verification token.`,
        );
      }
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (domain.isPrimary) {
      await tx.organizationDomain.updateMany({
        where: {
          organizationId: orgId,
          branchId: domain.branchId,
          id: { not: domain.id },
        },
        data: { isPrimary: false },
      });
    }
    return tx.organizationDomain.update({
      where: { id: domain.id },
      data: {
        status: "ACTIVE",
        verifiedAt: new Date(),
        disabledAt: null,
        sslStatus: input.activateSsl ? "PENDING" : domain.sslStatus,
      },
      include: {
        branch: { select: { id: true, name: true, code: true, slug: true } },
      },
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: orgId,
    branchId: domain.branchId,
    actionType: "DOMAIN_VERIFIED",
    severity: "INFO",
    targetType: "ORGANIZATION_DOMAIN",
    targetId: domain.id,
    summary: `Verified custom domain ${domain.hostname} via ${verifiedVia}`,
    metadata: { verifiedVia, sslStatus: updated.sslStatus },
    ipAddress,
  });

  return { domain: updated, verifiedVia };
}

export async function regenerateOrganizationDomainToken(
  actor: AuthAccountDto,
  orgIdOrSlug: string,
  domainId: string,
  ipAddress?: string,
) {
  assertPlatformScope(actor);
  const orgId = await resolveOrganizationId(actor, orgIdOrSlug);
  const prisma = getPrismaClient();

  const [domain, config] = await Promise.all([
    prisma.organizationDomain.findFirst({
      where: { id: domainId, organizationId: orgId },
    }),
    getPlatformConfig(),
  ]);
  if (!domain) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Domain record not found");
  }
  const baseDomain = config.platformBaseDomain.trim().toLowerCase();
  if (baseDomain && domain.hostname.endsWith(`.${baseDomain}`)) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "Platform-managed subdomains do not require DNS TXT verification tokens",
    );
  }

  const verificationToken = `bolxolve-verify-${generateOpaqueToken().slice(0, 24)}`;
  const tokenHash = sha256Hex(verificationToken);
  const updated = await prisma.organizationDomain.update({
    where: { id: domain.id },
    data: {
      verificationTokenHash: tokenHash,
      verificationExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      status: domain.status === "ACTIVE" ? "ACTIVE" : "PENDING_VERIFICATION",
    },
    include: {
      branch: { select: { id: true, name: true, code: true, slug: true } },
    },
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: orgId,
    branchId: domain.branchId,
    actionType: "DOMAIN_TOKEN_REGENERATED",
    severity: "INFO",
    targetType: "ORGANIZATION_DOMAIN",
    targetId: domain.id,
    summary: `Regenerated DNS TXT verification token for ${domain.hostname}`,
    ipAddress,
  });

  return {
    domain: updated,
    dnsInstructions: {
      recordType: "TXT" as const,
      txtHost: `_bolxolve.${updated.hostname}`,
      txtValue: verificationToken,
      cnameTarget: baseDomain || null,
    },
  };
}

export async function updateOrganizationDomain(
  actor: AuthAccountDto,
  orgIdOrSlug: string,
  domainId: string,
  input: UpdateOrganizationDomainDto,
  ipAddress?: string,
) {
  assertPlatformScope(actor);
  const orgId = await resolveOrganizationId(actor, orgIdOrSlug);
  const prisma = getPrismaClient();

  const domain = await prisma.organizationDomain.findFirst({
    where: { id: domainId, organizationId: orgId },
  });
  if (!domain) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Domain record not found");
  }

  if (input.status === "ACTIVE" && !domain.verifiedAt) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Cannot activate an unverified domain",
    );
  }

  const config = await getPlatformConfig();
  const baseDomain = config.platformBaseDomain.trim().toLowerCase();

  let effectiveBranchId = domain.branchId;
  if (input.branchId !== undefined) {
    if (input.branchId === null) {
      effectiveBranchId = null;
    } else {
      if (baseDomain && domain.hostname.endsWith(`.${baseDomain}`)) {
        throw new ApiHttpError(
          422,
          ERROR_CODES.CONSTRAINT_VIOLATION,
          "Branch-targeted domains/subdomains are only available on school-owned custom domains.",
        );
      }
      const targetBranch = await prisma.branch.findFirst({
        where: { id: input.branchId, organizationId: orgId, status: { not: "ARCHIVED" } },
        select: { id: true },
      });
      if (!targetBranch) {
        throw new ApiHttpError(
          404,
          ERROR_CODES.NOT_FOUND,
          "Target branch not found in this school organization",
        );
      }
      effectiveBranchId = targetBranch.id;
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (input.isPrimary) {
      await tx.organizationDomain.updateMany({
        where: {
          organizationId: orgId,
          branchId: effectiveBranchId,
          id: { not: domain.id },
        },
        data: { isPrimary: false },
      });
    }
    return tx.organizationDomain.update({
      where: { id: domain.id },
      data: {
        ...(input.branchId !== undefined ? { branchId: effectiveBranchId } : {}),
        ...(input.status !== undefined
          ? {
              status: input.status,
              disabledAt: input.status === "DISABLED" ? new Date() : null,
            }
          : {}),
        ...(input.isPrimary !== undefined ? { isPrimary: input.isPrimary } : {}),
        ...(input.sslStatus !== undefined ? { sslStatus: input.sslStatus } : {}),
      },
      include: {
        branch: { select: { id: true, name: true, code: true, slug: true } },
      },
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: orgId,
    branchId: effectiveBranchId,
    actionType: "DOMAIN_UPDATED",
    severity: "INFO",
    targetType: "ORGANIZATION_DOMAIN",
    targetId: domain.id,
    summary: `Updated domain ${domain.hostname} (${JSON.stringify(input)})`,
    ipAddress,
  });

  return updated;
}

export async function deleteOrganizationDomain(
  actor: AuthAccountDto,
  orgIdOrSlug: string,
  domainId: string,
  ipAddress?: string,
) {
  assertPlatformScope(actor);
  const orgId = await resolveOrganizationId(actor, orgIdOrSlug);
  const prisma = getPrismaClient();

  const domain = await prisma.organizationDomain.findFirst({
    where: { id: domainId, organizationId: orgId },
  });
  if (!domain) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Domain record not found");
  }

  await prisma.organizationDomain.delete({
    where: { id: domain.id },
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: orgId,
    branchId: domain.branchId,
    actionType: "DOMAIN_DELETED",
    severity: "WARNING",
    targetType: "ORGANIZATION_DOMAIN",
    targetId: domain.id,
    summary: `Removed domain ${domain.hostname}`,
    ipAddress,
  });

  return { deleted: true, id: domain.id, hostname: domain.hostname };
}
