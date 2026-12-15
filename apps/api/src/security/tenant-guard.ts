import { getPrismaClient } from "@bolxolve/database";
import { ERROR_CODES } from "@bolxolve/contracts";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { ApiHttpError } from "../middleware/error-handler.js";

export function assertOrganizationAccess(
  account: AuthAccountDto,
  targetOrganizationId: string,
): void {
  if (account.scopeType === "PLATFORM") {
    return;
  }
  if (account.scopeType === "ORGANIZATION" && account.organizationId === targetOrganizationId) {
    return;
  }
  throw new ApiHttpError(
    403,
    ERROR_CODES.FORBIDDEN,
    "You do not have permission to access this organization",
  );
}

export function assertBranchAccess(
  account: AuthAccountDto,
  targetBranchId: string,
  branchOrganizationId: string,
): void {
  if (account.scopeType === "PLATFORM") {
    return;
  }
  if (account.scopeType === "ORGANIZATION" && account.organizationId === branchOrganizationId) {
    return;
  }
  if (account.scopeType === "BRANCH" && account.branchId === targetBranchId) {
    return;
  }
  throw new ApiHttpError(
    403,
    ERROR_CODES.FORBIDDEN,
    "You do not have permission to access this branch",
  );
}

export async function resolveOperationalBranchId(
  account: AuthAccountDto,
  requestedBranchId?: string,
): Promise<string> {
  if (account.scopeType === "BRANCH" && account.branchId) {
    if (requestedBranchId && requestedBranchId !== account.branchId) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Cannot access resources belonging to another branch",
      );
    }
    return account.branchId;
  }

  if (!requestedBranchId) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      "branchId is required for organization or platform scoped actors",
    );
  }

  const prisma = getPrismaClient();
  const branch = await prisma.branch.findUnique({
    where: { id: requestedBranchId },
    select: { id: true, organizationId: true },
  });
  if (!branch) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Branch not found");
  }

  assertBranchAccess(account, branch.id, branch.organizationId);
  return branch.id;
}

export function resolveCreateOrganizationId(
  account: AuthAccountDto,
  requestedOrgId?: string,
): string {
  if (account.scopeType === "PLATFORM") {
    if (!requestedOrgId) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "organizationId is required when creating organization resources as a platform actor",
      );
    }
    return requestedOrgId;
  }

  if (account.scopeType === "ORGANIZATION" && account.organizationId) {
    if (requestedOrgId && requestedOrgId !== account.organizationId) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Cannot act on behalf of another organization",
      );
    }
    return account.organizationId;
  }

  throw new ApiHttpError(
    403,
    ERROR_CODES.FORBIDDEN,
    "Branch-scoped accounts cannot perform organization-wide actions",
  );
}
