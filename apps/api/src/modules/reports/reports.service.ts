import { getPrismaClient, type Prisma } from "@bolxolve/database";
import {
  ERROR_CODES,
  PERMISSIONS,
  type AuthAccountDto,
  type ClassReleaseReportDto,
  type CreateReportTemplateDto,
  type GenerateCustomStudentReportPdfDto,
  type GenerateReportBatchDto,
  type UpsertReportCommentDto,
} from "@bolxolve/contracts";
import {
  CALCULATION_POLICY_VERSION,
  computeCompetitionPositions,
  evaluateGradingScale,
  roundHalfUp2dp,
  type RankedPosition,
} from "@bolxolve/utils";
import { ApiHttpError } from "../../middleware/error-handler.js";
import { resolveOperationalBranchId } from "../../security/tenant-guard.js";
import { createInAppNotification } from "../notifications/notifications.service.js";
import {
  computeCumulativeForEnrollment,
  finalizeAnnualResultForEnrollmentTx,
  resolveGradingBandsForSession,
} from "../results/cumulative.service.js";
import {
  buildReportCardPdfBuffer,
  createSignedReportDownloadPath,
  readReportPdfArtifact,
  storeReportPdfArtifact,
  verifySignedReportDownload,
} from "./pdf-storage.js";

export async function listReportTemplates(actor: AuthAccountDto, requestedBranchId?: string) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.reportCardTemplate.findMany({
    where: { branchId },
    include: {
      versions: { orderBy: { versionNumber: "desc" } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function createReportTemplate(actor: AuthAccountDto, input: CreateReportTemplateDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const template = await tx.reportCardTemplate.create({
      data: {
        branchId,
        name: input.name,
        description: input.description ?? null,
        createdByAccountId: actor.id,
      },
    });

    const version = await tx.reportCardTemplateVersion.create({
      data: {
        branchId,
        templateId: template.id,
        versionNumber: 1,
        definition: input.definition as Prisma.InputJsonValue,
        status: "DRAFT",
        createdByAccountId: actor.id,
      },
    });

    return { template, version };
  });
}

export async function activateTemplateVersion(
  actor: AuthAccountDto,
  templateId: string,
  versionId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const target = await tx.reportCardTemplateVersion.findFirst({
      where: { id: versionId, templateId, branchId },
    });
    if (!target) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Template version not found");
    }

    await tx.reportCardTemplateVersion.updateMany({
      where: { templateId, status: "ACTIVE", id: { not: target.id } },
      data: { status: "RETIRED" },
    });

    const version = await tx.reportCardTemplateVersion.update({
      where: { id: target.id },
      data: { status: "ACTIVE", activatedAt: new Date() },
    });
    return { version };
  });
}

export async function upsertReportComment(actor: AuthAccountDto, input: UpsertReportCommentDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  return prisma.reportCardComment.upsert({
    where: {
      studentEnrollmentId_academicTermId_commentType: {
        studentEnrollmentId: input.studentEnrollmentId,
        academicTermId: input.academicTermId,
        commentType: input.commentType,
      },
    },
    update: {
      body: input.body,
      createdByAccountId: actor.id,
    },
    create: {
      branchId,
      studentEnrollmentId: input.studentEnrollmentId,
      academicTermId: input.academicTermId,
      commentType: input.commentType,
      body: input.body,
      createdByAccountId: actor.id,
    },
  });
}

async function publishCardTx(
  tx: Prisma.TransactionClient,
  cardId: string,
  publisherAccountId: string,
) {
  const card = await tx.generatedReportCard.findUniqueOrThrow({
    where: { id: cardId },
    include: {
      studentEnrollment: {
        include: {
          student: {
            include: { portalAccount: { select: { accountId: true } } },
          },
        },
      },
    },
  });

  if (card.reportScope === "TERM" && card.academicTermId) {
    await tx.generatedReportCard.updateMany({
      where: {
        studentEnrollmentId: card.studentEnrollmentId,
        academicTermId: card.academicTermId,
        reportScope: "TERM",
        status: "PUBLISHED",
        id: { not: card.id },
      },
      data: { status: "SUPERSEDED" },
    });
  } else if (card.reportScope === "ANNUAL" && card.academicSessionId) {
    await tx.generatedReportCard.updateMany({
      where: {
        studentEnrollmentId: card.studentEnrollmentId,
        academicSessionId: card.academicSessionId,
        reportScope: "ANNUAL",
        status: "PUBLISHED",
        id: { not: card.id },
      },
      data: { status: "SUPERSEDED" },
    });
  }

  const published = await tx.generatedReportCard.update({
    where: { id: card.id },
    data: {
      status: "PUBLISHED",
      publishedByAccountId: publisherAccountId,
      publishedAt: new Date(),
    },
  });

  const portalAccountId = card.studentEnrollment.student.portalAccount?.accountId;
  if (portalAccountId) {
    await createInAppNotification(tx, {
      recipientAccountId: portalAccountId,
      scopeType: "BRANCH",
      branchId: card.branchId,
      type: "REPORT_CARD_PUBLISHED",
      title: `${card.reportScope === "ANNUAL" ? "Annual" : "Term"} Report Card Published`,
      body: `Your ${card.reportScope.toLowerCase()} report card (v${card.versionNumber}) is now available on the Student Portal.`,
      linkPath: "/student",
      metadataJson: { generatedReportCardId: card.id, reportScope: card.reportScope },
    });
  }

  return published;
}

async function resolveOrProvisionActiveTemplateVersionTx(
  tx: Prisma.TransactionClient,
  branchId: string,
  actorId: string,
  requestedTemplateVersionId?: string,
) {
  if (requestedTemplateVersionId) {
    const explicitVer = await tx.reportCardTemplateVersion.findFirst({
      where: { id: requestedTemplateVersionId, branchId },
      select: { id: true, status: true, definition: true },
    });
    if (!explicitVer || explicitVer.status !== "ACTIVE") {
      throw new ApiHttpError(
        422,
        ERROR_CODES.CONSTRAINT_VIOLATION,
        "Report generation requires an ACTIVE template version in this branch",
      );
    }
    return explicitVer;
  }

  const existingActive = await tx.reportCardTemplateVersion.findFirst({
    where: { branchId, status: "ACTIVE" },
    orderBy: [{ activatedAt: "desc" }, { versionNumber: "desc" }],
    select: { id: true, status: true, definition: true },
  });
  if (existingActive) {
    return existingActive;
  }

  const defaultDefinition = {
    showAttendanceSection: false,
    showComments: true,
    showGradingScaleLegend: true,
  };
  const template = await tx.reportCardTemplate.create({
    data: {
      branchId,
      name: "Standard Term & Annual Report",
      description: "Auto-provisioned branch standard report card template",
      createdByAccountId: actorId,
    },
  });
  return tx.reportCardTemplateVersion.create({
    data: {
      branchId,
      templateId: template.id,
      versionNumber: 1,
      definition: defaultDefinition as Prisma.InputJsonValue,
      status: "ACTIVE",
      activatedAt: new Date(),
      createdByAccountId: actorId,
    },
    select: { id: true, status: true, definition: true },
  });
}

export async function generateReportBatch(
  actor: AuthAccountDto,
  input: GenerateReportBatchDto,
  options?: { forcePublish?: boolean },
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  const shouldPublish =
    Boolean(options?.forcePublish) ||
    (input.autoPublish && actor.permissions.includes("reports.publish"));

  const prepared = await prisma.$transaction(async (tx) => {
    const branch = await tx.branch.findUniqueOrThrow({
      where: { id: branchId },
      include: { organization: { select: { id: true, name: true } } },
    });

    const tmplVer = await resolveOrProvisionActiveTemplateVersionTx(
      tx,
      branchId,
      actor.id,
      input.templateVersionId,
    );

    let resolvedSessionId = input.academicSessionId ?? null;
    let termRecord = null;
    if (input.reportScope === "TERM" && input.academicTermId) {
      termRecord = await tx.academicTerm.findFirst({
        where: { id: input.academicTermId, branchId },
      });
      if (!termRecord) {
        throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic term not found");
      }
      resolvedSessionId = termRecord.academicSessionId;
    }

    if (!resolvedSessionId) {
      throw new ApiHttpError(400, ERROR_CODES.VALIDATION_ERROR, "academicSessionId could not be resolved");
    }

    const sessionRecord = await tx.academicSession.findFirstOrThrow({
      where: { id: resolvedSessionId, branchId },
    });

    const offeredSubjects = await tx.classSubject.findMany({
      where: {
        branchId,
        schoolClassId: input.schoolClassId,
        academicSessionId: resolvedSessionId,
        status: "ACTIVE",
      },
      include: { subject: { select: { id: true, name: true, code: true } } },
    });
    if (offeredSubjects.length === 0) {
      throw new ApiHttpError(
        422,
        ERROR_CODES.CONSTRAINT_VIOLATION,
        "No active ClassSubjects offered for the selected class and session",
      );
    }

    const placements = await tx.studentClassPlacement.findMany({
      where: {
        branchId,
        schoolClassId: input.schoolClassId,
        ...(input.classArmId ? { classArmId: input.classArmId } : {}),
        effectiveTo: null,
        studentEnrollment: { academicSessionId: resolvedSessionId },
      },
      include: {
        studentEnrollment: {
          include: {
            student: true,
          },
        },
        schoolClass: true,
        classArm: true,
      },
    });
    if (placements.length === 0) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "No enrolled students found for target class");
    }

    if (input.reportScope === "TERM" && termRecord) {
      const publishedSheets = await tx.resultSheet.findMany({
        where: {
          branchId,
          academicTermId: termRecord.id,
          classSubjectId: { in: offeredSubjects.map((o) => o.id) },
          status: "PUBLISHED",
        },
        select: { classSubjectId: true },
      });
      const publishedCsIds = new Set(publishedSheets.map((s) => s.classSubjectId));
      const missingSubjectCodes = offeredSubjects
        .filter((o) => !publishedCsIds.has(o.id))
        .map((o) => o.subject.code);

      if (!input.allowPartial && missingSubjectCodes.length > 0) {
        throw new ApiHttpError(
          422,
          ERROR_CODES.CONSTRAINT_VIOLATION,
          `Cannot generate full report card batch; unpublished subject(s): ${missingSubjectCodes.join(", ")}`,
          { incompleteSubjects: missingSubjectCodes },
        );
      }

      if (input.allowPartial && publishedCsIds.size === 0) {
        throw new ApiHttpError(
          422,
          ERROR_CODES.CONSTRAINT_VIOLATION,
          "Publish at least one subject result sheet before releasing partial results to students.",
        );
      }
    }

    const batch = await tx.reportCardGenerationBatch.create({
      data: {
        branchId,
        reportScope: input.reportScope,
        academicSessionId: resolvedSessionId,
        academicTermId: input.academicTermId ?? null,
        schoolClassId: input.schoolClassId,
        classArmId: input.classArmId ?? null,
        templateVersionId: tmplVer.id,
        startedByAccountId: actor.id,
        status: "PROCESSING",
        totalCount: placements.length,
        startedAt: new Date(),
      },
    });

    const generatedCards = [];

    for (const placement of placements) {
      const enrollment = placement.studentEnrollment;
      const student = enrollment.student;

      if (input.reportScope === "TERM" && termRecord) {
        const subjectRows = await tx.studentSubjectResult.findMany({
          where: {
            branchId,
            studentEnrollmentId: enrollment.id,
            resultSheet: {
              academicTermId: termRecord.id,
              status: "PUBLISHED",
            },
          },
          include: {
            resultSheet: {
              include: {
                classSubject: { include: { subject: { select: { name: true, code: true } } } },
              },
            },
          },
        });

        const cum = await computeCumulativeForEnrollment(
          tx,
          branchId,
          enrollment.id,
          termRecord.sequenceNumber,
        );

        const comments = await tx.reportCardComment.findMany({
          where: { studentEnrollmentId: enrollment.id, academicTermId: termRecord.id },
        });

        // Compute Term Overall Average across SCORED subjects (equal weight, unrounded -> 2dp display)
        const scoredSubjectRows = subjectRows.filter(
          (r) => r.subjectTermStatus === "SCORED" && r.percentage !== null,
        );
        const termOverallUnrounded =
          scoredSubjectRows.length > 0
            ? scoredSubjectRows.reduce((acc, r) => acc + Number(r.percentage), 0) /
              scoredSubjectRows.length
            : null;

        const latestCard = await tx.generatedReportCard.findFirst({
          where: {
            studentEnrollmentId: enrollment.id,
            academicTermId: termRecord.id,
            reportScope: "TERM",
          },
          orderBy: { versionNumber: "desc" },
          select: { id: true, versionNumber: true },
        });
        const nextVer = (latestCard?.versionNumber ?? 0) + 1;

        const snapshot = {
          scope: "TERM",
          calculationPolicyVersion: CALCULATION_POLICY_VERSION,
          organizationName: branch.organization.name,
          branchName: branch.name,
          sessionName: sessionRecord.name,
          termName: termRecord.name,
          student: {
            admissionNumber: student.admissionNumber,
            fullName: `${student.lastName} ${student.firstName}`,
          },
          className: `${placement.schoolClass.name}${placement.classArm ? ` (${placement.classArm.name})` : ""}`,
          subjects: subjectRows.map((r) => ({
            subjectName: r.resultSheet.classSubject.subject.name,
            subjectCode: r.resultSheet.classSubject.subject.code,
            status: r.subjectTermStatus,
            totalScore: r.totalScore !== null ? Number(r.totalScore) : null,
            percentageDisplay: r.percentage !== null ? roundHalfUp2dp(Number(r.percentage)) : null,
            gradeLabel: r.gradeLabel,
            gradeRemark: r.gradeRemark,
          })),
          termOverallDisplay:
            termOverallUnrounded !== null ? roundHalfUp2dp(termOverallUnrounded) : null,
          cumulativeToDateDisplay: cum.calculation.overallAverageDisplay,
          cumulativeStatus: cum.calculation.status,
          comments: comments.map((c) => ({ type: c.commentType, body: c.body })),
        };

        const storageKey = `school-platform/organizations/${branch.organizationId}/branches/${branch.id}/reports/term-${enrollment.id}-v${nextVer}.pdf`;
        const card = await tx.generatedReportCard.create({
          data: {
            branchId,
            generationBatchId: batch.id,
            studentEnrollmentId: enrollment.id,
            reportScope: "TERM",
            academicSessionId: resolvedSessionId,
            academicTermId: termRecord.id,
            annualResultId: null,
            templateVersionId: tmplVer.id,
            versionNumber: nextVer,
            status: "GENERATED",
            contentSnapshot: snapshot as Prisma.InputJsonValue,
            fileStorageKey: storageKey,
            fileName: `${student.admissionNumber}-${termRecord.name.replace(/\s+/g, "_")}-v${nextVer}.pdf`,
            mimeType: "application/pdf",
            generatedByAccountId: actor.id,
            supersedesId: latestCard?.id ?? null,
          },
        });

        const pdfLines = [
          `BOLXOLVE SCHOOL REPORT CARD (TERM) - ${branch.organization.name}`,
          `Branch: ${branch.name} | Session: ${sessionRecord.name} | ${termRecord.name}`,
          `Student: ${student.lastName} ${student.firstName} (${student.admissionNumber}) | Class: ${snapshot.className}`,
          `Term Overall Avg: ${snapshot.termOverallDisplay ?? "N/A"}% | Progressive Cumulative: ${snapshot.cumulativeToDateDisplay ?? "N/A"}% (${snapshot.cumulativeStatus})`,
          "--------------------------------------------------------------------",
          ...snapshot.subjects.map(
            (s) =>
              `${s.subjectCode.padEnd(6)} ${s.subjectName.slice(0, 22).padEnd(24)} ${s.status.padEnd(10)} ${s.percentageDisplay !== null ? `${s.percentageDisplay.toFixed(2)}%` : "—"}  ${s.gradeLabel ?? ""}`,
          ),
          ...snapshot.comments.map((c) => `${c.type}: ${c.body}`),
        ];

        const publishedCard = shouldPublish ? await publishCardTx(tx, card.id, actor.id) : card;
        generatedCards.push({ card: publishedCard, storageKey, pdfLines });
      } else {
        // Auto-compute / refresh AnnualResult beneath the hood when generating ANNUAL report cards
        let annual = await tx.annualResult.findFirst({
          where: {
            branchId,
            studentEnrollmentId: enrollment.id,
            academicSessionId: resolvedSessionId,
            status: "FINALIZED",
          },
          include: { subjects: true },
        });
        if (!annual) {
          annual = await finalizeAnnualResultForEnrollmentTx(tx, {
            branchId,
            studentEnrollmentId: enrollment.id,
            academicSessionId: resolvedSessionId,
            actorAccountId: actor.id,
            studentLabel: `${student.firstName} ${student.lastName} (${student.admissionNumber})`,
          });
        }

        const latestCard = await tx.generatedReportCard.findFirst({
          where: {
            studentEnrollmentId: enrollment.id,
            academicSessionId: resolvedSessionId,
            reportScope: "ANNUAL",
          },
          orderBy: { versionNumber: "desc" },
          select: { id: true, versionNumber: true },
        });
        const nextVer = (latestCard?.versionNumber ?? 0) + 1;

        const snapshot = {
          scope: "ANNUAL",
          calculationPolicyVersion: annual.calculationPolicyVersion,
          organizationName: branch.organization.name,
          branchName: branch.name,
          sessionName: sessionRecord.name,
          student: {
            admissionNumber: student.admissionNumber,
            fullName: `${student.lastName} ${student.firstName}`,
          },
          className: `${placement.schoolClass.name}${placement.classArm ? ` (${placement.classArm.name})` : ""}`,
          overallAverageDisplay: Number(annual.overallAverageDisplay),
          gradeLabel: annual.gradeLabel,
          gradeRemark: annual.gradeRemark,
          subjects: annual.subjects.map((s) => ({
            subjectName: s.subjectNameSnapshot,
            subjectCode: s.subjectCodeSnapshot,
            eligibleTermCount: s.eligibleTermCount,
            cumulativeAverageDisplay: Number(s.cumulativeAverageDisplay),
            gradeLabel: s.gradeLabel,
            gradeRemark: s.gradeRemark,
          })),
        };

        const storageKey = `school-platform/organizations/${branch.organizationId}/branches/${branch.id}/reports/annual-${enrollment.id}-v${nextVer}.pdf`;
        const card = await tx.generatedReportCard.create({
          data: {
            branchId,
            generationBatchId: batch.id,
            studentEnrollmentId: enrollment.id,
            reportScope: "ANNUAL",
            academicSessionId: resolvedSessionId,
            academicTermId: null,
            annualResultId: annual.id,
            templateVersionId: tmplVer.id,
            versionNumber: nextVer,
            status: "GENERATED",
            contentSnapshot: snapshot as Prisma.InputJsonValue,
            fileStorageKey: storageKey,
            fileName: `${student.admissionNumber}-Annual-${sessionRecord.name.replace(/\W+/g, "_")}-v${nextVer}.pdf`,
            mimeType: "application/pdf",
            generatedByAccountId: actor.id,
            supersedesId: latestCard?.id ?? null,
          },
        });

        const pdfLines = [
          `BOLXOLVE ANNUAL REPORT CARD - ${branch.organization.name}`,
          `Branch: ${branch.name} | Session: ${sessionRecord.name}`,
          `Student: ${student.lastName} ${student.firstName} (${student.admissionNumber}) | Class: ${snapshot.className}`,
          `Annual Cumulative Overall: ${snapshot.overallAverageDisplay.toFixed(2)}% | Grade: ${snapshot.gradeLabel ?? ""}`,
          "--------------------------------------------------------------------",
          ...snapshot.subjects.map(
            (s) =>
              `${s.subjectCode.padEnd(6)} ${s.subjectName.slice(0, 22).padEnd(24)} Terms:${s.eligibleTermCount}  ${s.cumulativeAverageDisplay.toFixed(2)}%  ${s.gradeLabel ?? ""}`,
          ),
        ];

        const publishedCard = shouldPublish ? await publishCardTx(tx, card.id, actor.id) : card;
        generatedCards.push({ card: publishedCard, storageKey, pdfLines });
      }
    }

    const completedBatch = await tx.reportCardGenerationBatch.update({
      where: { id: batch.id },
      data: {
        status: "COMPLETED",
        successCount: generatedCards.length,
        completedAt: new Date(),
      },
    });

    return { batch: completedBatch, generatedCards };
  });

  // Persist PDF binaries outside DB transaction and update recorded byte counts
  const finalCards = [];
  for (const item of prepared.generatedCards) {
    const buf = buildReportCardPdfBuffer(item.pdfLines);
    await storeReportPdfArtifact(item.storageKey, buf);
    const updatedCard = await prisma.generatedReportCard.update({
      where: { id: item.card.id },
      data: { fileSizeBytes: BigInt(buf.byteLength) },
    });
    finalCards.push({
      ...updatedCard,
      fileSizeBytes: updatedCard.fileSizeBytes !== null ? Number(updatedCard.fileSizeBytes) : null,
    });
  }

  return { batch: prepared.batch, cards: finalCards };
}

export async function triggerClassPartialReportRelease(
  actor: AuthAccountDto,
  input: ClassReleaseReportDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  const canBranchGenerate =
    actor.permissions.includes(PERMISSIONS.REPORTS_GENERATE) ||
    actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE);

  if (!canBranchGenerate) {
    const term = await prisma.academicTerm.findFirst({
      where: { id: input.academicTermId, branchId },
      select: { academicSessionId: true, startDate: true, endDate: true },
    });
    if (!term) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Academic term not found");
    }
    const cta = await prisma.classTeacherAssignment.findFirst({
      where: {
        branchId,
        schoolClassId: input.schoolClassId,
        academicSessionId: term.academicSessionId,
        status: "ACTIVE",
        teacherProfile: { accountId: actor.id },
        effectiveFrom: { lte: term.endDate },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: term.startDate } }],
      },
      select: { id: true },
    });
    if (!cta) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Only an assigned Class Teacher or Branch Administrator can release partial class results.",
      );
    }
  }

  return generateReportBatch(
    actor,
    {
      branchId,
      reportScope: "TERM",
      academicTermId: input.academicTermId,
      schoolClassId: input.schoolClassId,
      classArmId: input.classArmId,
      allowPartial: true,
      autoPublish: true,
    },
    { forcePublish: true },
  );
}

export async function tryAutoReleaseClassTermReports(
  actor: AuthAccountDto,
  sheetId: string,
) {
  const prisma = getPrismaClient();
  const sheet = await prisma.resultSheet.findUnique({
    where: { id: sheetId },
    include: {
      classSubject: { select: { schoolClassId: true, academicSessionId: true } },
    },
  });
  if (!sheet || sheet.status !== "PUBLISHED") return null;

  const offeredSubjects = await prisma.classSubject.findMany({
    where: {
      branchId: sheet.branchId,
      schoolClassId: sheet.classSubject.schoolClassId,
      academicSessionId: sheet.classSubject.academicSessionId,
      status: "ACTIVE",
    },
    select: { id: true },
  });
  if (offeredSubjects.length === 0) return null;

  const publishedSheets = await prisma.resultSheet.findMany({
    where: {
      branchId: sheet.branchId,
      academicTermId: sheet.academicTermId,
      classSubjectId: { in: offeredSubjects.map((o) => o.id) },
      status: "PUBLISHED",
    },
    select: { classSubjectId: true },
  });
  const publishedSet = new Set(publishedSheets.map((s) => s.classSubjectId));
  if (publishedSet.size < offeredSubjects.length) {
    return null;
  }

  const activePlacement = await prisma.studentClassPlacement.findFirst({
    where: {
      branchId: sheet.branchId,
      schoolClassId: sheet.classSubject.schoolClassId,
      ...(sheet.classArmId ? { classArmId: sheet.classArmId } : {}),
      effectiveTo: null,
      studentEnrollment: { academicSessionId: sheet.classSubject.academicSessionId },
    },
    select: { id: true },
  });
  if (!activePlacement) return null;

  return generateReportBatch(
    actor,
    {
      branchId: sheet.branchId,
      reportScope: "TERM",
      academicTermId: sheet.academicTermId,
      schoolClassId: sheet.classSubject.schoolClassId,
      classArmId: sheet.classArmId,
      allowPartial: false,
      autoPublish: true,
    },
    { forcePublish: true },
  );
}

export async function listReportCards(actor: AuthAccountDto, requestedBranchId?: string) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const cards = await prisma.generatedReportCard.findMany({
    where: { branchId },
    include: {
      studentEnrollment: {
        include: {
          student: { select: { id: true, admissionNumber: true, firstName: true, lastName: true } },
          classPlacements: {
            where: { effectiveTo: null },
            include: { schoolClass: { select: { id: true, name: true } } },
            take: 1,
          },
        },
      },
      academicTerm: { select: { id: true, name: true } },
      academicSession: { select: { id: true, name: true } },
    },
    orderBy: { generatedAt: "desc" },
  });

  return cards.map((c) => ({
    ...c,
    fileSizeBytes: c.fileSizeBytes !== null ? Number(c.fileSizeBytes) : null,
  }));
}

export async function publishReportCard(
  actor: AuthAccountDto,
  cardId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const card = await prisma.$transaction(async (tx) => {
    const existing = await tx.generatedReportCard.findFirst({
      where: { id: cardId, branchId },
    });
    if (!existing) {
      throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Report card not found");
    }
    if (existing.status === "REVOKED") {
      throw new ApiHttpError(409, ERROR_CODES.CONFLICT, "Revoked report cards cannot be published");
    }
    return publishCardTx(tx, existing.id, actor.id);
  });

  return {
    ...card,
    fileSizeBytes: card.fileSizeBytes !== null ? Number(card.fileSizeBytes) : null,
  };
}

export async function revokeReportCard(
  actor: AuthAccountDto,
  cardId: string,
  reason: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const existing = await prisma.generatedReportCard.findFirst({
    where: { id: cardId, branchId },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Report card not found");
  }

  const card = await prisma.generatedReportCard.update({
    where: { id: existing.id },
    data: {
      status: "REVOKED",
      revokedByAccountId: actor.id,
      revokedAt: new Date(),
      revocationReason: reason,
    },
  });

  return {
    ...card,
    fileSizeBytes: card.fileSizeBytes !== null ? Number(card.fileSizeBytes) : null,
  };
}

export async function computeClassPositionsForTerms(params: {
  branchId: string;
  schoolClassId: string;
  academicSessionId: string;
  academicTermIds: string[];
  includeSubjectPosition: boolean;
  includeClassPosition: boolean;
}): Promise<{
  subjectPositionsByEnrollment: Map<string, Map<string, RankedPosition>>;
  classPositionByEnrollment: Map<string, RankedPosition>;
}> {
  const subjectPositionsByEnrollment = new Map<string, Map<string, RankedPosition>>();
  let classPositionByEnrollment = new Map<string, RankedPosition>();

  if (
    (!params.includeSubjectPosition && !params.includeClassPosition) ||
    params.academicTermIds.length === 0
  ) {
    return { subjectPositionsByEnrollment, classPositionByEnrollment };
  }

  const prisma = getPrismaClient();
  const rows = await prisma.studentSubjectResult.findMany({
    where: {
      branchId: params.branchId,
      subjectTermStatus: "SCORED",
      percentage: { not: null },
      resultSheet: {
        academicTermId: { in: params.academicTermIds },
        status: "PUBLISHED",
        classSubject: {
          schoolClassId: params.schoolClassId,
          academicSessionId: params.academicSessionId,
        },
      },
    },
    select: {
      studentEnrollmentId: true,
      percentage: true,
      resultSheet: {
        select: {
          classSubject: {
            select: { subject: { select: { code: true } } },
          },
        },
      },
    },
  });

  // Group enrollment -> subjectCode -> array of term percentages
  const enrollSubjectScores = new Map<string, Map<string, number[]>>();
  const subjectScoresByCode = new Map<string, Map<string, number[]>>();

  for (const row of rows) {
    const code = row.resultSheet.classSubject.subject.code;
    const pct = Number(row.percentage);
    if (!enrollSubjectScores.has(row.studentEnrollmentId)) {
      enrollSubjectScores.set(row.studentEnrollmentId, new Map());
    }
    const perEnroll = enrollSubjectScores.get(row.studentEnrollmentId)!;
    const arr = perEnroll.get(code) ?? [];
    arr.push(pct);
    perEnroll.set(code, arr);

    if (!subjectScoresByCode.has(code)) {
      subjectScoresByCode.set(code, new Map());
    }
    const perSub = subjectScoresByCode.get(code)!;
    const subArr = perSub.get(row.studentEnrollmentId) ?? [];
    subArr.push(pct);
    perSub.set(row.studentEnrollmentId, subArr);
  }

  if (params.includeSubjectPosition) {
    for (const [code, enrollMap] of subjectScoresByCode.entries()) {
      const entries = [...enrollMap.entries()].map(([enrollmentId, arr]) => ({
        key: enrollmentId,
        score: roundHalfUp2dp(arr.reduce((s, p) => s + p, 0) / arr.length),
      }));
      const ranked = computeCompetitionPositions(entries);
      for (const [enrollmentId, pos] of ranked.entries()) {
        if (!subjectPositionsByEnrollment.has(enrollmentId)) {
          subjectPositionsByEnrollment.set(enrollmentId, new Map());
        }
        subjectPositionsByEnrollment.get(enrollmentId)!.set(code, pos);
      }
    }
  }

  if (params.includeClassPosition) {
    const overallEntries: Array<{ key: string; score: number }> = [];
    for (const [enrollmentId, subMap] of enrollSubjectScores.entries()) {
      const subjectAvgs = [...subMap.values()].map((arr) =>
        roundHalfUp2dp(arr.reduce((s, p) => s + p, 0) / arr.length),
      );
      if (subjectAvgs.length > 0) {
        overallEntries.push({
          key: enrollmentId,
          score: roundHalfUp2dp(subjectAvgs.reduce((s, v) => s + v, 0) / subjectAvgs.length),
        });
      }
    }
    classPositionByEnrollment = computeCompetitionPositions(overallEntries);
  }

  return { subjectPositionsByEnrollment, classPositionByEnrollment };
}

export async function buildCustomStudentReportPdfForEnrollment(params: {
  branchId: string;
  studentEnrollmentId: string;
  academicTermIds: string[];
  requiredStudentId?: string;
  verifyStaffActor?: AuthAccountDto;
  includeSubjectPosition?: boolean;
  includeClassPosition?: boolean;
}): Promise<{ buffer: Buffer; fileName: string }> {
  const { branchId, studentEnrollmentId, academicTermIds, requiredStudentId, verifyStaffActor } =
    params;
  const prisma = getPrismaClient();
  const uniqueTermIds = [...new Set(academicTermIds)];

  const [branch, enrollment, branchSettings] = await Promise.all([
    prisma.branch.findUnique({
      where: { id: branchId },
      select: { name: true, organization: { select: { name: true } } },
    }),
    prisma.studentEnrollment.findFirst({
      where: {
        id: studentEnrollmentId,
        branchId,
        ...(requiredStudentId ? { studentId: requiredStudentId } : {}),
      },
      include: {
        student: { select: { id: true, admissionNumber: true, firstName: true, lastName: true } },
        academicSession: {
          include: { terms: { orderBy: { sequenceNumber: "asc" } } },
        },
        classPlacements: {
          orderBy: { effectiveFrom: "desc" },
          take: 1,
          include: {
            schoolClass: { select: { id: true, name: true } },
            classArm: { select: { id: true, name: true } },
          },
        },
      },
    }),
    prisma.branchSettings.findUnique({
      where: { branchId },
      select: { showSubjectPosition: true, showClassPosition: true },
    }),
  ]);

  if (!branch || !enrollment) {
    throw new ApiHttpError(
      requiredStudentId ? 403 : 404,
      requiredStudentId ? ERROR_CODES.FORBIDDEN : ERROR_CODES.NOT_FOUND,
      requiredStudentId
        ? "Enrollment does not belong to your student record"
        : "Student enrollment not found in branch",
    );
  }

  const placement = enrollment.classPlacements[0];
  if (!placement) {
    throw new ApiHttpError(422, ERROR_CODES.CONSTRAINT_VIOLATION, "Student has no class placement");
  }

  if (verifyStaffActor) {
    const hasBranchReportAccess =
      verifyStaffActor.permissions.includes(PERMISSIONS.REPORTS_GENERATE) ||
      verifyStaffActor.permissions.includes(PERMISSIONS.RESULTS_APPROVE) ||
      verifyStaffActor.permissions.includes(PERMISSIONS.ACADEMICS_MANAGE) ||
      verifyStaffActor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE);

    if (!hasBranchReportAccess) {
      const cta = await prisma.classTeacherAssignment.findFirst({
        where: {
          branchId,
          academicSessionId: enrollment.academicSessionId,
          schoolClassId: placement.schoolClassId,
          status: "ACTIVE",
          teacherProfile: { accountId: verifyStaffActor.id },
        },
        select: { id: true },
      });
      if (!cta) {
        throw new ApiHttpError(
          403,
          ERROR_CODES.FORBIDDEN,
          "Only Branch Administrators or the active Class Teacher assigned to this student's class can download custom report cards.",
        );
      }
    }
  }

  const selectedTerms = enrollment.academicSession.terms.filter((t) =>
    uniqueTermIds.includes(t.id),
  );
  if (selectedTerms.length === 0) {
    throw new ApiHttpError(
      422,
      ERROR_CODES.CONSTRAINT_VIOLATION,
      "Selected term(s) do not belong to the student's academic session.",
    );
  }

  const showSubPos =
    params.includeSubjectPosition !== undefined
      ? params.includeSubjectPosition
      : Boolean(branchSettings?.showSubjectPosition);
  const showClsPos =
    params.includeClassPosition !== undefined
      ? params.includeClassPosition
      : Boolean(branchSettings?.showClassPosition);

  const [{ bands }, positionData] = await Promise.all([
    resolveGradingBandsForSession(prisma, branchId),
    computeClassPositionsForTerms({
      branchId,
      schoolClassId: placement.schoolClassId,
      academicSessionId: enrollment.academicSessionId,
      academicTermIds: selectedTerms.map((t) => t.id),
      includeSubjectPosition: showSubPos,
      includeClassPosition: showClsPos,
    }),
  ]);
  const mySubjectPositions = positionData.subjectPositionsByEnrollment.get(enrollment.id);
  const myClassPosition = positionData.classPositionByEnrollment.get(enrollment.id) ?? null;
  const subjectResults = await prisma.studentSubjectResult.findMany({
    where: {
      branchId,
      studentEnrollmentId: enrollment.id,
      resultSheet: {
        academicTermId: { in: selectedTerms.map((t) => t.id) },
        status: "PUBLISHED",
      },
    },
    include: {
      resultSheet: {
        include: {
          academicTerm: { select: { id: true, name: true, sequenceNumber: true } },
          classSubject: { include: { subject: { select: { id: true, name: true, code: true } } } },
        },
      },
    },
    orderBy: { resultSheet: { academicTerm: { sequenceNumber: "asc" } } },
  });

  const bySubject = new Map<
    string,
    { code: string; name: string; percentages: number[]; singleScore: number | null }
  >();

  for (const row of subjectResults) {
    if (row.subjectTermStatus !== "SCORED" || row.percentage === null) continue;
    const sub = row.resultSheet.classSubject.subject;
    const entry = bySubject.get(sub.id) ?? {
      code: sub.code,
      name: sub.name,
      percentages: [],
      singleScore: null,
    };
    entry.percentages.push(Number(row.percentage));
    if (selectedTerms.length === 1 && row.totalScore !== null) {
      entry.singleScore = Number(row.totalScore);
    }
    bySubject.set(sub.id, entry);
  }

  const subjectLines: Array<{
    code: string;
    name: string;
    termCount: number;
    avgDisplay: number;
    gradeLabel: string | null;
  }> = [];

  for (const item of [...bySubject.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    const rawAvg = item.percentages.reduce((s, p) => s + p, 0) / item.percentages.length;
    const avgDisplay = roundHalfUp2dp(rawAvg);
    const grade = bands.length > 0 ? evaluateGradingScale(avgDisplay, bands) : null;
    subjectLines.push({
      code: item.code,
      name: item.name,
      termCount: item.percentages.length,
      avgDisplay,
      gradeLabel: grade?.gradeLabel ?? null,
    });
  }

  const overallDisplay =
    subjectLines.length > 0
      ? roundHalfUp2dp(
          subjectLines.reduce((sum, s) => sum + s.avgDisplay, 0) / subjectLines.length,
        )
      : null;
  const overallGrade =
    overallDisplay !== null && bands.length > 0
      ? evaluateGradingScale(overallDisplay, bands)
      : null;

  const periodLabel =
    selectedTerms.length === 1
      ? selectedTerms[0]!.name
      : `${selectedTerms.map((t) => t.name).join(" + ")} (Combined)`;

  const classLabel = `${placement.schoolClass.name}${placement.classArm ? ` (${placement.classArm.name})` : ""}`;
  const fullName = `${enrollment.student.lastName} ${enrollment.student.firstName}`;

  const pdfLines = [
    `BOLXOLVE SCHOOL REPORT CARD - ${branch.organization.name}`,
    `Branch: ${branch.name} | Session: ${enrollment.academicSession.name}`,
    `Period: ${periodLabel}`,
    `Student: ${fullName} (${enrollment.student.admissionNumber}) | Class: ${classLabel}`,
    `Overall Average: ${overallDisplay !== null ? `${overallDisplay.toFixed(2)}%` : "N/A"}${overallGrade ? ` | Grade: ${overallGrade.gradeLabel} (${overallGrade.remark ?? ""})` : ""}${showClsPos && myClassPosition ? ` | Class Position: ${myClassPosition.label}` : ""}`,
    "--------------------------------------------------------------------",
    ...(subjectLines.length > 0
      ? subjectLines.map((s) => {
          const posPart =
            showSubPos && mySubjectPositions?.get(s.code)
              ? ` | Pos: ${mySubjectPositions.get(s.code)!.ordinal}`
              : "";
          return `${s.code.padEnd(6)} ${s.name.slice(0, 20).padEnd(22)} ${
            selectedTerms.length > 1 ? `${s.termCount}/${selectedTerms.length}T ` : ""
          }${s.avgDisplay.toFixed(2)}%  ${s.gradeLabel ?? ""}${posPart}`;
        })
      : ["No published subject results found for the selected term(s)."]),
  ];

  const safeSlug = selectedTerms
    .map((t) => t.name.replace(/[^a-zA-Z0-9]+/g, "_"))
    .join("-");
  return {
    buffer: buildReportCardPdfBuffer(pdfLines),
    fileName: `${enrollment.student.admissionNumber}-${safeSlug}.pdf`,
  };
}

export async function generateCustomStudentReportPdf(
  actor: AuthAccountDto,
  input: GenerateCustomStudentReportPdfDto,
): Promise<{ buffer: Buffer; fileName: string }> {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  return buildCustomStudentReportPdfForEnrollment({
    branchId,
    studentEnrollmentId: input.studentEnrollmentId,
    academicTermIds: input.academicTermIds,
    verifyStaffActor: actor,
    includeSubjectPosition: input.includeSubjectPosition,
    includeClassPosition: input.includeClassPosition,
  });
}

export async function getAdminReportCardDownloadUrl(
  actor: AuthAccountDto,
  cardId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const card = await prisma.generatedReportCard.findFirst({
    where: { id: cardId, branchId },
    select: { id: true, fileStorageKey: true, fileName: true },
  });
  if (!card || !card.fileStorageKey) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Report card PDF not available");
  }

  return {
    ...createSignedReportDownloadPath(card.id),
    fileName: card.fileName ?? `${card.id}.pdf`,
  };
}

export async function streamSignedReportPdf(
  cardId: string,
  expires: string | undefined,
  signature: string | undefined,
) {
  if (!verifySignedReportDownload(cardId, expires, signature)) {
    throw new ApiHttpError(403, ERROR_CODES.FORBIDDEN, "Invalid or expired download signature");
  }

  const prisma = getPrismaClient();
  const card = await prisma.generatedReportCard.findUnique({
    where: { id: cardId },
    select: { fileStorageKey: true, fileName: true, mimeType: true, status: true },
  });

  if (!card || !card.fileStorageKey || card.status === "REVOKED") {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Report card PDF unavailable");
  }

  const buffer = await readReportPdfArtifact(card.fileStorageKey);
  return {
    buffer,
    fileName: card.fileName ?? `${cardId}.pdf`,
    mimeType: card.mimeType ?? "application/pdf",
  };
}
