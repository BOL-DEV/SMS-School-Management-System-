import { Router } from "express";
import {
  activateSessionSchema,
  assignClassSubjectSchema,
  createAcademicSessionSchema,
  createAcademicTermSchema,
  createClassArmSchema,
  createClassSubjectOfferingSchema,
  createSchoolClassSchema,
  createSubjectSchema,
  PERMISSIONS,
  reorderSchoolClassesSchema,
  updateAcademicSessionSchema,
  updateAcademicTermSchema,
  updateSchoolClassSchema,
  updateSubjectSchema,
} from "@bolxolve/contracts";
import {
  authenticateSession,
  requireCsrf,
  requirePermission,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import {
  activateSession,
  assignClassSubject,
  completeSession,
  createClass,
  createClassArm,
  createSession,
  createSessionTerm,
  createSubject,
  createSubjectUnderClasses,
  deleteClass,
  deleteClassSubjectOffering,
  deleteSession,
  deleteSubject,
  getSessionCompletionReadiness,
  listClasses,
  listClassSubjects,
  listSessions,
  listSessionTerms,
  listSubjects,
  reorderClasses,
  setTermStatus,
  updateClass,
  updateSession,
  updateSessionTerm,
  updateSubject,
} from "./academics.service.js";

const router = Router();
router.use(authenticateSession, requireCsrf);

const VIEW_ACADEMICS_PERMS = [
  PERMISSIONS.ACADEMICS_MANAGE,
  PERMISSIONS.SUBJECTS_MANAGE,
  PERMISSIONS.STUDENTS_VIEW,
  PERMISSIONS.TEACHERS_VIEW,
  PERMISSIONS.RESULTS_VIEW,
  PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
  PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
] as const;

router.get("/sessions", requirePermission(...VIEW_ACADEMICS_PERMS), async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
    const sessions = await listSessions(authReq.auth!.account, branchId);
    res.status(200).json({ sessions });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/sessions",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const input = createAcademicSessionSchema.parse(req.body);
    const session = await createSession(authReq.auth!.account, input);
    res.status(201).json({ session });
  } catch (error) {
    next(error);
  }
});

router.patch(
  "/sessions/:sessionId",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateAcademicSessionSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const session = await updateSession(
        authReq.auth!.account,
        String(req.params.sessionId),
        input,
        branchId,
      );
      res.status(200).json({ session });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/sessions/:sessionId",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await deleteSession(
        authReq.auth!.account,
        String(req.params.sessionId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/sessions/:sessionId/readiness",
  requirePermission(...VIEW_ACADEMICS_PERMS),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const readiness = await getSessionCompletionReadiness(
        authReq.auth!.account,
        String(req.params.sessionId),
        branchId,
      );
      res.status(200).json(readiness);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/sessions/:sessionId/activate",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const body = activateSessionSchema.parse(req.body ?? {});
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const session = await activateSession(
        authReq.auth!.account,
        String(req.params.sessionId),
        body.completePreviousActive,
        branchId,
      );
      res.status(200).json({ session });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/sessions/:sessionId",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await deleteSession(
        authReq.auth!.account,
        String(req.params.sessionId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/sessions/:sessionId/complete",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const session = await completeSession(
        authReq.auth!.account,
        String(req.params.sessionId),
        branchId,
      );
      res.status(200).json({ session });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/sessions/:sessionId",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await deleteSession(
        authReq.auth!.account,
        String(req.params.sessionId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/sessions/:sessionId/terms",
  requirePermission(...VIEW_ACADEMICS_PERMS),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const terms = await listSessionTerms(
        authReq.auth!.account,
        String(req.params.sessionId),
        branchId,
      );
      res.status(200).json({ terms });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/sessions/:sessionId/terms",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createAcademicTermSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const term = await createSessionTerm(
        authReq.auth!.account,
        String(req.params.sessionId),
        input,
        branchId,
      );
      res.status(201).json({ term });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/terms/:termId/activate",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const term = await setTermStatus(
        authReq.auth!.account,
        String(req.params.termId),
        "ACTIVE",
        branchId,
      );
      res.status(200).json({ term });
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/terms/:termId",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateAcademicTermSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const term = await updateSessionTerm(
        authReq.auth!.account,
        String(req.params.termId),
        input,
        branchId,
      );
      res.status(200).json({ term });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/terms/:termId/complete",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const term = await setTermStatus(
        authReq.auth!.account,
        String(req.params.termId),
        "COMPLETED",
        branchId,
      );
      res.status(200).json({ term });
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/terms/:termId",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateAcademicTermSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const term = await updateSessionTerm(
        authReq.auth!.account,
        String(req.params.termId),
        input,
        branchId,
      );
      res.status(200).json({ term });
    } catch (error) {
      next(error);
    }
  },
);

router.get("/classes", requirePermission(...VIEW_ACADEMICS_PERMS), async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
    const classes = await listClasses(authReq.auth!.account, branchId);
    res.status(200).json({ classes });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/classes",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const input = createSchoolClassSchema.parse(req.body);
    const schoolClass = await createClass(authReq.auth!.account, input);
    res.status(201).json({ schoolClass });
  } catch (error) {
    next(error);
  }
});

router.put(
  "/classes/reorder",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = reorderSchoolClassesSchema.parse(req.body);
      const classes = await reorderClasses(authReq.auth!.account, input);
      res.status(200).json({ classes });
    } catch (error) {
      next(error);
    }
  },
);

router.patch(
  "/classes/:classId",
  requirePermission(
    PERMISSIONS.ACADEMICS_MANAGE,
    PERMISSIONS.BRANCHES_UPDATE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
    PERMISSIONS.TEACHERS_VIEW,
    PERMISSIONS.RESULTS_VIEW,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateSchoolClassSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const schoolClass = await updateClass(
        authReq.auth!.account,
        String(req.params.classId),
        input,
        branchId,
      );
      res.status(200).json({ schoolClass });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/classes/:classId",
  requirePermission(
    PERMISSIONS.ACADEMICS_MANAGE,
    PERMISSIONS.BRANCHES_UPDATE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
    PERMISSIONS.TEACHERS_VIEW,
    PERMISSIONS.RESULTS_VIEW,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await deleteClass(
        authReq.auth!.account,
        String(req.params.classId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/classes/:classId/arms",
  requirePermission(PERMISSIONS.ACADEMICS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createClassArmSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const arm = await createClassArm(
        authReq.auth!.account,
        String(req.params.classId),
        input,
        branchId,
      );
      res.status(201).json({ arm });
    } catch (error) {
      next(error);
    }
  },
);

router.get("/subjects", requirePermission(...VIEW_ACADEMICS_PERMS), async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
    const subjects = await listSubjects(authReq.auth!.account, branchId);
    res.status(200).json({ subjects });
  } catch (error) {
    next(error);
  }
});

router.post(
  "/subjects",
  requirePermission(
    PERMISSIONS.SUBJECTS_MANAGE,
    PERMISSIONS.ACADEMICS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ),
  async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const input = createSubjectSchema.parse(req.body);
    const subject = await createSubject(authReq.auth!.account, input);
    res.status(201).json({ subject });
  } catch (error) {
    next(error);
  }
});

router.patch(
  "/subjects/:subjectId",
  requirePermission(
    PERMISSIONS.SUBJECTS_MANAGE,
    PERMISSIONS.ACADEMICS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
    PERMISSIONS.TEACHERS_VIEW,
    PERMISSIONS.RESULTS_VIEW,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = updateSubjectSchema.parse(req.body);
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const subject = await updateSubject(
        authReq.auth!.account,
        String(req.params.subjectId),
        input,
        branchId,
      );
      res.status(200).json({ subject });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/subjects/:subjectId",
  requirePermission(
    PERMISSIONS.SUBJECTS_MANAGE,
    PERMISSIONS.ACADEMICS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
    PERMISSIONS.TEACHERS_VIEW,
    PERMISSIONS.RESULTS_VIEW,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await deleteSubject(
        authReq.auth!.account,
        String(req.params.subjectId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/classes/subjects",
  requirePermission(
    PERMISSIONS.SUBJECTS_MANAGE,
    PERMISSIONS.ACADEMICS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
    PERMISSIONS.TEACHERS_VIEW,
    PERMISSIONS.RESULTS_VIEW,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = createClassSubjectOfferingSchema.parse(req.body);
      const result = await createSubjectUnderClasses(authReq.auth!.account, input);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/class-subjects",
  requirePermission(...VIEW_ACADEMICS_PERMS),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const academicSessionId =
        typeof req.query.academicSessionId === "string" ? req.query.academicSessionId : undefined;
      const schoolClassId =
        typeof req.query.schoolClassId === "string" ? req.query.schoolClassId : undefined;
      const classSubjects = await listClassSubjects(authReq.auth!.account, {
        branchId,
        academicSessionId,
        schoolClassId,
      });
      res.status(200).json({ classSubjects });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/class-subjects",
  requirePermission(PERMISSIONS.SUBJECTS_MANAGE, PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const input = assignClassSubjectSchema.parse(req.body);
      const classSubject = await assignClassSubject(authReq.auth!.account, input);
      res.status(201).json({ classSubject });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/class-subjects/:classSubjectId",
  requirePermission(
    PERMISSIONS.SUBJECTS_MANAGE,
    PERMISSIONS.ACADEMICS_MANAGE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
    PERMISSIONS.TEACHERS_VIEW,
    PERMISSIONS.RESULTS_VIEW,
  ),
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      const branchId = typeof req.query.branchId === "string" ? req.query.branchId : undefined;
      const result = await deleteClassSubjectOffering(
        authReq.auth!.account,
        String(req.params.classSubjectId),
        branchId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

export const academicsModule: PlatformModuleDefinition = {
  name: "academics",
  basePath: "/academics",
  responsibility: "Academic sessions, terms, classes, optional arms and subject offerings",
  router,
};
