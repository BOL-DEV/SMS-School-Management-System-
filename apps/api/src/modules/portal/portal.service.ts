import { getPrismaClient } from "@bolxolve/database";
import {
  ERROR_CODES,
  type AuthAccountDto,
  type GenerateCustomStudentReportPdfDto,
  type ProvisionStudentPortalDto,
  type UpdatePortalSettingsDto,
} from "@bolxolve/contracts";
import { roundHalfUp2dp } from "@bolxolve/utils";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { hashPassword } from "../../security/password.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { allocateUniqueUsername } from "../../security/username.js";
import { createSignedReportDownloadPath } from "../reports/pdf-storage.js";
import { buildCustomStudentReportPdfForEnrollment } from "../reports/reports.service.js";
import { computeCumulativeForEnrollment } from "../results/cumulative.service.js";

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
      select: { id: true, firstName: true, lastName: true, admissionNumber: true, email: true },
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

    const portalRole = await tx.role.findFirst({
      where: {
        branchId,
        scopeType: "BRANCH",
        name: { in: ["Student Portal", "Student Portal User", "Student"] },
      },
      select: { id: true },
    });
    if (!portalRole) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Student Portal system role missing");
    }

    const fullName = `${student.firstName} ${student.lastName}`;
    const username = await allocateUniqueUsername(tx, fullName, input.username);

    const account = await tx.userAccount.create({
      data: {
        username,
        fullName,
        email: student.email,
        passwordHash,
        scopeType: "BRANCH",
        branchId,
        status: "ACTIVE",
      },
      select: { id: true, username: true, fullName: true, status: true },
    });

    await tx.accountRole.create({
      data: { accountId: account.id, roleId: portalRole.id, assignedByAccountId: actor.id },
    });

    const portalAccount = await tx.studentPortalAccount.create({
      data: {
        branchId,
        studentId: student.id,
        accountId: account.id,
        createdByAccountId: actor.id,
        activatedAt: new Date(),
      },
    });

    return { account, portalAccount };
  });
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

  return { portalAccount, portalSettings, branchSettings };
}

export async function getOwnStudentPortalOverview(actor: AuthAccountDto) {
  const { portalAccount, portalSettings, branchSettings } = await resolveOwnStudentPortalContext(actor);
  const prisma = getPrismaClient();
  const studentId = portalAccount.studentId;
  const branchId = portalAccount.branchId;

  const enrollments = await prisma.studentEnrollment.findMany({
    where: {
      branchId,
      studentId,
      ...(portalSettings.showHistoricalRecords ? {} : { status: "ACTIVE" }),
    },
    include: {
      academicSession: { select: { id: true, name: true, status: true } },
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
    const publishedTermResults = portalSettings.showPublishedResults
      ? await prisma.studentSubjectResult.findMany({
          where: {
            branchId,
            studentEnrollmentId: enroll.id,
            resultSheet: { status: "PUBLISHED" },
          },
          include: {
            resultSheet: {
              include: {
                academicTerm: { select: { id: true, name: true, sequenceNumber: true } },
                classSubject: { include: { subject: { select: { name: true, code: true } } } },
              },
            },
          },
        })
      : [];

    const visibilityMode =
      branchSettings?.cumulativeVisibilityMode ?? "AFTER_EACH_TERM_PUBLICATION";

    let cumulativeSummary: Record<string, unknown> | null = null;
    if (portalSettings.showPublishedResults && visibilityMode === "AFTER_EACH_TERM_PUBLICATION") {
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
    } else if (portalSettings.showPublishedResults && visibilityMode === "MANUAL_RELEASE") {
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

    const annualResult = portalSettings.showPublishedResults
      ? await prisma.annualResult.findFirst({
          where: { branchId, studentEnrollmentId: enroll.id, status: "FINALIZED" },
          include: { subjects: true },
        })
      : null;

    const publishedReportCards = portalSettings.showPublishedReportCards
      ? await prisma.generatedReportCard.findMany({
          where: { branchId, studentEnrollmentId: enroll.id, status: "PUBLISHED" },
          select: {
            id: true,
            reportScope: true,
            versionNumber: true,
            fileName: true,
            publishedAt: true,
            academicTerm: { select: { id: true, name: true } },
            academicSession: { select: { id: true, name: true } },
          },
          orderBy: { publishedAt: "desc" },
        })
      : [];

    enrollmentOverviews.push({
      enrollmentId: enroll.id,
      academicSession: enroll.academicSession,
      currentClass: enroll.classPlacements[0]
        ? `${enroll.classPlacements[0].schoolClass.name}${
            enroll.classPlacements[0].classArm ? ` (${enroll.classPlacements[0].classArm.name})` : ""
          }`
        : null,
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

  return {
    student: {
      id: portalAccount.student.id,
      admissionNumber: portalAccount.student.admissionNumber,
      firstName: portalAccount.student.firstName,
      lastName: portalAccount.student.lastName,
      gender: portalAccount.student.gender,
      dateOfBirth: portalAccount.student.dateOfBirth
        ? portalAccount.student.dateOfBirth.toISOString().slice(0, 10)
        : null,
      email: portalAccount.student.email,
      phoneNumber: portalAccount.student.phoneNumber,
    },
    enrollments: enrollmentOverviews,
  };
}

export async function downloadOwnCustomReportPdf(
  actor: AuthAccountDto,
  input: GenerateCustomStudentReportPdfDto,
): Promise<{ buffer: Buffer; fileName: string }> {
  const { portalAccount, portalSettings } = await resolveOwnStudentPortalContext(actor);
  if (!portalSettings.showPublishedReportCards) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Report card downloads are currently disabled on the student portal",
    );
  }
  return buildCustomStudentReportPdfForEnrollment({
    branchId: portalAccount.branchId,
    studentEnrollmentId: input.studentEnrollmentId,
    academicTermIds: input.academicTermIds,
    requiredStudentId: portalAccount.studentId,
  });
}

export async function getOwnReportCardDownloadUrl(actor: AuthAccountDto, cardId: string) {
  const { portalAccount, portalSettings } = await resolveOwnStudentPortalContext(actor);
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
    select: { id: true, fileName: true, fileStorageKey: true },
  });

  if (!card || !card.fileStorageKey) {
    throw new ApiHttpError(
      403,
      ERROR_CODES.FORBIDDEN,
      "Published report card does not belong to your student record",
    );
  }

  return {
    ...createSignedReportDownloadPath(card.id),
    fileName: card.fileName ?? `${card.id}.pdf`,
  };
}
