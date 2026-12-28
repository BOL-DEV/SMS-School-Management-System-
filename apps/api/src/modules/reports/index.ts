import { Router } from "express";
import {
  classReleaseReportSchema,
  createReportTemplateSchema,
  generateCustomStudentReportPdfSchema,
  generateReportBatchSchema,
  PERMISSIONS,
  previewOrganizationSampleTemplateSchema,
  previewSampleTemplateSchema,
  revokeReportCardSchema,
  upsertBranchReportTemplateSchema,
  upsertOrganizationReportTemplateSchema,
  upsertPrincipalCommentRulesSchema,
  upsertReportCommentSchema,
} from "@bolxolve/contracts";
import {
  authenticateSession,
  requireCsrf,
  requirePermission,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import { reportDownloadRateLimiter } from "../../security/rate-limit.js";
import {
  activateTemplateVersion,
  createReportTemplate,
  generateCustomStudentReportPdf,
  generateOrganizationSampleReportPdf,
  generateReportBatch,
  generateSampleReportPdf,
  getActiveBranchTemplate,
  getAdminReportCardDownloadUrl,
  getOrganizationDefaultTemplate,
  getPrincipalCommentRules,
  listReportCards,
  listReportComments,
  listReportTemplates,
  publishReportCard,
  resetBranchTemplateToOrganizationDefault,
  revokeReportCard,
  streamSignedReportPdf,
  triggerClassPartialReportRelease,
  upsertAndActivateBranchTemplate,
  upsertOrganizationDefaultTemplate,
  upsertPrincipalCommentRules,
  upsertReportComment,
} from "./reports.service.js";

const router = Router();

// Signed time-limited PDF stream route (verified via HMAC signature, not public bucket URL)
router.get("/download/:cardId", async (req, res, next) => {
  try {
    reportDownloadRateLimiter.assertAllowed(
      req.ip || "unknown",
      60,
      5 * 60 * 1000,
      "Too many report card download requests. Please try again shortly.",
    );
    const result = await streamSignedReportPdf(
      String(req.params.cardId),
      typeof req.query.expires === "string" ? req.query.expires : undefined,
      typeof req.query.signature === "string" ? req.query.signature : undefined,
    );
    res.setHeader("content-type", result.mimeType);
    res.setHeader("content-disposition", `attachment; filename="${result.fileName}"`);
    res.status(200).send(result.buffer);
  } catch (error) {
    next(error);
  }
});

router.use(authenticateSession, requireCsrf);

router.get(
  "/templates",
  requirePermission(PERMISSIONS.REPORTS_VIEW, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const templates = await listReportTemplates(authReq.auth!.account, branchId);
      res.status(200).json({ templates });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/templates/active",
  requirePermission(PERMISSIONS.REPORTS_VIEW, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await getActiveBranchTemplate(authReq.auth!.account, branchId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/templates/branch",
  requirePermission(
    PERMISSIONS.REPORTS_MANAGE_TEMPLATES,
    PERMISSIONS.REPORTS_ACTIVATE_TEMPLATES,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = upsertBranchReportTemplateSchema.parse(req.body);
      const result = await upsertAndActivateBranchTemplate(authReq.auth!.account, input);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/templates/branch",
  requirePermission(
    PERMISSIONS.REPORTS_MANAGE_TEMPLATES,
    PERMISSIONS.REPORTS_ACTIVATE_TEMPLATES,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await resetBranchTemplateToOrganizationDefault(
        authReq.auth!.account,
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/templates/organization",
  requirePermission(
    PERMISSIONS.ORGANIZATION_VIEW,
    PERMISSIONS.ORGANIZATION_UPDATE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const organizationId =
        typeof req.query.organizationId === "string" ? req.query.organizationId : undefined;
      const result = await getOrganizationDefaultTemplate(authReq.auth!.account, organizationId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/templates/organization",
  requirePermission(PERMISSIONS.ORGANIZATION_UPDATE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = upsertOrganizationReportTemplateSchema.parse(req.body);
      const result = await upsertOrganizationDefaultTemplate(authReq.auth!.account, input);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/templates/organization/sample-pdf",
  requirePermission(
    PERMISSIONS.ORGANIZATION_VIEW,
    PERMISSIONS.ORGANIZATION_UPDATE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = previewOrganizationSampleTemplateSchema.parse(req.body);
      const result = await generateOrganizationSampleReportPdf(authReq.auth!.account, input);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`);
      res.status(200).send(result.buffer);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/templates/sample-pdf",
  requirePermission(
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_MANAGE_TEMPLATES,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = previewSampleTemplateSchema.parse(req.body);
      const result = await generateSampleReportPdf(authReq.auth!.account, input);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`);
      res.status(200).send(result.buffer);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/templates",
  requirePermission(PERMISSIONS.REPORTS_MANAGE_TEMPLATES, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createReportTemplateSchema.parse(req.body);
      const created = await createReportTemplate(authReq.auth!.account, input);
      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/templates/:templateId/versions/:versionId/activate",
  requirePermission(PERMISSIONS.REPORTS_ACTIVATE_TEMPLATES, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await activateTemplateVersion(
        authReq.auth!.account,
        String(req.params.templateId),
        String(req.params.versionId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/comments",
  requirePermission(
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_COMMENTS_MANAGE,
    PERMISSIONS.RESULTS_ENTER,
    PERMISSIONS.RESULTS_REVIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const comments = await listReportComments(authReq.auth!.account, {
        branchId: typeof req.query.branchId === "string" ? req.query.branchId : undefined,
        academicTermId:
          typeof req.query.academicTermId === "string" ? req.query.academicTermId : undefined,
        studentEnrollmentId:
          typeof req.query.studentEnrollmentId === "string"
            ? req.query.studentEnrollmentId
            : undefined,
      });
      res.status(200).json({ comments });
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/comments",
  requirePermission(
    PERMISSIONS.REPORTS_COMMENTS_MANAGE,
    PERMISSIONS.REPORTS_GENERATE,
    PERMISSIONS.REPORTS_PUBLISH,
    PERMISSIONS.RESULTS_ENTER,
    PERMISSIONS.RESULTS_REVIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = upsertReportCommentSchema.parse(req.body);
      const comment = await upsertReportComment(authReq.auth!.account, input);
      res.status(200).json({ comment });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/principal-comment-rules",
  requirePermission(
    PERMISSIONS.REPORTS_VIEW,
    PERMISSIONS.REPORTS_COMMENTS_MANAGE,
    PERMISSIONS.BRANCH_SETTINGS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await getPrincipalCommentRules(authReq.auth!.account, branchId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/principal-comment-rules",
  requirePermission(
    PERMISSIONS.REPORTS_COMMENTS_MANAGE,
    PERMISSIONS.REPORTS_GENERATE,
    PERMISSIONS.REPORTS_PUBLISH,
    PERMISSIONS.BRANCH_SETTINGS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = upsertPrincipalCommentRulesSchema.parse(req.body);
      const result = await upsertPrincipalCommentRules(authReq.auth!.account, input);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/batches",
  requirePermission(PERMISSIONS.REPORTS_GENERATE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = generateReportBatchSchema.parse(req.body);
      const result = await generateReportBatch(authReq.auth!.account, input);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/class-release",
  requirePermission(
    PERMISSIONS.RESULTS_ENTER,
    PERMISSIONS.RESULTS_SUBMIT,
    PERMISSIONS.RESULTS_REVIEW,
    PERMISSIONS.REPORTS_GENERATE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = classReleaseReportSchema.parse(req.body);
      const result = await triggerClassPartialReportRelease(authReq.auth!.account, input);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get("/cards", requirePermission(PERMISSIONS.REPORTS_VIEW), async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
    const cards = await listReportCards(authReq.auth!.account, branchId);
    res.status(200).json({ cards });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/cards/:cardId/publish",
  requirePermission(PERMISSIONS.REPORTS_PUBLISH),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const card = await publishReportCard(
        authReq.auth!.account,
        String(req.params.cardId),
        branchId,
      );
      res.status(200).json({ card });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/cards/:cardId/revoke",
  requirePermission(PERMISSIONS.REPORTS_REVOKE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = revokeReportCardSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const card = await revokeReportCard(
        authReq.auth!.account,
        String(req.params.cardId),
        input.reason,
        branchId,
      );
      res.status(200).json({ card });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/custom-pdf",
  requirePermission(PERMISSIONS.REPORTS_VIEW, PERMISSIONS.BRANCHES_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = generateCustomStudentReportPdfSchema.parse(req.body);
      const result = await generateCustomStudentReportPdf(authReq.auth!.account, input);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`);
      res.status(200).send(result.buffer);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/cards/:cardId/download-url",
  requirePermission(PERMISSIONS.REPORTS_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const signed = await getAdminReportCardDownloadUrl(
        authReq.auth!.account,
        String(req.params.cardId),
        branchId,
      );
      res.status(200).json(signed);
    } catch (error) {
      next(error);
    }
  },
);

export const reportsModule: PlatformModuleDefinition = {
  name: "reports",
  basePath: "/reports",
  responsibility: "Report templates, comments, incomplete-subject gated PDF generation & signed downloads",
  router,
};
