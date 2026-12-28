import { Router } from "express";
import {
  bulkTransferPlacementsSchema,
  enrollStudentSchema,
  PERMISSIONS,
  promoteStudentsSchema,
  registerStudentSchema,
  transferPlacementSchema,
  updateStudentSchema,
  withdrawEnrollmentSchema,
} from "@bolxolve/contracts";
import { listCatchupPromotions, promoteStudentsManual } from "./promotion.service.js";
import {
  authenticateSession,
  requireCsrf,
  requirePermission,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import {
  bulkTransferStudentPlacements,
  deleteStudent,
  enrollExistingStudent,
  getStudentDetail,
  listStudents,
  registerStudent,
  reinstateStudentEnrollment,
  transferStudentPlacement,
  updateStudentProfile,
  withdrawStudentEnrollment,
} from "./students.service.js";

const router = Router();
router.use(authenticateSession, requireCsrf);

router.get("/", requirePermission(PERMISSIONS.STUDENTS_VIEW), async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const students = await listStudents(authReq.auth!.account, {
      branchId: typeof req.query.branchId === "string" ? req.query.branchId : undefined,
      academicSessionId:
        typeof req.query.academicSessionId === "string" ? req.query.academicSessionId : undefined,
      schoolClassId:
        typeof req.query.schoolClassId === "string" ? req.query.schoolClassId : undefined,
      search: typeof req.query.search === "string" ? req.query.search : undefined,
    });
    res.status(200).json({ students });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/",
  requirePermission(
    PERMISSIONS.STUDENTS_CREATE,
    PERMISSIONS.STUDENTS_ENROLL,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const input = registerStudentSchema.parse(req.body);
    const created = await registerStudent(authReq.auth!.account, input);
    res.status(201).json(created);
  } catch (error) {
    next(error);
  }
});

router.get(
  "/catchup-promotions",
  requirePermission(
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.STUDENTS_ENROLL,
    PERMISSIONS.ACADEMICS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const data = await listCatchupPromotions(authReq.auth!.account, branchId);
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },
);

router.get("/:studentId", requirePermission(PERMISSIONS.STUDENTS_VIEW), async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
    const student = await getStudentDetail(
      authReq.auth!.account,
      String(req.params.studentId),
      branchId,
    );
    res.status(200).json({ student });
  } catch (error) {
    next(error);
  }
});

router.patch(
  "/:studentId",
  requirePermission(
    PERMISSIONS.STUDENTS_UPDATE,
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateStudentSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const student = await updateStudentProfile(
        authReq.auth!.account,
        String(req.params.studentId),
        input,
        branchId,
      );
      res.status(200).json({ student });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/:studentId",
  requirePermission(
    PERMISSIONS.STUDENTS_UPDATE,
    PERMISSIONS.STUDENTS_CREATE,
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await deleteStudent(
        authReq.auth!.account,
        String(req.params.studentId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/:studentId/enrollments",
  requirePermission(PERMISSIONS.STUDENTS_ENROLL, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = enrollStudentSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await enrollExistingStudent(
        authReq.auth!.account,
        String(req.params.studentId),
        input,
        branchId,
      );
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/bulk-transfer",
  requirePermission(PERMISSIONS.STUDENTS_UPDATE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = bulkTransferPlacementsSchema.parse(req.body);
      const result = await bulkTransferStudentPlacements(authReq.auth!.account, input);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/enrollments/:enrollmentId/transfer",
  requirePermission(PERMISSIONS.STUDENTS_UPDATE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = transferPlacementSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await transferStudentPlacement(
        authReq.auth!.account,
        String(req.params.enrollmentId),
        input,
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/enrollments/:enrollmentId/withdraw",
  requirePermission(
    PERMISSIONS.STUDENTS_UPDATE,
    PERMISSIONS.STUDENTS_ENROLL,
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      withdrawEnrollmentSchema.parse(req.body ?? {});
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await withdrawStudentEnrollment(
        authReq.auth!.account,
        String(req.params.enrollmentId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/enrollments/:enrollmentId/reinstate",
  requirePermission(
    PERMISSIONS.STUDENTS_UPDATE,
    PERMISSIONS.STUDENTS_ENROLL,
    PERMISSIONS.STUDENTS_VIEW,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      withdrawEnrollmentSchema.parse(req.body ?? {});
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await reinstateStudentEnrollment(
        authReq.auth!.account,
        String(req.params.enrollmentId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/promotions",
  requirePermission(
    PERMISSIONS.STUDENTS_PROMOTE,
    PERMISSIONS.STUDENTS_ENROLL,
    PERMISSIONS.ACADEMICS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = promoteStudentsSchema.parse(req.body);
      const result = await promoteStudentsManual(authReq.auth!.account, input);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

export const studentsModule: PlatformModuleDefinition = {
  name: "students",
  basePath: "/students",
  responsibility: "Student admission, session enrollments and placement history",
  router,
};
