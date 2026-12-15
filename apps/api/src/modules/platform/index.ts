import { Router } from "express";
import {
  createPlatformAdminSchema,
  createPlatformRoleSchema,
  PERMISSIONS,
  resetAccountPasswordSchema,
  updateAccountStatusSchema,
  updatePlatformConfigSchema,
} from "@bolxolve/contracts";
import {
  authenticateSession,
  requireCsrf,
  requirePasswordChanged,
  requirePermission,
  requireScope,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import { listPlatformAuditLogs } from "./audit.service.js";
import {
  createPlatformAdmin,
  createPlatformRole,
  getPlatformConfig,
  getPlatformOverview,
  globalPlatformSearch,
  listPlatformAdmins,
  resetPlatformAdminPassword,
  updatePlatformAdminStatus,
  updatePlatformConfig,
} from "./platform.service.js";

const router = Router();

router.use(authenticateSession, requireCsrf, requirePasswordChanged, requireScope("PLATFORM"));

router.get(
  "/overview",
  requirePermission(PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const overview = await getPlatformOverview(authReq.auth!.account);
      res.status(200).json(overview);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/search",
  requirePermission(PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const q = typeof req.query.q === "string" ? req.query.q : "";
      const result = await globalPlatformSearch(authReq.auth!.account, q);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/config",
  requirePermission(PERMISSIONS.PLATFORM_CONFIG_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW),
  async (_req, res, next) => {
    try {
      const config = await getPlatformConfig();
      res.status(200).json({ config });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/config",
  requirePermission(PERMISSIONS.PLATFORM_CONFIG_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updatePlatformConfigSchema.parse(req.body);
      const config = await updatePlatformConfig(authReq.auth!.account, input, req.ip);
      res.status(200).json({ config });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/audit",
  requirePermission(PERMISSIONS.PLATFORM_AUDIT_VIEW, PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW),
  async (req, res, next) => {
    try {
      const page = typeof req.query.page === "string" ? Number(req.query.page) : undefined;
      const pageSize =
        typeof req.query.pageSize === "string" ? Number(req.query.pageSize) : undefined;
      const data = await listPlatformAuditLogs({
        actor: typeof req.query.actor === "string" ? req.query.actor : undefined,
        organizationId:
          typeof req.query.organizationId === "string" ? req.query.organizationId : undefined,
        branchId: typeof req.query.branchId === "string" ? req.query.branchId : undefined,
        actionType:
          typeof req.query.actionType === "string" ? req.query.actionType : undefined,
        severity: typeof req.query.severity === "string" ? req.query.severity : undefined,
        from: typeof req.query.from === "string" ? req.query.from : undefined,
        to: typeof req.query.to === "string" ? req.query.to : undefined,
        ...(Number.isFinite(page) ? { page } : {}),
        ...(Number.isFinite(pageSize) ? { pageSize } : {}),
      });
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/admins",
  requirePermission(PERMISSIONS.PLATFORM_ADMINS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const data = await listPlatformAdmins(authReq.auth!.account);
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/admins",
  requirePermission(PERMISSIONS.PLATFORM_ADMINS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createPlatformAdminSchema.parse(req.body);
      const admin = await createPlatformAdmin(authReq.auth!.account, input, req.ip);
      res.status(201).json({ admin });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/roles",
  requirePermission(PERMISSIONS.PLATFORM_ADMINS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createPlatformRoleSchema.parse(req.body);
      const role = await createPlatformRole(authReq.auth!.account, input, req.ip);
      res.status(201).json({ role });
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/admins/:adminId/status",
  requirePermission(PERMISSIONS.PLATFORM_ADMINS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateAccountStatusSchema.parse(req.body);
      if (input.status === "PENDING_ACTIVATION") {
        res.status(400).json({ error: { message: "Cannot manually revert status to pending" } });
        return;
      }
      const admin = await updatePlatformAdminStatus(
        authReq.auth!.account,
        String(req.params.adminId),
        input.status,
        req.ip,
      );
      res.status(200).json({ admin });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/admins/:adminId/reset-password",
  requirePermission(PERMISSIONS.PLATFORM_ADMINS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = resetAccountPasswordSchema.parse(req.body);
      const admin = await resetPlatformAdminPassword(
        authReq.auth!.account,
        String(req.params.adminId),
        input.temporaryPassword,
        req.ip,
      );
      res.status(200).json({ admin });
    } catch (error) {
      next(error);
    }
  },
);

export const platformModule: PlatformModuleDefinition = {
  name: "platform",
  basePath: "/platform",
  responsibility:
    "Platform overview, global search, configuration, security audit logs and platform administrator lifecycle",
  router,
};
