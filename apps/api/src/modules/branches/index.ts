import { Router } from "express";
import {
  createBranchSchema,
  PERMISSIONS,
  updateBranchSchema,
  updateBranchSettingsSchema,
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
import {
  createBranchAtomic,
  getScopedBranchById,
  getScopedBranchSettings,
  listScopedBranches,
  updateScopedBranch,
  updateScopedBranchSettings,
} from "./branches.service.js";

const router = Router();

router.use(authenticateSession, requireCsrf, requirePasswordChanged);

router.get(
  "/",
  requirePermission(PERMISSIONS.BRANCHES_VIEW, PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const organizationId =
        typeof req.query.organizationId === "string" ? req.query.organizationId : undefined;
      const branches = await listScopedBranches(authReq.auth!.account, { organizationId });
      res.status(200).json({ branches });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/",
  requireScope("PLATFORM", "ORGANIZATION"),
  requirePermission(PERMISSIONS.BRANCHES_CREATE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createBranchSchema.parse(req.body);
      const created = await createBranchAtomic(authReq.auth!.account, input);
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/:branchId",
  requirePermission(PERMISSIONS.BRANCHES_VIEW, PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branch = await getScopedBranchById(authReq.auth!.account, String(req.params.branchId));
      res.status(200).json({ branch });
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/:branchId",
  requirePermission(PERMISSIONS.BRANCHES_UPDATE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateBranchSchema.parse(req.body);
      const branch = await updateScopedBranch(
        authReq.auth!.account,
        String(req.params.branchId),
        input,
      );
      res.status(200).json({ branch });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/:branchId/settings",
  requirePermission(
    PERMISSIONS.BRANCHES_VIEW,
    PERMISSIONS.BRANCH_SETTINGS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const settings = await getScopedBranchSettings(
        authReq.auth!.account,
        String(req.params.branchId),
      );
      res.status(200).json({ settings });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/:branchId/settings",
  requirePermission(
    PERMISSIONS.BRANCH_SETTINGS_MANAGE,
    PERMISSIONS.BRANCHES_UPDATE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateBranchSettingsSchema.parse(req.body);
      const settings = await updateScopedBranchSettings(
        authReq.auth!.account,
        String(req.params.branchId),
        input,
      );
      res.status(200).json({ settings });
    } catch (error) {
      next(error);
    }
  },
);

export const branchesModule: PlatformModuleDefinition = {
  name: "branches",
  basePath: "/branches",
  responsibility: "Branch provisioning, atomic settings initialization and scoped updates",
  router,
};
