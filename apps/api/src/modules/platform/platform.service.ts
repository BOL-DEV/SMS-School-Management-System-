import dns from "node:dns/promises";
import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  PERMISSIONS,
  type AuthAccountDto,
  type CreateOrganizationDomainDto,
  type CreatePlatformAdminDto,
  type CreatePlatformRoleDto,
  type UpdateOrganizationDomainDto,
  type UpdatePlatformConfigDto,
  type VerifyOrganizationDomainDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { generateOpaqueToken, hashPassword, sha256Hex } from "../../security/password.js";
import { allocateUniqueUsername } from "../../security/username.js";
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
        platformBaseDomain: process.env.PLATFORM_BASE_DOMAIN ?? "bolxolve.com",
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
        subtitle: `@${acc.username}${roleNames ? ` · ${roleNames}` : ""}`,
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
      title: `${st.lastName}, ${st.firstName}`,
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
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        status: true,
        mustChangePassword: true,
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

export async function createPlatformAdmin(
  actor: AuthAccountDto,
  input: CreatePlatformAdminDto,
  ipAddress?: string,
) {
  assertPlatformScope(actor);
  const prisma = getPrismaClient();

  const role = input.roleId
    ? await prisma.role.findFirst({
        where: { id: input.roleId, scopeType: "PLATFORM" },
      })
    : await prisma.role.findFirst({
        where: { scopeType: "PLATFORM", name: "Platform Super Admin" },
      });

  if (!role) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Target platform role not found");
  }

  const passwordHash = await hashPassword(input.temporaryPassword);

  const created = await prisma.$transaction(async (tx) => {
    const username = await allocateUniqueUsername(tx, input.fullName, input.username);
    const acc = await tx.userAccount.create({
      data: {
        username,
        fullName: input.fullName,
        email: input.email ?? null,
        phoneNumber: input.phoneNumber ?? null,
        passwordHash,
        scopeType: "PLATFORM",
        status: "PENDING_ACTIVATION",
        mustChangePassword: true,
      },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        status: true,
        mustChangePassword: true,
        createdAt: true,
      },
    });
    await tx.accountRole.create({
      data: {
        accountId: acc.id,
        roleId: role.id,
        assignedByAccountId: actor.id,
      },
    });
    return acc;
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    actionType: "PLATFORM_ADMIN_CREATED",
    severity: "WARNING",
    targetType: "PLATFORM_ADMIN",
    targetId: created.id,
    summary: `Created platform administrator @${created.username} (${role.name})`,
    metadata: { roleId: role.id, roleName: role.name },
    ipAddress,
  });

  return created;
}

export async function createPlatformRole(
  actor: AuthAccountDto,
  input: CreatePlatformRoleDto,
  ipAddress?: string,
) {
  assertPlatformScope(actor);
  const prisma = getPrismaClient();

  const validKeys = new Set(
    Object.values(PERMISSIONS).filter((k) => k.startsWith("platform.")),
  );
  for (const key of input.permissionKeys) {
    if (!validKeys.has(key as (typeof PERMISSIONS)[keyof typeof PERMISSIONS])) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        `Platform roles may only receive platform.* permissions (invalid: ${key})`,
      );
    }
  }

  const perms = await prisma.permission.findMany({
    where: { key: { in: input.permissionKeys } },
    select: { id: true, key: true },
  });
  if (perms.length === 0) {
    throw new ApiHttpError(400, ERROR_CODES.VALIDATION_ERROR, "No valid permissions selected");
  }

  const role = await prisma.$transaction(async (tx) => {
    const created = await tx.role.create({
      data: {
        name: input.name,
        scopeType: "PLATFORM",
        isSystemRole: false,
      },
    });
    await tx.rolePermission.createMany({
      data: perms.map((p) => ({ roleId: created.id, permissionId: p.id })),
    });
    return created;
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    actionType: "PLATFORM_ROLE_CREATED",
    severity: "WARNING",
    targetType: "ROLE",
    targetId: role.id,
    summary: `Created platform role "${role.name}" with ${perms.length} permission(s)`,
    metadata: { permissionKeys: perms.map((p) => p.key) },
    ipAddress,
  });

  return role;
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
        mustChangePassword: true,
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
    summary: `Changed platform admin @${target.username} status from ${target.status} to ${status}`,
    metadata: { previousStatus: target.status, nextStatus: status },
    ipAddress,
  });

  return updated;
}

export async function resetPlatformAdminPassword(
  actor: AuthAccountDto,
  adminAccountId: string,
  temporaryPassword: string,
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

  const newHash = await hashPassword(temporaryPassword);
  const updated = await prisma.$transaction(async (tx) => {
    await tx.authSession.updateMany({
      where: { accountId: target.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return tx.userAccount.update({
      where: { id: target.id },
      data: { passwordHash: newHash, mustChangePassword: true },
      select: { id: true, username: true, fullName: true, status: true, mustChangePassword: true },
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    actionType: "PLATFORM_ADMIN_PASSWORD_RESET",
    severity: "CRITICAL",
    targetType: "PLATFORM_ADMIN",
    targetId: target.id,
    summary: `Issued temporary recovery password for platform admin @${target.username}`,
    ipAddress,
  });

  return updated;
}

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

  return {
    defaultSubdomain: `${org.slug}.${config.platformBaseDomain}`,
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
  const orgId = await resolveOrganizationId(actor, orgIdOrSlug);
  const prisma = getPrismaClient();
  const config = await getPlatformConfig();
  if (!config.allowCustomDomains) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Custom domains are currently disabled in Platform Configuration",
    );
  }

  if (input.branchId) {
    const branch = await prisma.branch.findFirst({
      where: { id: input.branchId, organizationId: orgId },
      select: { id: true },
    });
    if (!branch) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Target branch not found in organization");
    }
  }

  const existing = await prisma.organizationDomain.findUnique({
    where: { hostname: input.hostname },
    select: { id: true },
  });
  if (existing) {
    throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "This hostname is already registered");
  }

  const verificationToken = `bolxolve-verify-${generateOpaqueToken().slice(0, 24)}`;
  const tokenHash = sha256Hex(verificationToken);

  const created = await prisma.organizationDomain.create({
    data: {
      organizationId: orgId,
      branchId: input.branchId ?? null,
      hostname: input.hostname,
      domainType: "CUSTOM_DOMAIN",
      status: "PENDING_VERIFICATION",
      verificationMethod: "DNS_TXT",
      verificationTokenHash: tokenHash,
      verificationExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      sslStatus: "NOT_REQUESTED",
      isPrimary: input.isPrimary ?? false,
    },
    include: {
      branch: { select: { id: true, name: true, code: true, slug: true } },
    },
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: orgId,
    branchId: input.branchId ?? null,
    actionType: "DOMAIN_REGISTERED",
    severity: "INFO",
    targetType: "ORGANIZATION_DOMAIN",
    targetId: created.id,
    summary: `Registered custom domain ${created.hostname} (pending DNS TXT verification)`,
    ipAddress,
  });

  return {
    domain: created,
    dnsInstructions: {
      recordType: "TXT",
      txtHost: `_bolxolve.${created.hostname}`,
      txtValue: verificationToken,
      cnameTarget: config.platformBaseDomain,
    },
  };
}

export async function verifyOrganizationDomain(
  actor: AuthAccountDto,
  orgIdOrSlug: string,
  domainId: string,
  input: VerifyOrganizationDomainDto,
  ipAddress?: string,
) {
  const orgId = await resolveOrganizationId(actor, orgIdOrSlug);
  const prisma = getPrismaClient();

  const domain = await prisma.organizationDomain.findFirst({
    where: { id: domainId, organizationId: orgId },
  });
  if (!domain) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Domain record not found");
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

  const updated = await prisma.organizationDomain.update({
    where: { id: domain.id },
    data: {
      status: "ACTIVE",
      verifiedAt: new Date(),
      sslStatus: input.activateSsl ? "PENDING" : domain.sslStatus,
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

export async function updateOrganizationDomain(
  actor: AuthAccountDto,
  orgIdOrSlug: string,
  domainId: string,
  input: UpdateOrganizationDomainDto,
  ipAddress?: string,
) {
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

  const updated = await prisma.$transaction(async (tx) => {
    if (input.isPrimary) {
      await tx.organizationDomain.updateMany({
        where: { organizationId: orgId, id: { not: domain.id } },
        data: { isPrimary: false },
      });
    }
    return tx.organizationDomain.update({
      where: { id: domain.id },
      data: {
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
    branchId: domain.branchId,
    actionType: "DOMAIN_UPDATED",
    severity: "INFO",
    targetType: "ORGANIZATION_DOMAIN",
    targetId: domain.id,
    summary: `Updated domain ${domain.hostname} (${JSON.stringify(input)})`,
    ipAddress,
  });

  return updated;
}
