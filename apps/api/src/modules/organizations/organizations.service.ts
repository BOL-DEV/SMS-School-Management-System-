import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AuthAccountDto,
  type CreateOrganizationDto,
  type TenantHostContextDto,
  type UpdateOrganizationDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { hashPassword } from "../../security/password.js";
import { assertOrganizationAccess } from "../../security/tenant-guard.js";
import { allocateUniqueUsername } from "../../security/username.js";
import {
  assignPermissionsToRole,
  ORGANIZATION_OWNER_DEFAULT_PERMISSIONS,
} from "../access-control/role-defaults.js";
import { recordPlatformAudit } from "../platform/audit.service.js";

const RESERVED_PLATFORM_SLUGS = new Set(["app", "www", "api", "admin"]);

export async function resolveTenantContextByHost(
  rawHost: string,
): Promise<TenantHostContextDto> {
  const hostname = rawHost.split(":")[0]?.trim().toLowerCase() ?? "localhost";
  const prisma = getPrismaClient();

  const customDomain = await prisma.organizationDomain.findFirst({
    where: { hostname, status: "ACTIVE" },
    include: {
      organization: { select: { id: true, slug: true, name: true } },
      branch: { select: { id: true, slug: true, name: true } },
    },
  });

  if (customDomain) {
    return {
      hostname,
      mode: customDomain.branchId ? "BRANCH" : "ORGANIZATION",
      organizationId: customDomain.organization.id,
      organizationSlug: customDomain.organization.slug,
      organizationName: customDomain.organization.name,
      branchId: customDomain.branch?.id ?? null,
      branchSlug: customDomain.branch?.slug ?? null,
      branchName: customDomain.branch?.name ?? null,
    };
  }

  const baseDomain = (process.env.PLATFORM_BASE_DOMAIN ?? "bolxolve.com").toLowerCase();
  if (hostname.endsWith(`.${baseDomain}`)) {
    const sub = hostname.slice(0, -(`.${baseDomain}`).length);
    if (sub && !sub.includes(".") && !RESERVED_PLATFORM_SLUGS.has(sub)) {
      const org = await prisma.schoolOrganization.findFirst({
        where: { slug: sub, status: { in: ["SETUP", "ACTIVE"] } },
        select: { id: true, slug: true, name: true },
      });
      if (org) {
        return {
          hostname,
          mode: "ORGANIZATION",
          organizationId: org.id,
          organizationSlug: org.slug,
          organizationName: org.name,
          branchId: null,
          branchSlug: null,
          branchName: null,
        };
      }
    }
  }

  return {
    hostname,
    mode: "PLATFORM",
    organizationId: null,
    organizationSlug: null,
    organizationName: null,
    branchId: null,
    branchSlug: null,
    branchName: null,
  };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function resolveOrganizationId(actor: AuthAccountDto, idOrSlug: string): Promise<string> {
  if (UUID_PATTERN.test(idOrSlug)) {
    return idOrSlug;
  }
  const prisma = getPrismaClient();
  const org = await prisma.schoolOrganization.findUnique({
    where: { slug: idOrSlug.trim().toLowerCase() },
    select: { id: true },
  });
  if (!org) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "School organization not found");
  }
  assertOrganizationAccess(actor, org.id);
  return org.id;
}

export async function listOrganizations(
  actor: AuthAccountDto,
  filters?: { search?: string; status?: string; page?: number; pageSize?: number },
) {
  const prisma = getPrismaClient();

  const orgInclude = {
    _count: { select: { branches: true, userAccounts: true } },
    branches: {
      select: {
        id: true,
        name: true,
        status: true,
        _count: { select: { students: true, teacherProfiles: true, userAccounts: true } },
      },
    },
  } as const;

  if (actor.scopeType === "PLATFORM") {
    const search = filters?.search?.trim();
    const status = filters?.status?.trim().toUpperCase();
    const where = {
      ...(status && ["SETUP", "ACTIVE", "SUSPENDED", "ARCHIVED"].includes(status)
        ? { status: status as "SETUP" | "ACTIVE" | "SUSPENDED" | "ARCHIVED" }
        : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" as const } },
              { slug: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const page = filters?.page;
    const pageSize = filters?.pageSize;
    if (page && pageSize) {
      const safePage = Math.max(1, page);
      const safePageSize = Math.min(Math.max(1, pageSize), 100);
      const [items, total] = await Promise.all([
        prisma.schoolOrganization.findMany({
          where,
          include: orgInclude,
          orderBy: { createdAt: "desc" },
          skip: (safePage - 1) * safePageSize,
          take: safePageSize,
        }),
        prisma.schoolOrganization.count({ where }),
      ]);
      return {
        organizations: items,
        pagination: {
          page: safePage,
          pageSize: safePageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / safePageSize)),
        },
      };
    }

    const items = await prisma.schoolOrganization.findMany({
      where,
      include: orgInclude,
      orderBy: { createdAt: "desc" },
    });
    return { organizations: items };
  }

  if (actor.scopeType === "ORGANIZATION" && actor.organizationId) {
    const items = await prisma.schoolOrganization.findMany({
      where: { id: actor.organizationId },
      include: orgInclude,
    });
    return { organizations: items };
  }

  throw new ApiHttpError(
    403,
    ERROR_CODES.FORBIDDEN,
    "Branch accounts cannot list school organizations",
  );
}

export async function getOrganizationById(actor: AuthAccountDto, idOrSlug: string) {
  const orgId = await resolveOrganizationId(actor, idOrSlug);
  assertOrganizationAccess(actor, orgId);
  const prisma = getPrismaClient();
  const org = await prisma.schoolOrganization.findUnique({
    where: { id: orgId },
    include: {
      branches: {
        orderBy: { createdAt: "asc" },
        include: {
          branchSettings: true,
          studentPortalSettings: true,
          _count: {
            select: {
              students: true,
              teacherProfiles: true,
              userAccounts: true,
              schoolClasses: true,
              academicSessions: true,
            },
          },
        },
      },
      userAccounts: {
        where: { scopeType: "ORGANIZATION" },
        orderBy: { createdAt: "asc" },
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
              role: { select: { id: true, name: true, scopeType: true } },
            },
          },
        },
      },
      billingProfile: true,
      domains: { orderBy: { createdAt: "asc" } },
    },
  });

  if (!org) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "School organization not found");
  }
  return org;
}

export async function createOrganization(input: CreateOrganizationDto, actor?: AuthAccountDto) {
  const prisma = getPrismaClient();

  const platformConfig = await prisma.platformConfig.findFirst({
    select: { defaultOrganizationStatus: true },
  });
  const initialStatus = input.status ?? platformConfig?.defaultOrganizationStatus ?? "ACTIVE";

  const result = await prisma.$transaction(async (tx) => {
    const existingSlug = await tx.schoolOrganization.findFirst({
      where: { slug: input.slug },
      select: { id: true },
    });
    if (existingSlug) {
      throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "Organization slug already exists");
    }

    const org = await tx.schoolOrganization.create({
      data: {
        name: input.name,
        slug: input.slug,
        country: input.country,
        timezone: input.timezone,
        status: initialStatus,
      },
    });

    if (input.billingContactEmail || input.billingContactPhone || input.billingAddress) {
      await tx.organizationBillingProfile.create({
        data: {
          organizationId: org.id,
          billingName: org.name,
          billingEmail: input.billingContactEmail ?? null,
          billingPhone: input.billingContactPhone ?? null,
          streetAddress: input.billingAddress ?? null,
          countryCode: "NG",
        },
      });
    }

    const ownerRole = await tx.role.create({
      data: {
        name: "Organization Owner",
        scopeType: "ORGANIZATION",
        organizationId: org.id,
        isSystemRole: true,
      },
    });
    await assignPermissionsToRole(tx, ownerRole.id, ORGANIZATION_OWNER_DEFAULT_PERMISSIONS);

    let ownerAccount: { id: string; username: string; fullName: string } | null = null;
    if (input.ownerAccount) {
      const username = await allocateUniqueUsername(
        tx,
        input.ownerAccount.fullName,
        input.ownerAccount.username,
      );
      const passwordHash = await hashPassword(input.ownerAccount.password);
      const created = await tx.userAccount.create({
        data: {
          username,
          fullName: input.ownerAccount.fullName,
          email: input.ownerAccount.email ?? null,
          phoneNumber: input.ownerAccount.phoneNumber ?? null,
          passwordHash,
          scopeType: "ORGANIZATION",
          organizationId: org.id,
          status: "ACTIVE",
        },
        select: { id: true, username: true, fullName: true },
      });

      await tx.accountRole.create({
        data: {
          accountId: created.id,
          roleId: ownerRole.id,
        },
      });
      ownerAccount = created;
    }

    return { organization: org, ownerRoleId: ownerRole.id, ownerAccount };
  });

  await recordPlatformAudit({
    actorAccountId: actor?.id ?? null,
    actorUsername: actor?.username ?? null,
    organizationId: result.organization.id,
    actionType: "ORG_CREATED",
    severity: "INFO",
    targetType: "SCHOOL_ORGANIZATION",
    targetId: result.organization.id,
    summary: `Onboarded school organization "${result.organization.name}" (${result.organization.slug}) with status ${result.organization.status}${result.ownerAccount ? ` and owner @${result.ownerAccount.username}` : ""}`,
  });

  return result;
}

export async function updateOrganization(
  actor: AuthAccountDto,
  idOrSlug: string,
  input: UpdateOrganizationDto,
) {
  const orgId = await resolveOrganizationId(actor, idOrSlug);
  assertOrganizationAccess(actor, orgId);
  const prisma = getPrismaClient();

  const existing = await prisma.schoolOrganization.findUnique({ where: { id: orgId } });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "School organization not found");
  }

  // Working Spec / SO-11: slug is immutable once organization becomes ACTIVE.
  if (input.slug && input.slug !== existing.slug && existing.status !== "SETUP") {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      "Organization slug cannot be changed once the organization is active",
    );
  }

  if (input.status && actor.scopeType !== "PLATFORM") {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only platform administrators can change organization lifecycle status",
    );
  }

  const shouldRevoke = input.status === "SUSPENDED" || input.status === "ARCHIVED";

  const updated = await prisma.$transaction(async (tx) => {
    if (shouldRevoke) {
      await tx.authSession.updateMany({
        where: {
          revokedAt: null,
          account: {
            OR: [
              { organizationId: orgId },
              { branch: { organizationId: orgId } },
            ],
          },
        },
        data: { revokedAt: new Date() },
      });
    }

    return tx.schoolOrganization.update({
      where: { id: orgId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.slug !== undefined ? { slug: input.slug } : {}),
        ...(input.country !== undefined ? { country: input.country } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
    });
  });

  const statusChanged = input.status !== undefined && input.status !== existing.status;
  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: orgId,
    actionType: statusChanged ? "ORG_STATUS_CHANGED" : "ORG_UPDATED",
    severity:
      statusChanged && (input.status === "SUSPENDED" || input.status === "ARCHIVED")
        ? "CRITICAL"
        : statusChanged
          ? "WARNING"
          : "INFO",
    targetType: "SCHOOL_ORGANIZATION",
    targetId: orgId,
    summary: statusChanged
      ? `Changed organization "${existing.name}" lifecycle status from ${existing.status} to ${input.status}`
      : `Updated organization "${updated.name}" profile settings`,
  });

  return updated;
}

export async function getOrganizationControlDirectory(
  actor: AuthAccountDto,
  idOrSlug: string,
) {
  const orgId = await resolveOrganizationId(actor, idOrSlug);
  assertOrganizationAccess(actor, orgId);
  const prisma = getPrismaClient();

  const [accounts, roles] = await Promise.all([
    prisma.userAccount.findMany({
      where: {
        OR: [
          { scopeType: "ORGANIZATION", organizationId: orgId },
          { scopeType: "BRANCH", branch: { organizationId: orgId } },
        ],
      },
      orderBy: [{ scopeType: "asc" }, { createdAt: "desc" }],
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        scopeType: true,
        organizationId: true,
        branchId: true,
        status: true,
        lastLoginAt: true,
        createdAt: true,
        branch: { select: { id: true, name: true, code: true, slug: true } },
        accountRoles: {
          include: {
            role: { select: { id: true, name: true, scopeType: true } },
          },
        },
        teacherProfile: {
          select: { id: true, employeeNumber: true, employmentStatus: true },
        },
        studentPortalAccount: {
          select: {
            id: true,
            deactivatedAt: true,
            student: {
              select: { id: true, firstName: true, lastName: true, admissionNumber: true },
            },
          },
        },
      },
    }),
    prisma.role.findMany({
      where: {
        OR: [
          { scopeType: "ORGANIZATION", organizationId: orgId },
          { scopeType: "BRANCH", branch: { organizationId: orgId } },
        ],
      },
      orderBy: [{ scopeType: "asc" }, { name: "asc" }],
      select: { id: true, name: true, scopeType: true, organizationId: true, branchId: true },
    }),
  ]);

  return { accounts, roles };
}

export async function getOrganizationBranchControlDetail(
  actor: AuthAccountDto,
  idOrSlug: string,
  branchIdOrSlug: string,
) {
  const orgId = await resolveOrganizationId(actor, idOrSlug);
  assertOrganizationAccess(actor, orgId);
  const prisma = getPrismaClient();

  const isUuid = UUID_PATTERN.test(branchIdOrSlug);
  const branch = await prisma.branch.findFirst({
    where: {
      organizationId: orgId,
      ...(isUuid
        ? { id: branchIdOrSlug }
        : { slug: branchIdOrSlug.trim().toLowerCase() }),
    },
    include: {
      organization: { select: { id: true, name: true, slug: true, status: true } },
      branchSettings: true,
      studentPortalSettings: true,
      _count: {
        select: {
          students: true,
          teacherProfiles: true,
          userAccounts: true,
          schoolClasses: true,
          academicSessions: true,
        },
      },
    },
  });

  if (!branch) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Branch not found in this organization");
  }

  const [
    academicSessions,
    schoolClasses,
    subjects,
    teachers,
    students,
    branchAccounts,
    resultSheets,
    branchAuditEvents,
    resultWorkflowEvents,
  ] = await Promise.all([
    prisma.academicSession.findMany({
      where: { branchId: branch.id },
      orderBy: { startDate: "desc" },
      include: {
        terms: { orderBy: { sequenceNumber: "asc" } },
        createdBy: { select: { username: true, fullName: true } },
      },
    }),
    prisma.schoolClass.findMany({
      where: { branchId: branch.id },
      orderBy: { displayOrder: "asc" },
      include: {
        arms: { orderBy: { name: "asc" } },
        classSubjects: {
          where: { status: "ACTIVE" },
          include: {
            subject: { select: { id: true, name: true, code: true } },
            academicSession: { select: { id: true, name: true } },
          },
        },
      },
    }),
    prisma.subject.findMany({
      where: { branchId: branch.id },
      orderBy: { name: "asc" },
      include: {
        classSubjects: {
          where: { status: "ACTIVE" },
          include: {
            schoolClass: { select: { id: true, name: true, code: true } },
            academicSession: { select: { id: true, name: true } },
          },
        },
      },
    }),
    prisma.teacherProfile.findMany({
      where: { branchId: branch.id },
      orderBy: { createdAt: "desc" },
      include: {
        account: {
          select: {
            id: true,
            username: true,
            fullName: true,
            email: true,
            phoneNumber: true,
            status: true,
          },
        },
        classTeacherAssignments: {
          where: { status: "ACTIVE", effectiveTo: null },
          include: {
            schoolClass: { select: { id: true, name: true } },
            classArm: { select: { id: true, name: true } },
          },
        },
        teachingAssignments: {
          where: { status: "ACTIVE", effectiveTo: null },
          include: {
            classArm: { select: { id: true, name: true } },
            classSubject: {
              include: {
                schoolClass: { select: { id: true, name: true } },
                subject: { select: { id: true, name: true, code: true } },
              },
            },
          },
        },
      },
    }),
    prisma.student.findMany({
      where: { branchId: branch.id },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      include: {
        portalAccount: {
          include: {
            account: {
              select: {
                id: true,
                username: true,
                status: true,
              },
            },
          },
        },
        enrollments: {
          orderBy: { createdAt: "desc" },
          take: 1,
          include: {
            academicSession: { select: { id: true, name: true } },
            classPlacements: {
              where: { effectiveTo: null },
              include: {
                schoolClass: { select: { id: true, name: true } },
                classArm: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    }),
    prisma.userAccount.findMany({
      where: { branchId: branch.id, scopeType: "BRANCH" },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        username: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        status: true,
        lastLoginAt: true,
        accountRoles: {
          include: {
            role: { select: { id: true, name: true, scopeType: true } },
          },
        },
        teacherProfile: { select: { id: true } },
        studentPortalAccount: { select: { id: true } },
      },
    }),
    // Aggregate status workflow only (no individual student scores exposed)
    prisma.resultSheet.groupBy({
      by: ["academicTermId", "status"],
      where: { branchId: branch.id },
      _count: { _all: true },
    }),
    prisma.platformAuditLog.findMany({
      where: { branchId: branch.id },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: {
        actorAccount: { select: { username: true, fullName: true } },
      },
    }),
    prisma.resultAuditLog.findMany({
      where: {
        branchId: branch.id,
        action: { in: ["SUBMITTED", "APPROVED", "PUBLISHED", "REOPENED", "RETURNED_FOR_CORRECTION"] },
      },
      orderBy: { createdAt: "desc" },
      take: 25,
      select: {
        id: true,
        action: true,
        reason: true,
        createdAt: true,
        actor: { select: { username: true, fullName: true } },
        resultSheet: {
          select: {
            academicTerm: { select: { name: true } },
            classSubject: {
              select: {
                schoolClass: { select: { name: true } },
                subject: { select: { name: true, code: true } },
              },
            },
          },
        },
      },
    }),
  ]);

  const termMap = new Map<string, string>();
  for (const s of academicSessions) {
    for (const t of s.terms) {
      termMap.set(t.id, `${s.name} · ${t.name}`);
    }
  }

  const resultManagementOverview = resultSheets.map((r) => ({
    academicTermId: r.academicTermId,
    termLabel: termMap.get(r.academicTermId) ?? r.academicTermId,
    status: r.status,
    sheetCount: r._count._all,
  }));

  const loggedBranchSessionCreateIds = new Set(
    branchAuditEvents
      .filter((ev) => ev.actionType === "ACADEMIC_SESSION_CREATED" && ev.targetId)
      .map((ev) => ev.targetId!),
  );

  const branchActivity = [
    ...branchAuditEvents.map((ev) => ({
      id: ev.id,
      source: "PLATFORM_AUDIT" as const,
      action: ev.actionType,
      summary: ev.summary,
      actorName: ev.actorAccount?.fullName ?? ev.actorUsername ?? "System",
      actorUsername: ev.actorAccount?.username ?? ev.actorUsername ?? null,
      occurredAt: ev.createdAt,
    })),
    ...resultWorkflowEvents.map((rev) => ({
      id: `res-${rev.id}`,
      source: "RESULT_WORKFLOW" as const,
      action: `RESULT_${rev.action}`,
      summary: `${rev.resultSheet.classSubject.schoolClass.name} ${rev.resultSheet.classSubject.subject.code} (${rev.resultSheet.academicTerm.name}) — ${rev.action}${rev.reason ? `: ${rev.reason}` : ""}`,
      actorName: rev.actor.fullName,
      actorUsername: rev.actor.username,
      occurredAt: rev.createdAt,
    })),
    ...academicSessions
      .filter((ses) => !loggedBranchSessionCreateIds.has(ses.id))
      .map((ses) => ({
        id: `ses-${ses.id}`,
        source: "PLATFORM_AUDIT" as const,
        action: "ACADEMIC_SESSION_CREATED",
        summary: `Created session ${ses.name} (${ses.status})`,
        actorName: ses.createdBy.fullName,
        actorUsername: ses.createdBy.username,
        occurredAt: ses.createdAt,
      })),
  ]
    .sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime())
    .slice(0, 40);

  return {
    branch,
    academicSessions,
    schoolClasses,
    subjects,
    teachers,
    students,
    branchAccounts,
    resultManagementOverview,
    branchActivity,
  };
}

export async function getOrganizationBranchActivity(
  actor: AuthAccountDto,
  idOrSlug: string,
  filters?: { branchId?: string; search?: string; page?: number; pageSize?: number },
) {
  const orgId = await resolveOrganizationId(actor, idOrSlug);
  assertOrganizationAccess(actor, orgId);
  const prisma = getPrismaClient();

  const branches = await prisma.branch.findMany({
    where: { organizationId: orgId },
    select: { id: true, name: true, code: true, slug: true },
  });
  const branchIds = branches.map((b) => b.id);
  const targetBranchIds =
    filters?.branchId && branchIds.includes(filters.branchId) ? [filters.branchId] : branchIds;

  if (targetBranchIds.length === 0) {
    return { activities: [], branches, pagination: { page: 1, pageSize: 20, total: 0, totalPages: 1 } };
  }

  const [auditLogs, resultEvents, sessions, reportBatches] = await Promise.all([
    prisma.platformAuditLog.findMany({
      where: filters?.branchId
        ? { organizationId: orgId, branchId: { in: targetBranchIds } }
        : {
            organizationId: orgId,
            OR: [{ branchId: { in: targetBranchIds } }, { branchId: null }],
          },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        actorAccount: { select: { username: true, fullName: true } },
        branch: { select: { id: true, name: true, code: true, slug: true } },
      },
    }),
    prisma.resultAuditLog.findMany({
      where: {
        branchId: { in: targetBranchIds },
        action: { in: ["SUBMITTED", "APPROVED", "PUBLISHED", "REOPENED", "RETURNED_FOR_CORRECTION"] },
      },
      orderBy: { createdAt: "desc" },
      take: 60,
      select: {
        id: true,
        action: true,
        reason: true,
        createdAt: true,
        branch: { select: { id: true, name: true, code: true, slug: true } },
        actor: { select: { username: true, fullName: true } },
        resultSheet: {
          select: {
            academicTerm: { select: { name: true } },
            classSubject: {
              select: {
                schoolClass: { select: { name: true } },
                subject: { select: { code: true } },
              },
            },
          },
        },
      },
    }),
    prisma.academicSession.findMany({
      where: { branchId: { in: targetBranchIds } },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: {
        branch: { select: { id: true, name: true, code: true, slug: true } },
        createdBy: { select: { username: true, fullName: true } },
      },
    }),
    prisma.reportCardGenerationBatch.findMany({
      where: { branchId: { in: targetBranchIds } },
      orderBy: { createdAt: "desc" },
      take: 30,
      include: {
        branch: { select: { id: true, name: true, code: true, slug: true } },
        startedBy: { select: { username: true, fullName: true } },
        schoolClass: { select: { name: true } },
      },
    }),
  ]);

  const loggedSessionCreateIds = new Set(
    auditLogs
      .filter((a) => a.actionType === "ACADEMIC_SESSION_CREATED" && a.targetId)
      .map((a) => a.targetId!),
  );

  const combined = [
    ...auditLogs.map((a) => ({
      id: a.id,
      branchId: a.branch?.id ?? null,
      branchName: a.branch?.name ?? (a.branchId ? "Branch" : "Organization"),
      branchSlug: a.branch?.slug ?? null,
      action: a.actionType,
      context: a.summary,
      actorName: a.actorAccount?.fullName ?? a.actorUsername ?? "System",
      actorUsername: a.actorAccount?.username ?? a.actorUsername ?? null,
      occurredAt: a.createdAt,
    })),
    ...resultEvents.map((r) => ({
      id: `res-${r.id}`,
      branchId: r.branch.id,
      branchName: r.branch.name,
      branchSlug: r.branch.slug,
      action: `RESULT_${r.action}`,
      context: `${r.resultSheet.classSubject.schoolClass.name} ${r.resultSheet.classSubject.subject.code} (${r.resultSheet.academicTerm.name})${r.reason ? ` — ${r.reason}` : ""}`,
      actorName: r.actor.fullName,
      actorUsername: r.actor.username,
      occurredAt: r.createdAt,
    })),
    ...sessions
      .filter((s) => !loggedSessionCreateIds.has(s.id))
      .map((s) => ({
        id: `ses-${s.id}`,
        branchId: s.branch.id,
        branchName: s.branch.name,
        branchSlug: s.branch.slug,
        action: "ACADEMIC_SESSION_CREATED",
        context: `Created session ${s.name} (${s.status})`,
        actorName: s.createdBy.fullName,
        actorUsername: s.createdBy.username,
        occurredAt: s.createdAt,
      })),
    ...reportBatches.map((rb) => ({
      id: `rep-${rb.id}`,
      branchId: rb.branch.id,
      branchName: rb.branch.name,
      branchSlug: rb.branch.slug,
      action: "REPORT_BATCH_GENERATED",
      context: `Generated report cards for ${rb.schoolClass.name} (${rb.status})`,
      actorName: rb.startedBy.fullName,
      actorUsername: rb.startedBy.username,
      occurredAt: rb.createdAt,
    })),
  ].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime());

  const q = filters?.search?.trim().toLowerCase();
  const filtered = q
    ? combined.filter(
        (item) =>
          item.action.toLowerCase().includes(q) ||
          item.context.toLowerCase().includes(q) ||
          item.branchName.toLowerCase().includes(q) ||
          item.actorName.toLowerCase().includes(q),
      )
    : combined;

  const safePage = Math.max(1, filters?.page ?? 1);
  const safePageSize = Math.min(Math.max(1, filters?.pageSize ?? 20), 100);
  const start = (safePage - 1) * safePageSize;

  return {
    activities: filtered.slice(start, start + safePageSize),
    branches,
    pagination: {
      page: safePage,
      pageSize: safePageSize,
      total: filtered.length,
      totalPages: Math.max(1, Math.ceil(filtered.length / safePageSize)),
    },
  };
}
