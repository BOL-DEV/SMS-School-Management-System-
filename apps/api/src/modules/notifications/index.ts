import { Router } from "express";
import { PERMISSIONS } from "@bolxolve/contracts";
import {
  authenticateSession,
  requireCsrf,
  requirePasswordChanged,
  requirePermission,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import {
  listOwnNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./notifications.service.js";

const router = Router();
router.use(authenticateSession, requireCsrf, requirePasswordChanged);

router.get("/", requirePermission(PERMISSIONS.NOTIFICATIONS_VIEW), async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const data = await listOwnNotifications(authReq.auth!.account);
    res.status(200).json(data);
  } catch (error) {
    next(error);
  }
});

router.post(
  "/:notificationId/read",
  requirePermission(PERMISSIONS.NOTIFICATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const notification = await markNotificationRead(
        authReq.auth!.account,
        String(req.params.notificationId),
      );
      res.status(200).json({ notification });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/read-all",
  requirePermission(PERMISSIONS.NOTIFICATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const result = await markAllNotificationsRead(authReq.auth!.account);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

export const notificationsModule: PlatformModuleDefinition = {
  name: "notifications",
  basePath: "/notifications",
  responsibility: "PostgreSQL-backed in-app notifications inbox and read-state management",
  router,
};
