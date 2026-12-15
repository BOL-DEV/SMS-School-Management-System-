import { Router } from "express";
import {
  createRoleSchema,
  PERMISSIONS,
  updateRolePermissionsSchema,
} from "@bolxolve/contracts";
import {
  authenticateSession,
  requireCsrf,
  requirePasswordChanged,
  requirePermission,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import {
  createScopedRole,
  listAllPermissions,
  listScopedRoles,
  updateScopedRolePermissions,
} from "./access-control.service.js";

const router = Router();

router.use(authenticateSession, requireCsrf, requirePasswordChanged);

router.get("/permissions", async (_req, res, next) => {
  try {
    const permissions = await listAllPermissions();
    res.status(200).json({ permissions });
  } catch (error) {
    next(error);
  }
});

router.get(
  "/roles",
  requirePermission(
    PERMISSIONS.ROLES_MANAGE,
    PERMISSIONS.ACCOUNTS_VIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const organizationId =
        typeof req.query.organizationId === "string" ? req.query.organizationId : undefined;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const roles = await listScopedRoles(authReq.auth!.account, { organizationId, branchId });
      res.status(200).json({ roles });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/roles",
  requirePermission(PERMISSIONS.ROLES_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createRoleSchema.parse(req.body);
      const role = await createScopedRole(authReq.auth!.account, input);
      res.status(201).json({ role });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/roles/:roleId/permissions",
  requirePermission(PERMISSIONS.ROLES_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateRolePermissionsSchema.parse(req.body);
      const role = await updateScopedRolePermissions(
        authReq.auth!.account,
        String(req.params.roleId),
        input.permissionKeys,
      );
      res.status(200).json({ role });
    } catch (error) {
      next(error);
    }
  },
);

export const accessControlModule: PlatformModuleDefinition = {
  name: "access-control",
  basePath: "/access-control",
  responsibility: "Scope-locked roles, permissions and authorization guards",
  router,
};
