import { getPrismaClient, type Prisma } from "@bolxolve/database";
import {
  ERROR_CODES,
  PERMISSIONS,
  type AuthAccountDto,
  type GenerateCustomStudentReportPdfDto,
  type ProvisionStudentPortalDto,
  type UpdatePortalSettingsDto,
  type UpsertStudentPortalCredentialsDto,
} from "@bolxolve/contracts";
import { roundHalfUp2dp } from "@bolxolve/utils";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { hashPassword } from "../../security/password.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { allocateUniqueUsername, normalizeUsername } from "../../security/username.js";
import { createSignedReportDownloadPath } from "../reports/pdf-storage.js";
import {
  buildCustomStudentReportPdfForEnrollment,
  computeClassPositionsForTerms,
  resolveCardDownloadFileName,
} from "../reports/reports.service.js";
import {
  computeCumulativeForEnrollment,
  resolveGradingBandsForSession,
} from "../results/cumulative.service.js";
import { recordBranchAudit } from "../platform/audit.service.js";
import { assertCanManageBranchStudent } from "../students/students.service.js";
import {
  assertOrganizationResultAccessAllowed,
  buildBillingPeriodCodeForTerm,
  getOrganizationBillingLifecycleState,
} from "../saas/billing.service.js";

export async function getPortalSettings(actor: AuthAccountDto, requestedBranchId?: string) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const settings = await prisma.studentPortalSettings.findUnique({ where: { branchId } });
  if (!settings) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "StudentPortalSettings not found");
  }
  return settings;
}

export async function updatePortalSettings(actor: AuthAccountDto, input: UpdatePortalSettingsDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  return prisma.studentPortalSettings.update({
    where: { branchId },
    data: {
      ...(input.portalEnabled !== undefined ? { portalEnabled: input.portalEnabled } : {}),
      ...(input.showPublishedResults !== undefined
        ? { showPublishedResults: input.showPublishedResults }
        : {}),
      ...(input.showPublishedReportCards !== undefined
        ? { showPublishedReportCards: input.showPublishedReportCards }
        : {}),
      ...(input.showHistoricalRecords !== undefined
        ? { showHistoricalRecords: input.showHistoricalRecords }
        : {}),
      updatedByAccountId: actor.id,
    },
  });
}

async function createStudentPortalAccountTx(
  tx: Prisma.TransactionClient,
  params: {
    actorId: string;
    branchId: string;
    student: {
      id: string;
      firstName: string;
      lastName: string;
      email: string | null;
      status?: string;
    };
    explicitUsername?: string;
    passwordHash: string;
  },
) {
  const portalRole = await tx.role.findFirst({
    where: {
      branchId: params.branchId,
      scopeType: "BRANCH",
      name: { in: ["Student Portal", "Student Portal User", "Student"] },
    },
    select: { id: true },
  });
  if (!portalRole) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student Portal system role missing");
  }

  const fullName = `${params.student.firstName} ${params.student.lastName}`;
  const username = await allocateUniqueUsername(tx, fullName, params.explicitUsername);

  const account = await tx.userAccount.create({
    data: {
      username,
      fullName,
      email: params.student.email,
      passwordHash: params.passwordHash,
      scopeType: "BRANCH",
      branchId: params.branchId,
      status: params.student.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
    },
    select: { id: true, username: true, fullName: true, status: true },
  });

  await tx.accountRole.create({
    data: {
      accountId: account.id,
      roleId: portalRole.id,
      assignedByAccountId: params.actorId,
    },
  });

  const portalAccount = await tx.studentPortalAccount.create({
    data: {
      branchId: params.branchId,
      studentId: params.student.id,
      accountId: account.id,
      createdByAccountId: params.actorId,
      activatedAt: new Date(),
    },
  });

  return { account, portalAccount };
}

export async function provisionStudentPortalAccount(
  actor: AuthAccountDto,
  input: ProvisionStudentPortalDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  const passwordHash = await hashPassword(input.password);

  return prisma.$transaction(async (tx) => {
    const student = await tx.student.findFirst({
      where: { id: input.studentId, branchId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        admissionNumber: true,
        email: true,
        status: true,
      },
    });
    if (!student) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student not found in branch");
    }

    const existingPortal = await tx.studentPortalAccount.findUnique({
      where: { studentId: student.id },
      select: { id: true },
    });
    if (existingPortal) {
      throw new ApiHttpError(
        409,
        ERROR_CODES.CONFLICT,
        "This student already has a Student Portal account",
      );
    }

    return createStudentPortalAccountTx(tx, {
      actorId: actor.id,
      branchId,
      student,
      explicitUsername: input.username,
      passwordHash,
    });
  });
}

export async function upsertStudentPortalCredentials(
  actor: AuthAccountDto,
  studentId: string,
  input: UpsertStudentPortalCredentialsDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  await assertCanManageBranchStudent(actor, prisma, branchId, studentId, [
    PERMISSIONS.PORTAL_MANAGE,
    PERMISSIONS.ACCOUNTS_UPDATE,
    PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
  ]);

  const student = await prisma.student.findFirst({
    where: { id: studentId, branchId },
    include: {
      portalAccount: {
        include: {
          account: { select: { id: true, username: true, fullName: true, status: true } },
        },
      },
    },
  });
  if (!student) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student not found in branch");
  }

  if (!student.portalAccount) {
    if (!input.password) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        "Password is required when creating a student portal login.",
      );
    }
    const passwordHash = await hashPassword(input.password);
    const created = await prisma.$transaction((tx) =>
      createStudentPortalAccountTx(tx, {
        actorId: actor.id,
        branchId,
        student,
        explicitUsername: input.username,
        passwordHash,
      }),
    );

    await recordBranchAudit(actor, branchId, {
      actionType: "STUDENT_PORTAL_PROVISIONED",
      targetType: "STUDENT",
      targetId: student.id,
      summary: `Created portal login ${created.account.username} for ${student.firstName} ${student.lastName}`,
    });

    return { account: created.account, created: true };
  }

  const existingAccount = student.portalAccount.account;
  const nextUsername =
    input.username !== undefined ? normalizeUsername(input.username) : existingAccount.username;
  const newPasswordHash = input.password ? await hashPassword(input.password) : undefined;

  const updatedAccount = await prisma.$transaction(async (tx) => {
    if (nextUsername !== existingAccount.username) {
      const collision = await tx.userAccount.findFirst({
        where: {
          username: nextUsername,
          NOT: { id: existingAccount.id },
        },
        select: { id: true },
      });
      if (collision) {
        throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "Username is already in use");
      }
    }

    if (newPasswordHash) {
      await tx.authSession.updateMany({
        where: { accountId: existingAccount.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    if (student.portalAccount!.deactivatedAt !== null) {
      await tx.studentPortalAccount.update({
        where: { id: student.portalAccount!.id },
        data: { deactivatedAt: null },
      });
    }

    return tx.userAccount.update({
      where: { id: existingAccount.id },
      data: {
        ...(nextUsername !== existingAccount.username ? { username: nextUsername } : {}),
        ...(newPasswordHash ? { passwordHash: newPasswordHash } : {}),
        status: student.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE",
      },
      select: { id: true, username: true, fullName: true, status: true },
    });
  });

  await recordBranchAudit(actor, branchId, {
    actionType: "STUDENT_PORTAL_UPDATED",
    severity: newPasswordHash ? "WARNING" : "INFO",
    targetType: "USER_ACCOUNT",
    targetId: updatedAccount.id,
    summary: `Updated student portal credentials for ${student.firstName} ${student.lastName} (${updatedAccount.username})`,
  });

  return { account: updatedAccount, created: false };
}

async function resolveOwnStudentPortalContext(actor: AuthAccountDto) {
  if (actor.scopeType !== "BRANCH" || !actor.branchId) {
    throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Student portal requires a branch student account");
  }

  const prisma = getPrismaClient();
  const [portalAccount, portalSettings, branchSettings] = await Promise.all([
    prisma.studentPortalAccount.findFirst({
      where: {
        accountId: actor.id,
        branchId: actor.branchId,
        deactivatedAt: null,
      },
      include: {
        student: true,
      },
    }),
    prisma.studentPortalSettings.findUnique({ where: { branchId: actor.branchId } }),
    prisma.branchSettings.findUnique({ where: { branchId: actor.branchId } }),
  ]);

  if (!portalAccount) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Active student portal linkage not found for this account",
    );
  }
  if (!portalSettings || !portalSettings.portalEnabled) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Student portal access is currently disabled by school administration",
    );
  }
  if (portalAccount.student.status === "SUSPENDED") {
    const reason = portalAccount.student.suspensionReason?.trim();
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      reason
        ? `Your student account is suspended. Reason: ${reason}. Contact your school administrator.`
        : "Your student account is suspended. Contact your school administrator.",
    );
  }
  const branch = await prisma.branch.findUnique({
    where: { id: actor.branchId },
    select: { organizationId: true },
  });
  const lifecycle = branch
    ? await getOrganizationBillingLifecycleState(prisma, branch.organizationId)
    : null;
  if (lifecycle?.organizationSuspended) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      `Portal access is suspended for ${lifecycle.organizationName}.`,
    );
  }

  return {
    portalAccount,
    portalSettings,
    branchSettings,
    organizationId: branch?.organizationId ?? null,
    lifecycle,
  };
}

export async function getOwnStudentPortalOverview(actor: AuthAccountDto) {
  const { portalAccount, portalSettings, branchSettings, lifecycle } =
    await resolveOwnStudentPortalContext(actor);
  const prisma = getPrismaClient();
  const studentId = portalAccount.studentId;
  const branchId = portalAccount.branchId;
  const blockedCodes = new Set(lifecycle?.blockedPeriodCodes ?? []);

  const enrollments = await prisma.studentEnrollment.findMany({
    where: {
      branchId,
      studentId,
      ...(portalSettings.showHistoricalRecords ? {} : { status: "ACTIVE" }),
    },
    include: {
      academicSession: { select: { id: true, name: true, status: true, startDate: true } },
      classPlacements: {
        include: {
          schoolClass: { select: { id: true, name: true } },
          classArm: { select: { id: true, name: true } },
        },
        orderBy: { effectiveFrom: "desc" },
        take: 1,
      },
    },
    orderBy: { enrollmentDate: "desc" },
  });

  const enrollmentOverviews = [];

  for (const enroll of enrollments) {
    const rawPublishedTermResults = portalSettings.showPublishedResults
      ? await prisma.studentSubjectResult.findMany({
          where: {
            branchId,
            studentEnrollmentId: enroll.id,
            resultSheet: { status: "PUBLISHED" },
          },
          include: {
            assessmentScores: {
              include: {
                assessmentComponent: {
                  select: { id: true, code: true, name: true, maxScore: true, displayOrder: true },
                },
              },
            },
            resultSheet: {
              include: {
                academicTerm: { select: { id: true, name: true, sequenceNumber: true } },
                assessmentStructure: {
                  include: { components: { orderBy: { displayOrder: "asc" } } },
                },
                classSubject: { include: { subject: { select: { name: true, code: true } } } },
              },
            },
          },
        })
      : [];

    const sessionTerms = await prisma.academicTerm.findMany({
      where: {
        branchId,
        academicSessionId: enroll.academicSessionId,
        status: { in: ["ACTIVE", "COMPLETED"] },
      },
      select: { id: true, name: true, sequenceNumber: true },
    });
    const lockedSessionTermNames: string[] = [];
    for (const st of sessionTerms) {
      const code = buildBillingPeriodCodeForTerm(enroll.academicSession.startDate, st.sequenceNumber);
      if (blockedCodes.has(code)) {
        lockedSessionTermNames.push(st.name);
      }
    }
    const sessionHasLockedTerm = lockedSessionTermNames.length > 0;

    const publishedTermResults = rawPublishedTermResults.filter((r) => {
      const code = buildBillingPeriodCodeForTerm(
        enroll.academicSession.startDate,
        r.resultSheet.academicTerm.sequenceNumber,
      );
      return !blockedCodes.has(code);
    });

    const visibilityMode =
      branchSettings?.cumulativeVisibilityMode ?? "AFTER_EACH_TERM_PUBLICATION";

    let cumulativeSummary: Record<string, unknown> | null = null;
    if (
      !sessionHasLockedTerm &&
      portalSettings.showPublishedResults &&
      visibilityMode === "AFTER_EACH_TERM_PUBLICATION"
    ) {
      const cum = await prisma.$transaction((tx) =>
        computeCumulativeForEnrollment(tx, branchId, enroll.id),
      );
      cumulativeSummary = {
        mode: visibilityMode,
        status: cum.calculation.status,
        overallAverageDisplay: cum.calculation.overallAverageDisplay,
        gradeLabel: cum.calculation.gradeLabel,
        subjects: cum.calculation.subjects,
      };
    } else if (
      !sessionHasLockedTerm &&
      portalSettings.showPublishedResults &&
      visibilityMode === "MANUAL_RELEASE"
    ) {
      const latestReleased = await prisma.cumulativeResultSnapshot.findFirst({
        where: { branchId, studentEnrollmentId: enroll.id, releasedAt: { not: null } },
        orderBy: [{ throughTermSequence: "desc" }, { versionNumber: "desc" }],
      });
      cumulativeSummary = latestReleased
        ? {
            mode: visibilityMode,
            status: latestReleased.status,
            overallAverageDisplay:
              latestReleased.overallAverageDisplay !== null
                ? Number(latestReleased.overallAverageDisplay)
                : null,
            gradeLabel: latestReleased.gradeLabel,
            subjects: latestReleased.subjectBreakdown,
          }
        : null;
    }

    const annualResult =
      !sessionHasLockedTerm && portalSettings.showPublishedResults
        ? await prisma.annualResult.findFirst({
            where: { branchId, studentEnrollmentId: enroll.id, status: "FINALIZED" },
            include: { subjects: true },
          })
        : null;

    const rawPublishedReportCards = portalSettings.showPublishedReportCards
      ? await prisma.generatedReportCard.findMany({
          where: { branchId, studentEnrollmentId: enroll.id, status: "PUBLISHED" },
          select: {
            id: true,
            reportScope: true,
            versionNumber: true,
            fileName: true,
            publishedAt: true,
            academicTerm: { select: { id: true, name: true, sequenceNumber: true } },
            academicSession: { select: { id: true, name: true } },
          },
          orderBy: { publishedAt: "desc" },
        })
      : [];

    const publishedReportCards = rawPublishedReportCards.filter((card) => {
      if (card.reportScope === "TERM" && card.academicTerm) {
        const code = buildBillingPeriodCodeForTerm(
          enroll.academicSession.startDate,
          card.academicTerm.sequenceNumber,
        );
        return !blockedCodes.has(code);
      }
      return !sessionHasLockedTerm;
    });

    const offeredSubjects =
      enroll.classPlacements[0] && enroll.status !== "WITHDRAWN"
        ? await prisma.classSubject.findMany({
            where: {
              branchId,
              schoolClassId: enroll.classPlacements[0].schoolClassId,
              academicSessionId: enroll.academicSessionId,
              status: "ACTIVE",
            },
            include: {
              subject: { select: { id: true, code: true, name: true } },
            },
            orderBy: [{ displayOrder: "asc" }, { subject: { name: "asc" } }],
          })
        : [];

    enrollmentOverviews.push({
      enrollmentId: enroll.id,
      enrollmentStatus: enroll.status,
      academicSession: enroll.academicSession,
      lockedTermNames: lockedSessionTermNames,
      currentClass: enroll.classPlacements[0]
        ? `${enroll.classPlacements[0].schoolClass.name}${
            enroll.classPlacements[0].classArm ? ` (${enroll.classPlacements[0].classArm.name})` : ""
          }`
        : null,
      offeredSubjects: offeredSubjects.map((cs) => ({
        subjectId: cs.subject.id,
        subjectCode: cs.subject.code,
        subjectName: cs.subject.name,
      })),
      publishedTermResults: publishedTermResults.map((r) => ({
        academicTermId: r.resultSheet.academicTerm.id,
        termName: r.resultSheet.academicTerm.name,
        termSequence: r.resultSheet.academicTerm.sequenceNumber,
        subjectName: r.resultSheet.classSubject.subject.name,
        subjectCode: r.resultSheet.classSubject.subject.code,
        status: r.subjectTermStatus,
        totalScore: r.totalScore !== null ? Number(r.totalScore) : null,
        percentageDisplay: r.percentage !== null ? roundHalfUp2dp(Number(r.percentage)) : null,
        gradeLabel: r.gradeLabel,
        gradeRemark: r.gradeRemark,
        components: r.resultSheet.assessmentStructure.components.map((comp) => {
          const match = r.assessmentScores.find((sc) => sc.assessmentComponentId === comp.id);
          return {
            code: comp.code,
            name: comp.name,
            maxScore: Number(comp.maxScore),
            score: match?.score !== null && match?.score !== undefined ? Number(match.score) : null,
            entryStatus: match?.entryStatus ?? "MISSING",
          };
        }),
      })),
      cumulativeSummary,
      annualResult: annualResult
        ? {
            overallAverageDisplay: Number(annualResult.overallAverageDisplay),
            gradeLabel: annualResult.gradeLabel,
            gradeRemark: annualResult.gradeRemark,
            subjects: annualResult.subjects.map((s) => ({
              subjectName: s.subjectNameSnapshot,
              subjectCode: s.subjectCodeSnapshot,
              eligibleTermCount: s.eligibleTermCount,
              cumulativeAverageDisplay: Number(s.cumulativeAverageDisplay),
              gradeLabel: s.gradeLabel,
            })),
          }
        : null,
      publishedReportCards,
    });
  }

  const sessionStatusPriority = (status: string): number => {
    if (status === "ACTIVE") return 0;
    if (status === "COMPLETED") return 1;
    if (status === "ARCHIVED") return 2;
    return 3; // DRAFT / upcoming
  };
  enrollmentOverviews.sort(
    (a, b) =>
      sessionStatusPriority(a.academicSession.status) -
      sessionStatusPriority(b.academicSession.status),
  );

  const resolvedGrading = await resolveGradingBandsForSession(prisma, branchId).catch(() => ({
    bands: [],
  }));

  return {
    student: {
      id: portalAccount.student.id,
      admissionNumber: portalAccount.student.admissionNumber,
      firstName: portalAccount.student.firstName,
      lastName: portalAccount.student.lastName,
      status: portalAccount.student.status,
      gender: portalAccount.student.gender,
      dateOfBirth: portalAccount.student.dateOfBirth
        ? portalAccount.student.dateOfBirth.toISOString().slice(0, 10)
        : null,
      email: portalAccount.student.email,
      phoneNumber: portalAccount.student.phoneNumber,
    },
    positionPolicy: {
      showSubjectPosition: Boolean(branchSettings?.showSubjectPosition),
      showClassPosition: Boolean(branchSettings?.showClassPosition),
    },
    gradingBands: resolvedGrading.bands,
    billingLocks: {
      hasLockedTerms: (lifecycle?.blockedPeriodCodes.length ?? 0) > 0,
      lockedPeriodNames: [
        ...(lifecycle?.restrictedPeriodNames ?? []),
        ...(lifecycle?.gracePeriodNames ?? []),
      ],
    },
    enrollments: enrollmentOverviews,
  };
}

export async function getOwnStudentPositions(
  actor: AuthAccountDto,
  input: GenerateCustomStudentReportPdfDto,
) {
  const { portalAccount, portalSettings, branchSettings, organizationId } =
    await resolveOwnStudentPortalContext(actor);
  if (organizationId) {
    await assertOrganizationResultAccessAllowed(
      getPrismaClient(),
      organizationId,
      { academicTermIds: input.academicTermIds },
      { audience: "STUDENT" },
    );
  }
  if (!portalSettings.showPublishedResults) {
    return { classPosition: null, subjectPositions: {} as Record<string, string> };
  }

  const showSubPos = Boolean(branchSettings?.showSubjectPosition);
  const showClsPos = Boolean(branchSettings?.showClassPosition);
  if (!showSubPos && !showClsPos) {
    return { classPosition: null, subjectPositions: {} as Record<string, string> };
  }

  const prisma = getPrismaClient();
  const enrollment = await prisma.studentEnrollment.findFirst({
    where: {
      id: input.studentEnrollmentId,
      branchId: portalAccount.branchId,
      studentId: portalAccount.studentId,
    },
    include: {
      classPlacements: {
        orderBy: { effectiveFrom: "desc" },
        take: 1,
        select: { schoolClassId: true },
      },
    },
  });
  const placement = enrollment?.classPlacements[0];
  if (!enrollment || !placement) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Enrollment does not belong to your student record",
    );
  }

  const posData = await computeClassPositionsForTerms({
    branchId: portalAccount.branchId,
    schoolClassId: placement.schoolClassId,
    academicSessionId: enrollment.academicSessionId,
    academicTermIds: [...new Set(input.academicTermIds)],
    includeSubjectPosition: showSubPos,
    includeClassPosition: showClsPos,
  });

  const subMap = posData.subjectPositionsByEnrollment.get(enrollment.id);
  const subjectPositions: Record<string, string> = {};
  if (subMap) {
    for (const [code, pos] of subMap.entries()) {
      subjectPositions[code] = pos.ordinal;
    }
  }
  return {
    classPosition: posData.classPositionByEnrollment.get(enrollment.id)?.ordinal ?? null,
    subjectPositions,
  };
}

export async function downloadOwnCustomReportPdf(
  actor: AuthAccountDto,
  input: GenerateCustomStudentReportPdfDto,
): Promise<{ buffer: Buffer; fileName: string }> {
  const { portalAccount, portalSettings, branchSettings, organizationId } =
    await resolveOwnStudentPortalContext(actor);
  if (!portalSettings.showPublishedReportCards) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Report card downloads are currently disabled on the student portal",
    );
  }
  if (organizationId) {
    await assertOrganizationResultAccessAllowed(
      getPrismaClient(),
      organizationId,
      { academicTermIds: input.academicTermIds },
      { audience: "STUDENT" },
    );
  }
  return buildCustomStudentReportPdfForEnrollment({
    branchId: portalAccount.branchId,
    studentEnrollmentId: input.studentEnrollmentId,
    academicTermIds: input.academicTermIds,
    requiredStudentId: portalAccount.studentId,
    includeSubjectPosition: Boolean(branchSettings?.showSubjectPosition),
    includeClassPosition: Boolean(branchSettings?.showClassPosition),
  });
}

export async function getOwnReportCardDownloadUrl(actor: AuthAccountDto, cardId: string) {
  const { portalAccount, portalSettings, organizationId } =
    await resolveOwnStudentPortalContext(actor);
  if (!portalSettings.showPublishedReportCards) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Report card downloads are currently disabled on the student portal",
    );
  }

  const prisma = getPrismaClient();
  const card = await prisma.generatedReportCard.findFirst({
    where: {
      id: cardId,
      branchId: portalAccount.branchId,
      status: "PUBLISHED",
      studentEnrollment: { studentId: portalAccount.studentId },
    },
    select: {
      id: true,
      fileName: true,
      fileStorageKey: true,
      reportScope: true,
      academicTermId: true,
      academicSessionId: true,
      contentSnapshot: true,
      academicTerm: { select: { name: true } },
      academicSession: { select: { name: true } },
      studentEnrollment: {
        select: {
          student: { select: { firstName: true, lastName: true } },
          classPlacements: {
            orderBy: { effectiveFrom: "desc" },
            take: 1,
            include: {
              schoolClass: { select: { name: true } },
              classArm: { select: { name: true } },
            },
          },
        },
      },
    },
  });

  if (!card || !card.fileStorageKey) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Published report card does not belong to your student record",
    );
  }
  if (organizationId) {
    await assertOrganizationResultAccessAllowed(
      prisma,
      organizationId,
      {
        academicTermId: card.academicTermId,
        academicSessionId: card.academicSessionId,
      },
      { audience: "STUDENT" },
    );
  }

  return {
    ...createSignedReportDownloadPath(card.id),
    fileName: resolveCardDownloadFileName(card),
  };
}
