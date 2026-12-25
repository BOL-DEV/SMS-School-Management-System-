import type { Prisma } from "@bolxolve/database";
import { getPrismaClient } from "@bolxolve/database";
import { ApiHttpError } from "../middleware/error-handler.js";
import { ERROR_CODES } from "@bolxolve/contracts";

const USERNAME_PATTERN = /^[a-z0-9._-]+$/;

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase();
}

export async function checkUsernameAvailability(
  rawUsername: string,
  excludeAccountId?: string,
): Promise<{
  username: string;
  valid: boolean;
  available: boolean;
  reason?: string;
}> {
  const normalized = normalizeUsername(rawUsername);
  if (normalized.length < 3 || normalized.length > 80) {
    return {
      username: normalized,
      valid: false,
      available: false,
      reason: "Username must be 3–80 characters",
    };
  }
  if (!USERNAME_PATTERN.test(normalized)) {
    return {
      username: normalized,
      valid: false,
      available: false,
      reason: "Use lowercase letters, numbers, dots, underscores, or hyphens only",
    };
  }
  const prisma = getPrismaClient();
  const existing = await prisma.userAccount.findFirst({
    where: {
      username: normalized,
      ...(excludeAccountId ? { NOT: { id: excludeAccountId } } : {}),
    },
    select: { id: true },
  });
  return existing
    ? {
        username: normalized,
        valid: true,
        available: false,
        reason: "Username is already taken",
      }
    : {
        username: normalized,
        valid: true,
        available: true,
      };
}

export async function assertUniqueAccountEmail(
  tx: Prisma.TransactionClient,
  rawEmail: string | null | undefined,
  excludeAccountId?: string,
): Promise<string | null> {
  const normalized = rawEmail?.trim().toLowerCase() ?? "";
  if (!normalized) {
    return null;
  }
  const existing = await tx.userAccount.findFirst({
    where: {
      email: { equals: normalized, mode: "insensitive" },
      ...(excludeAccountId ? { NOT: { id: excludeAccountId } } : {}),
    },
    select: { id: true },
  });
  if (existing) {
    throw new ApiHttpError(
      409,
      ERROR_CODES.CONFLICT,
      "Email address is already in use by another account",
    );
  }
  return normalized;
}

export function sanitizeUsernameBase(fullName: string): string {
  const tokens = fullName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  const joined =
    tokens.length >= 2 ? `${tokens[0]}${tokens[tokens.length - 1]}` : (tokens[0] ?? "user");
  const trimmed = joined.slice(0, 64).replace(/^[._-]+|[._-]+$/g, "");
  return trimmed.length >= 3 ? trimmed : `user${trimmed || "account"}`;
}

export async function allocateUniqueUsername(
  tx: Prisma.TransactionClient,
  fullName: string,
  explicitUsername?: string,
): Promise<string> {
  if (explicitUsername) {
    const normalized = normalizeUsername(explicitUsername);
    if (normalized.length < 3 || normalized.length > 80 || !USERNAME_PATTERN.test(normalized)) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "Username must be 3-80 lowercase letters, digits, dots, underscores, or hyphens",
      );
    }
    const existing = await tx.userAccount.findFirst({
      where: { username: normalized },
      select: { id: true },
    });
    if (existing) {
      throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "Username is already in use");
    }
    return normalized;
  }

  const base = sanitizeUsernameBase(fullName);
  const existingBase = await tx.userAccount.findFirst({
    where: { username: base },
    select: { id: true },
  });
  if (!existingBase) {
    return base;
  }

  for (let suffix = 2; suffix <= 9999; suffix += 1) {
    const candidate = `${base.slice(0, 72)}${suffix}`;
    const collision = await tx.userAccount.findFirst({
      where: { username: candidate },
      select: { id: true },
    });
    if (!collision) {
      return candidate;
    }
  }

  throw new ApiHttpError(
    409,
    ERROR_CODES.CONFLICT,
    "Unable to allocate unique username automatically",
  );
}
