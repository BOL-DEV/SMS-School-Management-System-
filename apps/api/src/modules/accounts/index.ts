import { Router } from "express";
import {
  assignAccountRolesSchema,
  createAccountSchema,
  PERMISSIONS,
  resetAccountPasswordSchema,
  updateAccountSchema,
  updateAccountStatusSchema,
} from "@bolxolve/contracts";
import {
  authenticateSession,
  requireCsrf,
  requirePermission,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import {
  createScopedAccount,
  listScopedAccounts,
  replaceAccountRoles,
  resetScopedAccountPassword,
  updateScopedAccount,
  updateScopedAccountStatus,
} from "./accounts.service.js";

const router = Router();

router.use(authenticateSession, requireCsrf);

router.get(
  "/",
  requirePermission(PERMISSIONS.ACCOUNTS_VIEW, PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const organizationId =
        typeof req.query.organizationId === "string" ? req.query.organizationId : undefined;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const accounts = await listScopedAccounts(authReq.auth!.account, {
        organizationId,
        branchId,
      });
      res.status(200).json({ accounts });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/",
  requirePermission(PERMISSIONS.ACCOUNTS_CREATE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createAccountSchema.parse(req.body);
      const account = await createScopedAccount(authReq.auth!.account, input);
      res.status(201).json({ account });
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/:accountId",
  requirePermission(
    PERMISSIONS.ACCOUNTS_UPDATE,
    PERMISSIONS.ROLES_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateAccountSchema.parse(req.body);
      const account = await updateScopedAccount(
        authReq.auth!.account,
        String(req.params.accountId),
        input,
      );
      res.status(200).json({ account });
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/:accountId/status",
  requirePermission(
    PERMISSIONS.ACCOUNTS_SUSPEND,
    PERMISSIONS.ACCOUNTS_UPDATE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateAccountStatusSchema.parse(req.body);
      const account = await updateScopedAccountStatus(
        authReq.auth!.account,
        String(req.params.accountId),
        input.status,
      );
      res.status(200).json({ account });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/:accountId/reset-password",
  requirePermission(PERMISSIONS.ACCOUNTS_UPDATE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = resetAccountPasswordSchema.parse(req.body);
      const account = await resetScopedAccountPassword(
        authReq.auth!.account,
        String(req.params.accountId),
        input.password,
      );
      res.status(200).json({ account });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/:accountId/roles",
  requirePermission(PERMISSIONS.ROLES_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = assignAccountRolesSchema.parse(req.body);
      const account = await replaceAccountRoles(
        authReq.auth!.account,
        String(req.params.accountId),
        input.roleIds,
      );
      res.status(200).json({ account });
    } catch (error) {
      next(error);
    }
  },
);

export const accountsModule: PlatformModuleDefinition = {
  name: "accounts",
  basePath: "/accounts",
  responsibility: "User account lifecycle, password resets, suspension and role assignment",
  router,
};
