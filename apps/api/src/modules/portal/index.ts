import { Router } from "express";
import {
  generateCustomStudentReportPdfSchema,
  PERMISSIONS,
  provisionStudentPortalSchema,
  updatePortalSettingsSchema,
  upsertStudentPortalCredentialsSchema,
} from "@bolxolve/contracts";
import {
  authenticateSession,
  requireCsrf,
  requirePermission,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import {
  downloadOwnCustomReportPdf,
  getOwnReportCardDownloadUrl,
  getOwnStudentPositions,
  getOwnStudentPortalOverview,
  getPortalSettings,
  provisionStudentPortalAccount,
  updatePortalSettings,
  upsertStudentPortalCredentials,
} from "./portal.service.js";

const router = Router();
router.use(authenticateSession, requireCsrf);

router.get(
  "/settings",
  requirePermission(PERMISSIONS.PORTAL_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
    const settings = await getPortalSettings(authReq.auth!.account, branchId);
    res.status(200).json({ settings });
  } catch (error) {
    next(error);
  }
});

router.put(
  "/settings",
  requirePermission(PERMISSIONS.PORTAL_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const input = updatePortalSettingsSchema.parse(req.body);
    const settings = await updatePortalSettings(authReq.auth!.account, input);
    res.status(200).json({ settings });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/accounts/provision",
  requirePermission(PERMISSIONS.PORTAL_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = provisionStudentPortalSchema.parse(req.body);
      const created = await provisionStudentPortalAccount(authReq.auth!.account, input);
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/students/:studentId/credentials",
  requirePermission(
    PERMISSIONS.PORTAL_MANAGE,
    PERMISSIONS.ACCOUNTS_UPDATE,
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = upsertStudentPortalCredentialsSchema.parse(req.body);
      const result = await upsertStudentPortalCredentials(
        authReq.auth!.account,
        String(req.params.studentId),
        input,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/me/overview",
  requirePermission(PERMISSIONS.PORTAL_SELF_ACCESS),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const overview = await getOwnStudentPortalOverview(authReq.auth!.account);
      res.status(200).json(overview);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/me/positions",
  requirePermission(PERMISSIONS.PORTAL_SELF_ACCESS),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = generateCustomStudentReportPdfSchema.parse(req.body);
      const data = await getOwnStudentPositions(authReq.auth!.account, input);
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/me/custom-pdf",
  requirePermission(PERMISSIONS.PORTAL_SELF_ACCESS),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = generateCustomStudentReportPdfSchema.parse(req.body);
      const result = await downloadOwnCustomReportPdf(authReq.auth!.account, input);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`);
      res.status(200).send(result.buffer);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/me/report-cards/:cardId/download-url",
  requirePermission(PERMISSIONS.PORTAL_SELF_ACCESS),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const signed = await getOwnReportCardDownloadUrl(
        authReq.auth!.account,
        String(req.params.cardId),
      );
      res.status(200).json(signed);
    } catch (error) {
      next(error);
    }
  },
);

export const portalModule: PlatformModuleDefinition = {
  name: "portal",
  basePath: "/portal",
  responsibility: "Student portal settings, account provisioning and self-only academic access",
  router,
};
