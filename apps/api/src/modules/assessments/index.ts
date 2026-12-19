import { Router } from "express";
import {
  applyBranchStandardAssessmentSchema,
  createAssessmentStructureSchema,
  createGradingScaleSchema,
  PERMISSIONS,
} from "@bolxolve/contracts";
import {
  authenticateSession,
  requireCsrf,
  requirePermission,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import {
  activateAssessmentStructure,
  activateGradingScale,
  applyBranchStandardAssessment,
  archiveGradingScale,
  createAssessmentStructure,
  createGradingScale,
  listAssessmentStructures,
  listGradingScales,
} from "./assessments.service.js";

const router = Router();
router.use(authenticateSession, requireCsrf);

router.get(
  "/grading-scales",
  requirePermission(
    PERMISSIONS.GRADING_SCALE_MANAGE,
    PERMISSIONS.ASSESSMENT_CONFIGURE,
    PERMISSIONS.RESULTS_VIEW,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const gradingScales = await listGradingScales(authReq.auth!.account, branchId);
      res.status(200).json({ gradingScales });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/grading-scales",
  requirePermission(PERMISSIONS.GRADING_SCALE_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createGradingScaleSchema.parse(req.body);
      const gradingScale = await createGradingScale(authReq.auth!.account, input);
      res.status(201).json({ gradingScale });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/grading-scales/:scaleId/activate",
  requirePermission(PERMISSIONS.GRADING_SCALE_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const exclusive = Boolean((req.body as { exclusive?: unknown } | undefined)?.exclusive);
      const gradingScale = await activateGradingScale(
        authReq.auth!.account,
        String(req.params.scaleId),
        branchId,
        exclusive,
      );
      res.status(200).json({ gradingScale });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/grading-scales/:scaleId/archive",
  requirePermission(PERMISSIONS.GRADING_SCALE_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const gradingScale = await archiveGradingScale(
        authReq.auth!.account,
        String(req.params.scaleId),
        branchId,
      );
      res.status(200).json({ gradingScale });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/structures",
  requirePermission(PERMISSIONS.ASSESSMENT_CONFIGURE, PERMISSIONS.RESULTS_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const structures = await listAssessmentStructures(authReq.auth!.account, {
        branchId: typeof req.query.branchId === "string" ? req.query.branchId : undefined,
        academicTermId:
          typeof req.query.academicTermId === "string" ? req.query.academicTermId : undefined,
        classSubjectId:
          typeof req.query.classSubjectId === "string" ? req.query.classSubjectId : undefined,
      });
      res.status(200).json({ structures });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/structures",
  requirePermission(PERMISSIONS.ASSESSMENT_CONFIGURE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createAssessmentStructureSchema.parse(req.body);
      const structure = await createAssessmentStructure(authReq.auth!.account, input);
      res.status(201).json({ structure });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/structures/apply-branch-standard",
  requirePermission(PERMISSIONS.ASSESSMENT_CONFIGURE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = applyBranchStandardAssessmentSchema.parse(req.body);
      const result = await applyBranchStandardAssessment(authReq.auth!.account, input);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/structures/:structureId/activate",
  requirePermission(PERMISSIONS.ASSESSMENT_CONFIGURE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const structure = await activateAssessmentStructure(
        authReq.auth!.account,
        String(req.params.structureId),
        branchId,
      );
      res.status(200).json({ structure });
    } catch (error) {
      next(error);
    }
  },
);

export const assessmentsModule: PlatformModuleDefinition = {
  name: "assessments",
  basePath: "/assessments",
  responsibility: "Grading scales, grading bands and per-term assessment component structures",
  router,
};
