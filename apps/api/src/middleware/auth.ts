import type { NextFunction, Request, Response } from "express";
import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  PERMISSIONS,
  type AccountScopeDto,
  type AuthAccountDto,
  type PermissionKey,
} from "@bolxolve/contracts";
import type { RequestWithContext } from "./error-handler.js";
import { ApiHttpError } from "./error-handler.js";
import {
  CSRF_COOKIE_NAME,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
} from "../security/cookies.js";
import { safeEqualStrings, sha256Hex } from "../security/password.js";
import { extractEffectiveRequestHost } from "../security/host.js";
import { assertAccountMatchesHostContext } from "../modules/organizations/organizations.service.js";

export interface AuthSessionContext {
  sessionId: string;
  account: AuthAccountDto;
}

export interface AuthenticatedRequest extends RequestWithContext {
  auth?: AuthSessionContext;
}

const UNSAFE_HTTP_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function toAuthAccountDto(
  record: {
    id: string;
    username: string;
    fullName: string;
    email: string | null;
    phoneNumber: string | null;
    avatarUrl: string | null;
    signatureUrl?: string | null;
    scopeType: AccountScopeDto;
    organizationId: string | null;
    branchId: string | null;
    status: "PENDING_ACTIVATION" | "ACTIVE" | "SUSPENDED" | "LOCKED";
    lastLoginAt: Date | null;
    organization: {
      slug: string;
      name: string;
      logoUrl?: string | null;
      portalAccentColor?: string | null;
    } | null;
    branch: {
      slug: string;
      name: string;
      organization: {
        id: string;
        slug: string;
        name: string;
        logoUrl?: string | null;
        portalAccentColor?: string | null;
      };
    } | null;
    accountRoles: Array<{
      role: {
        name: string;
        rolePermissions: Array<{ permission: { key: string } }>;
      };
    }>;
  },
  branchFlags?: {
    branchActiveTermIsPromotion?: boolean | null;
    branchResultEntryMode?: "CLASS_TEACHER" | "SUBJECT_TEACHER" | null;
    branchAdmissionPrefix?: string | null;
    canSignAsClassTeacher?: boolean;
    canSignAsBranchHead?: boolean;
  } | boolean | null,
): AuthAccountDto {
  const roleNames = record.accountRoles.map((ar) => ar.role.name);
  const permissionSet = new Set<string>();
  for (const ar of record.accountRoles) {
    for (const rp of ar.role.rolePermissions) {
      permissionSet.add(rp.permission.key);
    }
  }
  const normalizedFlags =
    typeof branchFlags === "boolean" || branchFlags === null || branchFlags === undefined
      ? { branchActiveTermIsPromotion: branchFlags ?? null }
      : branchFlags;

  return {
    id: record.id,
    username: record.username,
    fullName: record.fullName,
    email: record.email,
    phoneNumber: record.phoneNumber,
    avatarUrl: record.avatarUrl,
    signatureUrl: record.signatureUrl ?? null,
    canSignAsClassTeacher: Boolean(normalizedFlags.canSignAsClassTeacher),
    canSignAsBranchHead: Boolean(normalizedFlags.canSignAsBranchHead),
    scopeType: record.scopeType,
    organizationId: record.organizationId ?? record.branch?.organization.id ?? null,
    organizationSlug: record.organization?.slug ?? record.branch?.organization.slug ?? null,
    organizationName: record.organization?.name ?? record.branch?.organization.name ?? null,
    organizationLogoUrl: record.organization?.logoUrl ?? record.branch?.organization.logoUrl ?? null,
    organizationAccentColor:
      record.organization?.portalAccentColor ??
      record.branch?.organization.portalAccentColor ??
      null,
    branchId: record.branchId,
    branchSlug: record.branch?.slug ?? null,
    branchName: record.branch?.name ?? null,
    branchActiveTermIsPromotion: normalizedFlags.branchActiveTermIsPromotion ?? null,
    branchResultEntryMode: normalizedFlags.branchResultEntryMode ?? null,
    branchAdmissionPrefix: normalizedFlags.branchAdmissionPrefix ?? null,
    status: record.status,
    lastLoginAt: record.lastLoginAt ? record.lastLoginAt.toISOString() : null,
    roles: roleNames,
    permissions: [...permissionSet].sort(),
  };
}

export async function hydrateAuthAccountDto(
  record: Parameters<typeof toAuthAccountDto>[0],
): Promise<AuthAccountDto> {
  let branchActiveTermIsPromotion: boolean | null = null;
  let branchResultEntryMode: "CLASS_TEACHER" | "SUBJECT_TEACHER" | null = null;
  let branchAdmissionPrefix: string | null = null;
  let canSignAsClassTeacher = false;
  let canSignAsBranchHead = false;

  if (record.scopeType === "BRANCH" && record.branchId) {
    const prisma = getPrismaClient();
    const permKeys = new Set(
      record.accountRoles.flatMap((ar) => ar.role.rolePermissions.map((rp) => rp.permission.key)),
    );
    const [activePromoTerm, activeClassTeacherAssignment, branchSettings] = await Promise.all([
      prisma.academicTerm.findFirst({
        where: {
          branchId: record.branchId,
          status: "ACTIVE",
          isPromotionTerm: true,
        },
        select: { id: true },
      }),
      prisma.classTeacherAssignment.findFirst({
        where: {
          branchId: record.branchId,
          status: "ACTIVE",
          academicSession: { status: "ACTIVE" },
          teacherProfile: { accountId: record.id },
        },
        select: { id: true },
      }),
      prisma.branchSettings.findUnique({
        where: { branchId: record.branchId },
        select: {
          principalSignatoryAccountId: true,
          resultEntryMode: true,
          admissionNumberPrefix: true,
        },
      }),
    ]);
    branchActiveTermIsPromotion = Boolean(activePromoTerm);
    branchResultEntryMode = branchSettings?.resultEntryMode ?? null;
    branchAdmissionPrefix = branchSettings?.admissionNumberPrefix ?? null;
    canSignAsClassTeacher = Boolean(activeClassTeacherAssignment);
    canSignAsBranchHead = Boolean(
      branchSettings?.principalSignatoryAccountId === record.id &&
        (permKeys.has(PERMISSIONS.REPORTS_SIGNATURE_MANAGE) ||
          permKeys.has(PERMISSIONS.REPORTS_PUBLISH)),
    );
  }

  return toAuthAccountDto(record, {
    branchActiveTermIsPromotion,
    branchResultEntryMode,
    branchAdmissionPrefix,
    canSignAsClassTeacher,
    canSignAsBranchHead,
  });
}

export async function authenticateSession(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const cookies = parseCookieHeader(req.header("cookie"));
    const sessionToken = cookies[SESSION_COOKIE_NAME];
    if (!sessionToken) {
      throw new ApiHttpError(401, ERROR_CODES.UNAUTHORIZED, "Authentication session is required");
    }

    const prisma = getPrismaClient();
    const tokenHash = sha256Hex(sessionToken);

    const session = await prisma.authSession.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: {
        account: {
          include: {
            organization: {
              select: { slug: true, name: true, status: true, logoUrl: true, portalAccentColor: true },
            },
            branch: {
              select: {
                slug: true,
                name: true,
                status: true,
                organization: {
                  select: {
                    id: true,
                    slug: true,
                    name: true,
                    status: true,
                    logoUrl: true,
                    portalAccentColor: true,
                  },
                },
              },
            },
            accountRoles: {
              include: {
                role: {
                  select: {
                    name: true,
                    rolePermissions: {
                      include: { permission: { select: { key: true } } },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!session || session.revokedAt !== null || session.expiresAt <= new Date()) {
      throw new ApiHttpError(401, ERROR_CODES.UNAUTHORIZED, "Session is invalid or expired");
    }

    const { account } = session;
    if (account.status === "SUSPENDED" || account.status === "LOCKED") {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        `Account is ${account.status.toLowerCase()} and cannot access the platform`,
      );
    }

    if (account.scopeType === "ORGANIZATION" && account.organization?.status === "SUSPENDED") {
      throw new ApiHttpError(
        403,
        ERROR_CODES.SUBSCRIPTION_SUSPENDED,
        "Your school organization is currently suspended",
      );
    }

    if (account.scopeType === "BRANCH") {
      if (account.branch?.status !== "ACTIVE") {
        throw new ApiHttpError(
          403,
          ERROR_CODES.FORBIDDEN,
          "Your school branch is inactive or archived",
        );
      }
      if (account.branch.organization.status === "SUSPENDED") {
        throw new ApiHttpError(
          403,
          ERROR_CODES.SUBSCRIPTION_SUSPENDED,
          "Your school organization is currently suspended",
        );
      }
    }

    await assertAccountMatchesHostContext(
      account,
      extractEffectiveRequestHost(req),
    );

    await prisma.authSession.update({
      where: { id: session.id },
      data: { lastUsedAt: new Date() },
    });

    (req as AuthenticatedRequest).auth = {
      sessionId: session.id,
      account: await hydrateAuthAccountDto(account),
    };

    next();
  } catch (error) {
    next(error);
  }
}

export function requireCsrf(req: Request, _res: Response, next: NextFunction): void {
  if (!UNSAFE_HTTP_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const cookies = parseCookieHeader(req.header("cookie"));
  const csrfCookie = cookies[CSRF_COOKIE_NAME];
  const csrfHeader = req.header("x-csrf-token");

  if (!csrfCookie || !csrfHeader || !safeEqualStrings(csrfCookie, csrfHeader)) {
    next(new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Missing or invalid CSRF token"));
    return;
  }

  next();
}

export function requireScope(...allowedScopes: AccountScopeDto[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const authReq = req as AuthenticatedRequest;
    if (!authReq.auth) {
      next(new ApiHttpError(401, ERROR_CODES.UNAUTHORIZED, "Authentication required"));
      return;
    }
    if (!allowedScopes.includes(authReq.auth.account.scopeType)) {
      next(
        new ApiHttpError(
          403,
          ERROR_CODES.FORBIDDEN,
          `This action requires ${allowedScopes.join(" or ")} scope`,
        ),
      );
      return;
    }
    next();
  };
}

export function requirePermission(...anyOfPermissions: PermissionKey[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const authReq = req as AuthenticatedRequest;
    if (!authReq.auth) {
      next(new ApiHttpError(401, ERROR_CODES.UNAUTHORIZED, "Authentication required"));
      return;
    }
    const owned = new Set(authReq.auth.account.permissions);
    const hasMatch = anyOfPermissions.some((perm) => owned.has(perm));
    if (!hasMatch) {
      next(
        new ApiHttpError(
          403,
          ERROR_CODES.FORBIDDEN,
          `Missing required permission (${anyOfPermissions.join(" or ")})`,
        ),
      );
      return;
    }
    next();
  };
}
