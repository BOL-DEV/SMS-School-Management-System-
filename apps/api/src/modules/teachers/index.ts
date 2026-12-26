import { Router } from "express";
import {
  assignClassTeacherSchema,
  assignSubjectTeacherSchema,
  createTeacherSchema,
  createTeachingRequestSchema,
  endTeacherAssignmentSchema,
  PERMISSIONS,
  reviewTeachingRequestSchema,
} from "@bolxolve/contracts";
import {
  authenticateSession,
  requireCsrf,
  requirePermission,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import {
  assignClassTeacher,
  assignSubjectTeacher,
  createTeacherWithAccount,
  endClassTeacherAssignment,
  endTeachingAssignment,
  getTeacherWorkspace,
  listTeachers,
  reviewTeachingRequest,
  submitTeachingRequest,
} from "./teachers.service.js";

const router = Router();
router.use(authenticateSession, requireCsrf);

router.get("/", requirePermission(PERMISSIONS.TEACHERS_VIEW), async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
    const teachers = await listTeachers(authReq.auth!.account, branchId);
    res.status(200).json({ teachers });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/",
  requirePermission(PERMISSIONS.TEACHERS_CREATE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const input = createTeacherSchema.parse(req.body);
    const created = await createTeacherWithAccount(authReq.auth!.account, input);
    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
});

router.get(
  "/my-workspace",
  requirePermission(PERMISSIONS.TEACHERS_VIEW, PERMISSIONS.RESULTS_VIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const academicSessionId =
        typeof req.query.academicSessionId === "string" && req.query.academicSessionId.trim()
          ? req.query.academicSessionId.trim()
          : undefined;
      const academicTermId =
        typeof req.query.academicTermId === "string" && req.query.academicTermId.trim()
          ? req.query.academicTermId.trim()
          : undefined;
      const workspace = await getTeacherWorkspace(
        authReq.auth!.account,
        academicSessionId,
        academicTermId,
      );
      res.status(200).json(workspace);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/class-assignments",
  requirePermission(PERMISSIONS.TEACHERS_ASSIGN, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = assignClassTeacherSchema.parse(req.body);
      const assignment = await assignClassTeacher(authReq.auth!.account, input);
      res.status(201).json({ assignment });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/class-assignments/:assignmentId/end",
  requirePermission(PERMISSIONS.TEACHERS_ASSIGN, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = endTeacherAssignmentSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const assignment = await endClassTeacherAssignment(
        authReq.auth!.account,
        String(req.params.assignmentId),
        input.effectiveTo,
        branchId,
      );
      res.status(200).json({ assignment });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/teaching-assignments",
  requirePermission(PERMISSIONS.TEACHERS_ASSIGN, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = assignSubjectTeacherSchema.parse(req.body);
      const assignment = await assignSubjectTeacher(authReq.auth!.account, input);
      res.status(201).json({ assignment });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/teaching-assignments/:assignmentId/end",
  requirePermission(PERMISSIONS.TEACHERS_ASSIGN, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = endTeacherAssignmentSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const assignment = await endTeachingAssignment(
        authReq.auth!.account,
        String(req.params.assignmentId),
        input.effectiveTo,
        branchId,
      );
      res.status(200).json({ assignment });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/teaching-requests",
  requirePermission(PERMISSIONS.TEACHING_REQUESTS_SUBMIT),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createTeachingRequestSchema.parse(req.body);
      const request = await submitTeachingRequest(authReq.auth!.account, input);
      res.status(201).json({ request });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/teaching-requests/:requestId/review",
  requirePermission(PERMISSIONS.TEACHING_REQUESTS_REVIEW),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = reviewTeachingRequestSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await reviewTeachingRequest(
        authReq.auth!.account,
        String(req.params.requestId),
        input,
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

export const teachersModule: PlatformModuleDefinition = {
  name: "teachers",
  basePath: "/teachers",
  responsibility: "Teacher profiles, class/subject assignments and Class Teacher request approvals",
  router,
};
