import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AuthAccountDto,
  type CreateOrganizationDto,
  type TenantHostContextDto,
  type UpdateOrganizationDto,
  type UploadImageAssetDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { hashPassword } from "../../security/password.js";
import { assertOrganizationAccess } from "../../security/tenant-guard.js";
import {
  allocateUniqueUsername,
  assertUniqueAccountEmail,
} from "../../security/username.js";
import { storeMediaImage } from "../_shared/media-storage.js";
import {
  assignPermissionsToRole,
  ORGANIZATION_OWNER_DEFAULT_PERMISSIONS,
} from "../access-control/role-defaults.js";
import { recordPlatformAudit } from "../platform/audit.service.js";

const RESERVED_PLATFORM_SLUGS = new Set(["app", "www", "api", "admin", "platform"]);

export async function resolveTenantContextByHost(
  rawHost: string,
): Promise<TenantHostContextDto> {
  const hostname = rawHost.split(":")[0]?.trim().toLowerCase() || "localhost";
  const prisma = getPrismaClient();

  const configRow = await prisma.platformConfig.findFirst({
    select: {
      platformName: true,
      platformBaseDomain: true,
      supportEmail: true,
      defaultCurrencyCode: true,
    },
  });
  const platformName = configRow?.platformName?.trim() || "Elimstac";
  const defaultCurrency = configRow?.defaultCurrencyCode?.trim() || "NGN";
  const baseDomain = (
    configRow?.platformBaseDomain ||
    process.env.PLATFORM_BASE_DOMAIN ||
    ""
  )
    .trim()
    .toLowerCase();

  const buildOrgLocationLabel = (
    profile: {
      streetAddress: string | null;
      city: string | null;
      stateOrRegion: string | null;
    } | null,
  ): string | null => {
    if (!profile) return null;
    const parts = [profile.city, profile.stateOrRegion].filter(
      (v): v is string => Boolean(v && v.trim()),
    );
    if (parts.length > 0) return parts.join(", ");
    return profile.streetAddress?.trim() || null;
  };

  const toPortalLayout = (
    val: string | null | undefined,
  ): "SPLIT_SHOWCASE" | "MINIMAL_PORTAL" => {
    if (val === "MINIMAL_PORTAL" || val === "CLASSIC_ACADEMIC") return "MINIMAL_PORTAL";
    return "SPLIT_SHOWCASE";
  };

  const customDomain = await prisma.organizationDomain.findFirst({
    where: {
      hostname,
      status: "ACTIVE",
      organization: { status: { in: ["SETUP", "ACTIVE"] } },
      OR: [{ branchId: null }, { branch: { status: "ACTIVE" } }],
    },
    include: {
      organization: {
        select: {
          id: true,
          slug: true,
          name: true,
          logoUrl: true,
          portalLayout: true,
          portalHeadline: true,
          portalDescription: true,
          portalAccentColor: true,
          billingProfile: {
            select: {
              billingEmail: true,
              billingPhone: true,
              streetAddress: true,
              city: true,
              stateOrRegion: true,
            },
          },
        },
      },
      branch: {
        select: { id: true, slug: true, name: true, address: true, phoneNumber: true },
      },
    },
  });

  if (customDomain) {
    return {
      hostname,
      mode: customDomain.branch ? "BRANCH" : "ORGANIZATION",
      platformName,
      ...(baseDomain ? { platformBaseDomain: baseDomain } : {}),
      organizationId: customDomain.organization.id,
      organizationSlug: customDomain.organization.slug,
      organizationName: customDomain.organization.name,
      organizationLogoUrl: customDomain.organization.logoUrl ?? null,
      portalLayout: toPortalLayout(customDomain.organization.portalLayout),
      portalHeadline: customDomain.organization.portalHeadline ?? null,
      portalDescription: customDomain.organization.portalDescription ?? null,
      portalAccentColor: customDomain.organization.portalAccentColor ?? null,
      contactEmail: customDomain.organization.billingProfile?.billingEmail ?? null,
      contactPhone:
        customDomain.branch?.phoneNumber ??
        customDomain.organization.billingProfile?.billingPhone ??
        null,
      locationLabel:
        customDomain.branch?.address?.trim() ||
        buildOrgLocationLabel(customDomain.organization.billingProfile),
      branchId: customDomain.branch?.id ?? null,
      branchSlug: customDomain.branch?.slug ?? null,
      branchName: customDomain.branch?.name ?? null,
    };
  }

  if (baseDomain && hostname.endsWith(`.${baseDomain}`)) {
    const sub = hostname.slice(0, -(`.${baseDomain}`).length);
    if (sub && !sub.includes(".") && !RESERVED_PLATFORM_SLUGS.has(sub)) {
      const org = await prisma.schoolOrganization.findFirst({
        where: { slug: sub, status: { in: ["SETUP", "ACTIVE"] } },
        select: {
          id: true,
          slug: true,
          name: true,
          logoUrl: true,
          portalLayout: true,
          portalHeadline: true,
          portalDescription: true,
          portalAccentColor: true,
          billingProfile: {
            select: {
              billingEmail: true,
              billingPhone: true,
              streetAddress: true,
              city: true,
              stateOrRegion: true,
            },
          },
        },
      });
      if (org) {
        return {
          hostname,
          mode: "ORGANIZATION",
          platformName,
          ...(baseDomain ? { platformBaseDomain: baseDomain } : {}),
          organizationId: org.id,
          organizationSlug: org.slug,
          organizationName: org.name,
          organizationLogoUrl: org.logoUrl ?? null,
          portalLayout: toPortalLayout(org.portalLayout),
          portalHeadline: org.portalHeadline ?? null,
          portalDescription: org.portalDescription ?? null,
          portalAccentColor: org.portalAccentColor ?? null,
          contactEmail: org.billingProfile?.billingEmail ?? null,
          contactPhone: org.billingProfile?.billingPhone ?? null,
          locationLabel: buildOrgLocationLabel(org.billingProfile),
          branchId: null,
          branchSlug: null,
          branchName: null,
        };
      }
    }
  }

  const now = new Date();
  const activeStandardRate = await prisma.platformPricingRate.findFirst({
    where: {
      currencyCode: defaultCurrency,
      status: "ACTIVE",
      effectiveFrom: { lte: now },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }],
    },
    orderBy: { effectiveFrom: "desc" },
    select: { unitAmountMinor: true, currencyCode: true },
  });

  return {
    hostname,
    mode: "PLATFORM",
    platformName,
    ...(baseDomain ? { platformBaseDomain: baseDomain } : {}),
    contactEmail: configRow?.supportEmail?.trim() || null,
    standardPriceMinor: activeStandardRate ? Number(activeStandardRate.unitAmountMinor) : null,
    standardCurrencyCode: activeStandardRate?.currencyCode ?? defaultCurrency,
    organizationId: null,
    organizationSlug: null,
    organizationName: null,
    organizationLogoUrl: null,
    branchId: null,
    branchSlug: null,
    branchName: null,
  };
}

export async function assertAccountMatchesHostContext(
  account: {
    scopeType: string;
    organizationId: string | null;
    branchId: string | null;
    branch?: { organization: { id: string } } | null;
  },
  rawHost?: string,
): Promise<TenantHostContextDto | null> {
  const trimmed = rawHost?.trim();
  if (!trimmed) {
    return null;
  }

  const hostContext = await resolveTenantContextByHost(trimmed);
  if (!hostContext.organizationId) {
    return hostContext;
  }

  const accountOrgId =
    account.scopeType === "ORGANIZATION"
      ? account.organizationId
      : account.scopeType === "BRANCH"
        ? (account.branch?.organization.id ?? account.organizationId)
        : null;

  if (account.scopeType === "PLATFORM" || accountOrgId !== hostContext.organizationId) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      `This domain is wired to ${hostContext.organizationName ?? "another school"}. Access for other schools or platform accounts is restricted here.`,
    );
  }

  if (
    hostContext.branchId &&
    account.scopeType === "BRANCH" &&
    account.branchId !== hostContext.branchId
  ) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      `This domain is wired to ${hostContext.branchName ?? "a different campus branch"}. Access is restricted to accounts in that branch.`,
    );
  }

  return hostContext;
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
              role: {
                select: {
                  id: true,
                  name: true,
                  scopeType: true,
                  rolePermissions: {
                    include: { permission: { select: { key: true } } },
                  },
                },
              },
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

  const ownerPasswordHash = input.ownerAccount
    ? await hashPassword(input.ownerAccount.password)
    : null;

  const result = await prisma.$transaction(
    async (tx) => {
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
      if (input.ownerAccount && ownerPasswordHash) {
        const username = await allocateUniqueUsername(
          tx,
          input.ownerAccount.fullName,
          input.ownerAccount.username,
        );
        const ownerEmail = await assertUniqueAccountEmail(tx, input.ownerAccount.email);
        const created = await tx.userAccount.create({
          data: {
            username,
            fullName: input.ownerAccount.fullName,
            email: ownerEmail,
            phoneNumber: input.ownerAccount.phoneNumber ?? null,
            passwordHash: ownerPasswordHash,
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
    },
    { maxWait: 10_000, timeout: 20_000 },
  );

  await recordPlatformAudit({
    actorAccountId: actor?.id ?? null,
    actorUsername: actor?.username ?? null,
    organizationId: result.organization.id,
    actionType: "ORG_CREATED",
    severity: "INFO",
    targetType: "SCHOOL_ORGANIZATION",
    targetId: result.organization.id,
    summary: `Onboarded school organization "${result.organization.name}" (${result.organization.slug}) with status ${result.organization.status}${result.ownerAccount ? ` and owner ${result.ownerAccount.username}` : ""}`,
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
  const hasContactUpdates =
    input.contactEmail !== undefined ||
    input.contactPhone !== undefined ||
    input.streetAddress !== undefined ||
    input.city !== undefined ||
    input.stateOrRegion !== undefined;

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

    const updatedOrg = await tx.schoolOrganization.update({
      where: { id: orgId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.slug !== undefined ? { slug: input.slug } : {}),
        ...(input.country !== undefined ? { country: input.country } : {}),
        ...(input.timezone !== undefined ? { timezone: input.timezone } : {}),
        ...(input.logoUrl !== undefined ? { logoUrl: input.logoUrl } : {}),
        ...(input.portalLayout !== undefined ? { portalLayout: input.portalLayout } : {}),
        ...(input.portalHeadline !== undefined ? { portalHeadline: input.portalHeadline } : {}),
        ...(input.portalDescription !== undefined
          ? { portalDescription: input.portalDescription }
          : {}),
        ...(input.portalAccentColor !== undefined
          ? { portalAccentColor: input.portalAccentColor }
          : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      },
      include: { billingProfile: true },
    });

    if (hasContactUpdates) {
      await tx.organizationBillingProfile.upsert({
        where: { organizationId: orgId },
        update: {
          ...(input.name !== undefined ? { billingName: input.name } : {}),
          ...(input.contactEmail !== undefined ? { billingEmail: input.contactEmail } : {}),
          ...(input.contactPhone !== undefined ? { billingPhone: input.contactPhone } : {}),
          ...(input.streetAddress !== undefined ? { streetAddress: input.streetAddress } : {}),
          ...(input.city !== undefined ? { city: input.city } : {}),
          ...(input.stateOrRegion !== undefined ? { stateOrRegion: input.stateOrRegion } : {}),
        },
        create: {
          organizationId: orgId,
          billingName: input.name ?? existing.name,
          billingEmail: input.contactEmail ?? null,
          billingPhone: input.contactPhone ?? null,
          streetAddress: input.streetAddress ?? null,
          city: input.city ?? null,
          stateOrRegion: input.stateOrRegion ?? null,
          countryCode: "NG",
        },
      });
    }

    return tx.schoolOrganization.findUniqueOrThrow({
      where: { id: orgId },
      include: { billingProfile: true },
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

export async function uploadOrganizationLogo(
  actor: AuthAccountDto,
  idOrSlug: string,
  input: UploadImageAssetDto,
) {
  const orgId = await resolveOrganizationId(actor, idOrSlug);
  assertOrganizationAccess(actor, orgId);
  const logoUrl = await storeMediaImage("logos", orgId, input);
  const organization = await updateOrganization(actor, orgId, { logoUrl });
  return { organization, logoUrl };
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
            role: {
              select: {
                id: true,
                name: true,
                scopeType: true,
                rolePermissions: {
                  include: { permission: { select: { key: true } } },
                },
              },
            },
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
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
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
            academicSession: { select: { id: true, name: true, status: true } },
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
                academicSession: { select: { id: true, name: true, status: true } },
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
          include: {
            academicSession: { select: { id: true, name: true, status: true } },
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
            role: {
              select: {
                id: true,
                name: true,
                scopeType: true,
                rolePermissions: {
                  include: { permission: { select: { key: true } } },
                },
              },
            },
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
  const termSessionMap = new Map<string, string>();
  for (const s of academicSessions) {
    for (const t of s.terms) {
      termMap.set(t.id, `${s.name} · ${t.name}`);
      termSessionMap.set(t.id, s.id);
    }
  }

  const resultManagementOverview = resultSheets.map((r) => ({
    academicSessionId: termSessionMap.get(r.academicTermId) ?? null,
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

export async function getOrganizationOwnerOverview(actor: AuthAccountDto, idOrSlug: string) {
  const orgId = await resolveOrganizationId(actor, idOrSlug);
  assertOrganizationAccess(actor, orgId);
  const prisma = getPrismaClient();

  const [org, orgAdminAccountsCount, branches, resultCounts, activityFeed] = await Promise.all([
    prisma.schoolOrganization.findUnique({
      where: { id: orgId },
      include: { billingProfile: true },
    }),
    prisma.userAccount.count({
      where: { scopeType: "ORGANIZATION", organizationId: orgId },
    }),
    prisma.branch.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: "asc" },
      include: {
        branchSettings: true,
        _count: {
          select: {
            students: true,
            teacherProfiles: true,
            schoolClasses: true,
          },
        },
        academicSessions: {
          orderBy: { startDate: "desc" },
          include: {
            terms: {
              orderBy: { sequenceNumber: "desc" },
            },
          },
        },
        userAccounts: {
          where: {
            scopeType: "BRANCH",
            studentPortalAccount: null,
          },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            fullName: true,
            username: true,
            email: true,
            phoneNumber: true,
            status: true,
            createdAt: true,
            teacherProfile: { select: { id: true } },
            accountRoles: {
              include: {
                role: {
                  select: {
                    name: true,
                    _count: { select: { rolePermissions: true } },
                  },
                },
              },
            },
          },
        },
      },
    }),
    prisma.resultSheet.groupBy({
      by: ["branchId", "academicTermId", "status"],
      where: { branch: { organizationId: orgId } },
      _count: { _all: true },
    }),
    getOrganizationBranchActivity(actor, orgId, { page: 1, pageSize: 8 }),
  ]);

  if (!org) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "School organization not found");
  }

  let totalStudents = 0;
  let totalBranchStaff = 0;
  let activeBranches = 0;
  let suspendedBranches = 0;
  let branchesNeedingAttention = 0;
  let activeSessionsCount = 0;
  let publishedResultBranchesCount = 0;

  const branchSummaries = branches.map((b) => {
    totalStudents += b._count.students;
    totalBranchStaff += b.userAccounts.length;
    if (b.status === "ACTIVE") activeBranches += 1;
    if (b.status === "SUSPENDED" || b.status === "ARCHIVED") suspendedBranches += 1;

    const signatoryId = b.branchSettings?.principalSignatoryAccountId ?? null;
    const permissionScore = (u: (typeof b.userAccounts)[number]) =>
      u.accountRoles.reduce((sum, ar) => sum + ar.role._count.rolePermissions, 0);

    const nonTeachingAdmins = b.userAccounts
      .filter((u) => !u.teacherProfile)
      .sort((a, z) => {
        if (a.status !== z.status) return a.status === "ACTIVE" ? -1 : 1;
        const scoreDiff = permissionScore(z) - permissionScore(a);
        if (scoreDiff !== 0) return scoreDiff;
        return a.createdAt.getTime() - z.createdAt.getTime();
      });

    const branchHeadAccount =
      (signatoryId
        ? b.userAccounts.find((u) => u.id === signatoryId && !u.teacherProfile)
        : undefined) ??
      nonTeachingAdmins[0] ??
      null;

    const currentSession =
      b.academicSessions.find((s) => s.status === "ACTIVE") ?? b.academicSessions[0] ?? null;
    const currentTerm = currentSession
      ? currentSession.terms.find((t) => t.status === "ACTIVE") ?? currentSession.terms[0] ?? null
      : null;

    if (currentSession?.status === "ACTIVE") {
      activeSessionsCount += 1;
    }

    const termSheets = currentTerm
      ? resultCounts.filter((r) => r.branchId === b.id && r.academicTermId === currentTerm.id)
      : [];

    let totalSheets = 0;
    let publishedSheets = 0;
    let approvedSheets = 0;
    let submittedSheets = 0;
    let draftSheets = 0;

    for (const row of termSheets) {
      totalSheets += row._count._all;
      if (row.status === "PUBLISHED") {
        publishedSheets += row._count._all;
      } else if (row.status === "APPROVED") {
        approvedSheets += row._count._all;
      } else if (row.status === "SUBMITTED" || row.status === "UNDER_BRANCH_REVIEW") {
        submittedSheets += row._count._all;
      } else {
        draftSheets += row._count._all;
      }
    }

    const progressPercent =
      totalSheets > 0 ? Math.round((publishedSheets / totalSheets) * 100) : 0;

    let academicStatusLabel:
      | "Published"
      | "Awaiting Review"
      | "In Progress"
      | "Not Started"
      | "No Active Term" = "Not Started";
    if (!currentTerm) {
      academicStatusLabel = "No Active Term";
    } else if (totalSheets > 0 && publishedSheets === totalSheets) {
      academicStatusLabel = "Published";
      publishedResultBranchesCount += 1;
    } else if (submittedSheets > 0 || approvedSheets > 0) {
      academicStatusLabel = "Awaiting Review";
    } else if (totalSheets > 0) {
      academicStatusLabel = "In Progress";
    }

    const attentionReasons: string[] = [];
    if (b.status !== "ACTIVE") {
      attentionReasons.push(`Branch status is ${b.status}`);
    }
    if (!b.branchSettings) {
      attentionReasons.push("Branch result policy not configured");
    }
    if (!currentTerm) {
      attentionReasons.push("No active academic term configured");
    }
    if (submittedSheets > 0 || approvedSheets > 0) {
      attentionReasons.push(
        `${submittedSheets + approvedSheets} result sheet(s) awaiting review or publication`,
      );
    }

    const needsAttention = attentionReasons.length > 0;
    if (needsAttention) branchesNeedingAttention += 1;

    return {
      id: b.id,
      name: b.name,
      code: b.code,
      slug: b.slug,
      address: b.address,
      phoneNumber: b.phoneNumber,
      status: b.status,
      createdAt: b.createdAt,
      branchSettings: b.branchSettings,
      studentCount: b._count.students,
      teacherCount: b._count.teacherProfiles,
      staffCount: b.userAccounts.length,
      classCount: b._count.schoolClasses,
      branchHead: branchHeadAccount
        ? {
            id: branchHeadAccount.id,
            fullName: branchHeadAccount.fullName,
            username: branchHeadAccount.username,
            email: branchHeadAccount.email,
            phoneNumber: branchHeadAccount.phoneNumber,
            roleName:
              branchHeadAccount.accountRoles.map((ar) => ar.role.name).join(", ") || null,
          }
        : null,
      currentSession: currentSession
        ? { id: currentSession.id, name: currentSession.name, status: currentSession.status }
        : null,
      currentTerm: currentTerm
        ? {
            id: currentTerm.id,
            name: currentTerm.name,
            sequenceNumber: currentTerm.sequenceNumber,
            status: currentTerm.status,
          }
        : null,
      resultProgress: {
        totalSheets,
        publishedSheets,
        approvedSheets,
        submittedSheets,
        draftSheets,
        progressPercent,
        statusLabel: academicStatusLabel,
      },
      needsAttention,
      attentionReasons,
    };
  });

  const attentionItems = branchSummaries.flatMap((b) => {
    const items: Array<{
      id: string;
      title: string;
      subtitle: string;
      badge: string;
      tone: "warning" | "info" | "error";
      href: string;
      actionLabel: string;
    }> = [];

    if (b.resultProgress.submittedSheets + b.resultProgress.approvedSheets > 0) {
      const pendingCount = b.resultProgress.submittedSheets + b.resultProgress.approvedSheets;
      items.push({
        id: `results-${b.id}`,
        title: `Results awaiting approval or publication — ${b.name}`,
        subtitle: `${pendingCount} result sheet(s) in ${b.currentSession?.name ?? "current session"} · ${b.currentTerm?.name ?? "current term"}`,
        badge: "Approval required",
        tone: "warning",
        href: `/org/branches/${b.slug}`,
        actionLabel: "Open Branch",
      });
    } else if (!b.currentTerm && b.status === "ACTIVE") {
      items.push({
        id: `term-${b.id}`,
        title: `No active academic term — ${b.name}`,
        subtitle: "Branch needs an active academic session and term for enrollment and result entry.",
        badge: "Setup needed",
        tone: "info",
        href: `/org/branches/${b.slug}`,
        actionLabel: "Open Branch",
      });
    }

    if (b.status !== "ACTIVE") {
      items.push({
        id: `status-${b.id}`,
        title: `Branch ${b.status.toLowerCase()} — ${b.name}`,
        subtitle: `Branch access is currently ${b.status.toLowerCase()} (${b.code}).`,
        badge: b.status,
        tone: "error",
        href: `/org/branches/${b.slug}`,
        actionLabel: "Inspect Branch",
      });
    }

    return items;
  });

  return {
    organization: org,
    metrics: {
      totalStudents,
      totalBranches: branches.length,
      activeBranches,
      suspendedBranches,
      totalStaff: orgAdminAccountsCount + totalBranchStaff,
      branchesNeedingAttention,
      activeSessionsCount,
      publishedResultBranchesCount,
    },
    branches: branchSummaries,
    attentionItems,
    recentActivity: activityFeed.activities,
  };
}
