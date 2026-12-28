import { Router } from "express";
import {
  finalizeAnnualResultSchema,
  initializeResultSheetSchema,
  openOrEnsureResultSheetSchema,
  PERMISSIONS,
  releaseCumulativeSchema,
  reopenResultSheetSchema,
  resolveExceptionSchema,
  reviewResultSheetSchema,
  saveResultScoresSchema,
  submitResultSheetSchema,
} from "@bolxolve/contracts";
import {
  finalizeAnnualResults,
  getEnrollmentAnnualResults,
  getEnrollmentCumulative,
  releaseCumulativeSnapshot,
  resolveSubjectResultException,
} from "./cumulative.service.js";
import {
  authenticateSession,
  requireCsrf,
  requirePermission,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import {
  decideAsBranchApprover,
  getBranchStudentResultsOverview,
  getResultSheetDetail,
  initializeResultSheet,
  listResultSheets,
  openOrEnsureResultSheet,
  publishApprovedResultSheet,
  reopenPublishedResultSheet,
  saveResultSheetScores,
  submitResultSheet,
  syncResultSheetRoster,
  withdrawSubmittedResultSheet,
} from "./results.service.js";

const router = Router();
router.use(authenticateSession, requireCsrf);

router.get(
  "/student-overview",
  requirePermission(
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.BRANCHES_VIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const rawTermIds = typeof req.query.termIds === "string" ? req.query.termIds : undefined;
      const termIds = rawTermIds
        ? rawTermIds
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean)
        : undefined;
      const overview = await getBranchStudentResultsOverview(authReq.auth!.account, {
        branchId: typeof req.query.branchId === "string" ? req.query.branchId : undefined,
        academicSessionId:
          typeof req.query.academicSessionId === "string"
            ? req.query.academicSessionId
            : undefined,
        termIds,
        schoolClassId:
          typeof req.query.schoolClassId === "string" ? req.query.schoolClassId : undefined,
      });
      res.status(200).json(overview);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/sheets",
  requirePermission(
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.BRANCHES_VIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
  ),
  async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const sheets = await listResultSheets(authReq.auth!.account, {
      branchId: typeof req.query.branchId === "string" ? req.query.branchId : undefined,
      academicTermId:
        typeof req.query.academicTermId === "string" ? req.query.academicTermId : undefined,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
    });
    res.status(200).json({ sheets });
  } catch (error) {
    next(error);
  }
});

router.get(
  "/sheets/:sheetId",
  requirePermission(
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.BRANCHES_VIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
  ),
  async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
    const sheet = await getResultSheetDetail(
      authReq.auth!.account,
      String(req.params.sheetId),
      branchId,
    );
    res.status(200).json({ sheet });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/sheets/open",
  requirePermission(
    PERMISSIONS.RESULTS_ENTER,
    PERMISSIONS.RESULTS_VIEW,
    PERMISSIONS.ASSESSMENT_CONFIGURE,
    PERMISSIONS.RESULTS_APPROVE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = openOrEnsureResultSheetSchema.parse(req.body);
      const sheet = await openOrEnsureResultSheet(authReq.auth!.account, input);
      res.status(200).json({ sheet });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/sheets/initialize",
  requirePermission(
    PERMISSIONS.RESULTS_ENTER,
    PERMISSIONS.ASSESSMENT_CONFIGURE,
    PERMISSIONS.RESULTS_APPROVE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = initializeResultSheetSchema.parse(req.body);
      const sheet = await initializeResultSheet(authReq.auth!.account, input);
      res.status(201).json({ sheet });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/sheets/:sheetId/sync-roster",
  requirePermission(PERMISSIONS.RESULTS_SYNC_ROSTER, PERMISSIONS.RESULTS_ENTER),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await syncResultSheetRoster(
        authReq.auth!.account,
        String(req.params.sheetId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.put(
  "/sheets/:sheetId/scores",
  requirePermission(PERMISSIONS.RESULTS_ENTER),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = saveResultScoresSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const updatedRows = await saveResultSheetScores(
        authReq.auth!.account,
        String(req.params.sheetId),
        input,
        branchId,
      );
      res.status(200).json({ updatedRows });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/sheets/:sheetId/submit",
  requirePermission(PERMISSIONS.RESULTS_SUBMIT),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = submitResultSheetSchema.parse(req.body ?? {});
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await submitResultSheet(
        authReq.auth!.account,
        String(req.params.sheetId),
        input.submissionNote,
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/sheets/:sheetId/branch-decision",
  requirePermission(PERMISSIONS.RESULTS_APPROVE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = reviewResultSheetSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await decideAsBranchApprover(
        authReq.auth!.account,
        String(req.params.sheetId),
        input.decision,
        input.publishImmediately,
        input.reviewNote,
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/sheets/:sheetId/publish",
  requirePermission(PERMISSIONS.RESULTS_PUBLISH),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await publishApprovedResultSheet(
        authReq.auth!.account,
        String(req.params.sheetId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/sheets/:sheetId/reopen",
  requirePermission(PERMISSIONS.RESULTS_CORRECT, PERMISSIONS.RESULTS_ENTER),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = reopenResultSheetSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await reopenPublishedResultSheet(
        authReq.auth!.account,
        String(req.params.sheetId),
        input.reason,
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/sheets/:sheetId/withdraw",
  requirePermission(PERMISSIONS.RESULTS_SUBMIT, PERMISSIONS.RESULTS_ENTER),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await withdrawSubmittedResultSheet(
        authReq.auth!.account,
        String(req.params.sheetId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/enrollments/:enrollmentId/cumulative",
  requirePermission(PERMISSIONS.RESULTS_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const throughTermSequence =
        typeof req.query.throughTermSequence === "string"
          ? Number(req.query.throughTermSequence)
          : undefined;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await getEnrollmentCumulative(
        authReq.auth!.account,
        String(req.params.enrollmentId),
        throughTermSequence,
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/enrollments/:enrollmentId/cumulative/release",
  requirePermission(PERMISSIONS.RESULTS_PUBLISH, PERMISSIONS.RESULTS_ANNUAL_FINALIZE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = releaseCumulativeSchema.parse(req.body);
      const result = await releaseCumulativeSnapshot(
        authReq.auth!.account,
        String(req.params.enrollmentId),
        input.throughTermSequence,
        input.branchId,
      );
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/subject-results/:studentSubjectResultId/resolve-exception",
  requirePermission(PERMISSIONS.RESULTS_RESOLVE_EXCEPTION),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = resolveExceptionSchema.parse(req.body);
      const result = await resolveSubjectResultException(
        authReq.auth!.account,
        String(req.params.studentSubjectResultId),
        input,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/annual/finalize",
  requirePermission(PERMISSIONS.RESULTS_ANNUAL_FINALIZE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = finalizeAnnualResultSchema.parse(req.body);
      const result = await finalizeAnnualResults(authReq.auth!.account, input);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/enrollments/:enrollmentId/annual",
  requirePermission(PERMISSIONS.RESULTS_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const annualResults = await getEnrollmentAnnualResults(
        authReq.auth!.account,
        String(req.params.enrollmentId),
        branchId,
      );
      res.status(200).json({ annualResults });
    } catch (error) {
      next(error);
    }
  },
);

export const resultsModule: PlatformModuleDefinition = {
  name: "results",
  basePath: "/results",
  responsibility: "Score entry, review routing, immutable versions, reopen/audit & cumulative/annual calculations",
  router,
};
