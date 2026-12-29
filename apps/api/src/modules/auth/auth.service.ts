import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AuthAccountDto,
  type ChangePasswordRequestDto,
  type LoginRequestDto,
  type LoginResponseDto,
  type UpdateOwnProfileDto,
  type UploadImageAssetDto,
} from "@bolxolve/contracts";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { hydrateAuthAccountDto } from "../../middleware/auth.js";
import { storeMediaImage } from "../_shared/media-storage.js";
import { SESSION_TTL_MS } from "../../security/cookies.js";
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from "../../security/password.js";
import { loginRateLimiter } from "../../security/rate-limit.js";
import {
  assertUniqueAccountEmail,
  normalizeUsername,
} from "../../security/username.js";
import { recordPlatformAudit } from "../platform/audit.service.js";
import { resolveTenantContextByHost } from "../organizations/organizations.service.js";

const LOGIN_RATE_LIMIT = 15;
const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;

export interface IssuedSessionResult {
  response: LoginResponseDto;
  sessionToken: string;
  csrfToken: string;
  expiresAt: Date;
}

const AUTH_ACCOUNT_INCLUDE = {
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
  studentPortalAccount: {
    select: {
      student: { select: { status: true, suspensionReason: true } },
    },
  },
} as const;

export async function loginWithPassword(
  input: LoginRequestDto,
  clientIp: string,
  hostHeader?: string,
): Promise<IssuedSessionResult> {
  const rawIdentifier = input.username.trim();
  const username = normalizeUsername(rawIdentifier);
  const rateKey = `${clientIp}:${username}`;
  loginRateLimiter.assertAllowed(rateKey, LOGIN_RATE_LIMIT, LOGIN_RATE_WINDOW_MS);

  const prisma = getPrismaClient();
  const hostContext =
    hostHeader && hostHeader.trim()
      ? await resolveTenantContextByHost(hostHeader)
      : null;

  let account = await prisma.userAccount.findUnique({
    where: { username },
    include: AUTH_ACCOUNT_INCLUDE,
  });

  if (!account && rawIdentifier.includes("@")) {
    const emailMatches = await prisma.userAccount.findMany({
      where: { email: { equals: rawIdentifier.toLowerCase(), mode: "insensitive" } },
      include: AUTH_ACCOUNT_INCLUDE,
      take: 2,
    });
    if (emailMatches.length === 1) {
      account = emailMatches[0] ?? null;
    } else if (emailMatches.length > 1) {
      throw new ApiHttpError(
        401,
        ERROR_CODES.UNAUTHORIZED,
        "Multiple accounts share this email address. Please sign in using your username.",
      );
    }
  }

  if (!account) {
    const admissionMatches = await prisma.student.findMany({
      where: {
        admissionNumber: { equals: rawIdentifier, mode: "insensitive" },
        portalAccount: { is: { deactivatedAt: null } },
        ...(hostContext?.branchId
          ? { branchId: hostContext.branchId }
          : hostContext?.organizationId
            ? { branch: { organizationId: hostContext.organizationId } }
            : {}),
      },
      select: {
        portalAccount: {
          select: { accountId: true },
        },
      },
      take: 2,
    });
    if (admissionMatches.length === 1 && admissionMatches[0]?.portalAccount) {
      account = await prisma.userAccount.findUnique({
        where: { id: admissionMatches[0].portalAccount.accountId },
        include: AUTH_ACCOUNT_INCLUDE,
      });
    } else if (admissionMatches.length > 1) {
      throw new ApiHttpError(
        401,
        ERROR_CODES.UNAUTHORIZED,
        "Multiple students share this admission number. Please sign in using your prefixed admission ID or username.",
      );
    }
  }

  if (!account) {
    await recordPlatformAudit({
      actorUsername: username,
      actionType: "AUTH_LOGIN_FAILED",
      severity: "WARNING",
      summary: `Failed sign-in attempt for unknown username "${username}"`,
      ipAddress: clientIp,
    });
    throw new ApiHttpError(401, ERROR_CODES.UNAUTHORIZED, "Invalid username or password");
  }

  const valid = await verifyPassword(input.password, account.passwordHash);
  if (!valid) {
    await recordPlatformAudit({
      actorAccountId: account.id,
      actorUsername: account.username,
      organizationId: account.organizationId ?? account.branch?.organization.id ?? null,
      branchId: account.branchId ?? null,
      actionType: "AUTH_LOGIN_FAILED",
      severity: "WARNING",
      summary: `Invalid password provided for "${account.username}"`,
      ipAddress: clientIp,
    });
    throw new ApiHttpError(401, ERROR_CODES.UNAUTHORIZED, "Invalid username or password");
  }

  if (
    account.status === "SUSPENDED" ||
    account.status === "LOCKED" ||
    account.studentPortalAccount?.student?.status === "SUSPENDED"
  ) {
    const blockedState =
      account.studentPortalAccount?.student?.status === "SUSPENDED" ? "SUSPENDED" : account.status;
    const suspensionReason =
      account.studentPortalAccount?.student?.status === "SUSPENDED"
        ? account.studentPortalAccount.student.suspensionReason?.trim() || null
        : null;
    await recordPlatformAudit({
      actorAccountId: account.id,
      actorUsername: account.username,
      organizationId: account.organizationId ?? account.branch?.organization.id ?? null,
      branchId: account.branchId ?? null,
      actionType: "AUTH_LOGIN_BLOCKED",
      severity: "WARNING",
      summary: `Blocked sign-in for ${blockedState.toLowerCase()} account "${account.username}"`,
      ipAddress: clientIp,
    });
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      suspensionReason
        ? `Account is ${blockedState.toLowerCase()}. Reason: ${suspensionReason}. Contact your school administrator.`
        : `Account is ${blockedState.toLowerCase()}. Contact your school administrator.`,
    );
  }

  if (
    account.scopeType === "ORGANIZATION" &&
    (account.organization?.status === "SUSPENDED" || account.organization?.status === "ARCHIVED")
  ) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.SUBSCRIPTION_SUSPENDED,
      `School organization access is ${account.organization.status.toLowerCase()}.`,
    );
  }

  if (account.scopeType === "BRANCH") {
    if (account.branch?.status !== "ACTIVE") {
      throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Branch account access is inactive.");
    }
    if (
      account.branch.organization.status === "SUSPENDED" ||
      account.branch.organization.status === "ARCHIVED"
    ) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.SUBSCRIPTION_SUSPENDED,
        `School organization access is ${account.branch.organization.status.toLowerCase()}.`,
      );
    }
  }

  if (hostContext?.organizationId) {
    const accountOrgId =
      account.scopeType === "ORGANIZATION"
        ? account.organizationId
        : account.scopeType === "BRANCH"
          ? (account.branch?.organization.id ?? account.organizationId)
          : null;

    if (account.scopeType === "PLATFORM" || accountOrgId !== hostContext.organizationId) {
      await recordPlatformAudit({
        actorAccountId: account.id,
        actorUsername: account.username,
        organizationId: accountOrgId,
        branchId: account.branchId ?? null,
        actionType: "AUTH_LOGIN_BLOCKED",
        severity: "WARNING",
        summary: `Blocked cross-tenant sign-in on host "${hostContext.hostname}" for "${account.username}"`,
        ipAddress: clientIp,
      });
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        `This portal is dedicated to ${hostContext.organizationName ?? "another school"}. Sign in via your authorized school or platform portal URL.`,
      );
    }

    if (
      hostContext.branchId &&
      account.scopeType === "BRANCH" &&
      account.branchId !== hostContext.branchId
    ) {
      await recordPlatformAudit({
        actorAccountId: account.id,
        actorUsername: account.username,
        organizationId: accountOrgId,
        branchId: account.branchId ?? null,
        actionType: "AUTH_LOGIN_BLOCKED",
        severity: "WARNING",
        summary: `Blocked cross-branch sign-in on host "${hostContext.hostname}" for "${account.username}"`,
        ipAddress: clientIp,
      });
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        `This portal is dedicated to ${hostContext.branchName ?? "a different campus branch"}. Sign in via your assigned branch portal URL.`,
      );
    }
  }

  loginRateLimiter.reset(rateKey);

  const sessionToken = generateOpaqueToken();
  const csrfToken = generateOpaqueToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const now = new Date();

  const updatedAccount = await prisma.$transaction(async (tx) => {
    await tx.authSession.create({
      data: {
        accountId: account.id,
        refreshTokenHash: sha256Hex(sessionToken),
        deviceLabel: input.deviceLabel ?? null,
        lastUsedAt: now,
        expiresAt,
      },
    });

    return tx.userAccount.update({
      where: { id: account.id },
      data: { lastLoginAt: now },
      include: AUTH_ACCOUNT_INCLUDE,
    });
  });

  const dto = await hydrateAuthAccountDto(updatedAccount);
  return {
    response: {
      account: dto,
      csrfToken,
    },
    sessionToken,
    csrfToken,
    expiresAt,
  };
}

export async function changeOwnPassword(
  accountId: string,
  input: ChangePasswordRequestDto,
): Promise<IssuedSessionResult> {
  const prisma = getPrismaClient();
  const account = await prisma.userAccount.findUnique({
    where: { id: accountId },
    select: { id: true, passwordHash: true, status: true },
  });

  if (!account) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Account not found");
  }

  const currentValid = await verifyPassword(input.currentPassword, account.passwordHash);
  if (!currentValid) {
    throw new ApiHttpError(400, ERROR_CODES.VALIDATION_ERROR, "Current password is incorrect");
  }

  if (input.currentPassword === input.newPassword) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "New password must differ from your current password",
    );
  }

  const newHash = await hashPassword(input.newPassword);
  const sessionToken = generateOpaqueToken();
  const csrfToken = generateOpaqueToken();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const now = new Date();

  const updatedAccount = await prisma.$transaction(async (tx) => {
    await tx.authSession.updateMany({
      where: { accountId, revokedAt: null },
      data: { revokedAt: now },
    });

    await tx.authSession.create({
      data: {
        accountId,
        refreshTokenHash: sha256Hex(sessionToken),
        deviceLabel: "password-rotation",
        lastUsedAt: now,
        expiresAt,
      },
    });

    return tx.userAccount.update({
      where: { id: accountId },
      data: {
        passwordHash: newHash,
        status: account.status === "PENDING_ACTIVATION" ? "ACTIVE" : account.status,
      },
      include: AUTH_ACCOUNT_INCLUDE,
    });
  });

  const dto: AuthAccountDto = await hydrateAuthAccountDto(updatedAccount);
  return {
    response: {
      account: dto,
      csrfToken,
    },
    sessionToken,
    csrfToken,
    expiresAt,
  };
}

export async function updateOwnProfile(
  actor: AuthAccountDto,
  input: UpdateOwnProfileDto,
  ipAddress?: string,
): Promise<AuthAccountDto> {
  const prisma = getPrismaClient();
  const updated = await prisma.$transaction(async (tx) => {
    const nextEmail =
      input.email !== undefined
        ? await assertUniqueAccountEmail(tx, input.email, actor.id)
        : undefined;
    return tx.userAccount.update({
      where: { id: actor.id },
      data: {
        ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
        ...(nextEmail !== undefined ? { email: nextEmail } : {}),
        ...(input.phoneNumber !== undefined ? { phoneNumber: input.phoneNumber } : {}),
        ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
      },
      include: AUTH_ACCOUNT_INCLUDE,
    });
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: actor.organizationId ?? null,
    branchId: actor.branchId ?? null,
    actionType: "AUTH_PROFILE_UPDATED",
    severity: "INFO",
    targetType: "USER_ACCOUNT",
    targetId: actor.id,
    summary: `Updated profile details for ${actor.username}`,
    ipAddress,
  });

  return hydrateAuthAccountDto(updated);
}

export async function uploadOwnProfileAvatar(
  actor: AuthAccountDto,
  input: UploadImageAssetDto,
  ipAddress?: string,
): Promise<{ account: AuthAccountDto; avatarUrl: string }> {
  const avatarUrl = await storeMediaImage("avatars", actor.id, input);
  const account = await updateOwnProfile(actor, { avatarUrl }, ipAddress);
  return { account, avatarUrl };
}

export async function uploadOwnProfileSignature(
  actor: AuthAccountDto,
  input: UploadImageAssetDto,
  ipAddress?: string,
): Promise<{ account: AuthAccountDto; signatureUrl: string }> {
  if (!actor.canSignAsClassTeacher && !actor.canSignAsBranchHead) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only active Class Teachers or the designated Branch Report Signatory can manage a report signature.",
    );
  }

  const signatureUrl = await storeMediaImage("signatures", actor.id, input);
  const prisma = getPrismaClient();
  const updated = await prisma.userAccount.update({
    where: { id: actor.id },
    data: { signatureUrl },
    include: AUTH_ACCOUNT_INCLUDE,
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: actor.organizationId ?? null,
    branchId: actor.branchId ?? null,
    actionType: "AUTH_SIGNATURE_UPDATED",
    severity: "INFO",
    targetType: "USER_ACCOUNT",
    targetId: actor.id,
    summary: `Updated report card signature for ${actor.username}`,
    ipAddress,
  });

  const account = await hydrateAuthAccountDto(updated);
  return { account, signatureUrl };
}

export async function clearOwnProfileSignature(
  actor: AuthAccountDto,
  ipAddress?: string,
): Promise<{ account: AuthAccountDto }> {
  if (!actor.canSignAsClassTeacher && !actor.canSignAsBranchHead && !actor.signatureUrl) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Only active Class Teachers or the designated Branch Report Signatory can manage a report signature.",
    );
  }

  const prisma = getPrismaClient();
  const updated = await prisma.userAccount.update({
    where: { id: actor.id },
    data: { signatureUrl: null },
    include: AUTH_ACCOUNT_INCLUDE,
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: actor.organizationId ?? null,
    branchId: actor.branchId ?? null,
    actionType: "AUTH_SIGNATURE_CLEARED",
    severity: "INFO",
    targetType: "USER_ACCOUNT",
    targetId: actor.id,
    summary: `Cleared report card signature for ${actor.username}`,
    ipAddress,
  });

  return { account: await hydrateAuthAccountDto(updated) };
}

export async function revokeSingleSession(sessionId: string): Promise<void> {
  const prisma = getPrismaClient();
  await prisma.authSession.updateMany({
    where: { id: sessionId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllAccountSessions(accountId: string): Promise<void> {
  const prisma = getPrismaClient();
  await prisma.authSession.updateMany({
    where: { accountId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
