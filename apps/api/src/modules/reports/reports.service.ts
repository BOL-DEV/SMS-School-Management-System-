import { getPrismaClient, type Prisma } from "@bolxolve/database";
import {
  ERROR_CODES,
  PERMISSIONS,
  type AuthAccountDto,
  type ClassReleaseReportDto,
  type CreateReportTemplateDto,
  type GenerateCustomStudentReportPdfDto,
  type GenerateReportBatchDto,
  type PreviewOrganizationSampleTemplateDto,
  type PreviewSampleTemplateDto,
  type PrincipalCommentRuleDto,
  type ReportTemplateDefinitionDto,
  type UpsertBranchReportTemplateDto,
  type UpsertOrganizationReportTemplateDto,
  type UpsertPrincipalCommentRulesDto,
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
import {
  resolveCreateOrganizationId,
  resolveOperationalBranchId,
} from "../../security/tenant-guard.js";
import { resolveLocalMediaBuffer } from "../_shared/media-storage.js";
import { createInAppNotification } from "../notifications/notifications.service.js";
import { recordPlatformAudit } from "../platform/audit.service.js";
import {
  computeCumulativeForEnrollment,
  finalizeAnnualResultForEnrollmentTx,
  resolveGradingBandsForSession,
} from "../results/cumulative.service.js";
import {
  assertOrganizationResultAccessAllowed,
  buildBillingPeriodCodeForTerm,
  getOrganizationBillingLifecycleState,
  type ResultBillingScope,
} from "../saas/billing.service.js";
import {
  createSignedReportDownloadPath,
  readReportPdfArtifact,
  storeReportPdfArtifact,
  verifySignedReportDownload,
} from "./pdf-storage.js";

function parsePrincipalCommentRules(raw: unknown): PrincipalCommentRuleDto[] {
  if (!Array.isArray(raw)) return [];
  const rules: PrincipalCommentRuleDto[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const min = Number(rec.minPercentage);
    const max = Number(rec.maxPercentage);
    const comment = typeof rec.comment === "string" ? rec.comment.trim() : "";
    if (!Number.isFinite(min) || !Number.isFinite(max) || !comment) continue;
    rules.push({
      gradeLabel:
        typeof rec.gradeLabel === "string" && rec.gradeLabel.trim()
          ? rec.gradeLabel.trim()
          : null,
      minPercentage: min,
      maxPercentage: max,
      comment,
    });
  }
  return rules;
}

function matchPrincipalCommentRule(
  overallAverage: number | null | undefined,
  rules: PrincipalCommentRuleDto[],
): string | null {
  if (overallAverage === null || overallAverage === undefined || !Number.isFinite(overallAverage)) {
    return null;
  }
  if (rules.length === 0) return null;
  const sorted = [...rules].sort(
    (a, b) => b.minPercentage - a.minPercentage || b.maxPercentage - a.maxPercentage,
  );
  const rounded = roundHalfUp2dp(overallAverage);
  const exactMatch = sorted.find(
    (r) =>
      (overallAverage >= r.minPercentage && overallAverage <= r.maxPercentage) ||
      (rounded >= r.minPercentage && rounded <= r.maxPercentage),
  );
  if (exactMatch) return exactMatch.comment;
  // Contiguous descending minPercentage fallback matches evaluateGradingScale so 69.996% hits 69.99/70 boundary cleanly
  const contiguousMatch = sorted.find((r) => overallAverage >= r.minPercentage);
  return contiguousMatch ? contiguousMatch.comment : null;
}

function mergeCommentsWithPrincipalRule(
  existingComments: Array<{ type: string; body: string }>,
  overallAverage: number | null | undefined,
  rules: PrincipalCommentRuleDto[],
): Array<{ type: string; body: string }> {
  const hasManualBranchHead = existingComments.some(
    (c) => c.type === "BRANCH_HEAD" && c.body.trim().length > 0,
  );
  if (hasManualBranchHead) {
    return existingComments;
  }
  const matched = matchPrincipalCommentRule(overallAverage, rules);
  if (!matched) {
    return existingComments;
  }
  return [...existingComments, { type: "BRANCH_HEAD", body: matched }];
}

function sanitizeFilenamePart(value: string): string {
  return value
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function formatReportCardFileName(params: {
  studentName?: string | null;
  className?: string | null;
  periodLabel?: string | null;
  fallback?: string;
}): string {
  const parts = [
    params.studentName ? sanitizeFilenamePart(params.studentName) : "",
    params.className ? sanitizeFilenamePart(params.className) : "",
    params.periodLabel ? sanitizeFilenamePart(params.periodLabel) : "",
  ].filter(Boolean);

  if (parts.length === 0) {
    const safeFallback = params.fallback ? sanitizeFilenamePart(params.fallback) : "Report_Card";
    return `${safeFallback || "Report_Card"}.pdf`;
  }
  return `${parts.join("-")}.pdf`;
}

export function resolveCardDownloadFileName(card: {
  id: string;
  fileName: string | null;
  reportScope?: string | null;
  academicTerm?: { name: string } | null;
  academicSession?: { name: string } | null;
  studentEnrollment?: {
    student?: { firstName: string; lastName: string } | null;
    classPlacements?: Array<{
      schoolClass?: { name: string } | null;
      classArm?: { name: string } | null;
    }>;
  } | null;
  contentSnapshot?: unknown;
}): string {
  const student = card.studentEnrollment?.student;
  const placement = card.studentEnrollment?.classPlacements?.[0];
  const snap =
    card.contentSnapshot && typeof card.contentSnapshot === "object"
      ? (card.contentSnapshot as Record<string, unknown>)
      : null;
  const snapStudent =
    snap?.student && typeof snap.student === "object"
      ? (snap.student as Record<string, unknown>)
      : null;

  const studentName = student
    ? `${student.lastName} ${student.firstName}`
    : typeof snapStudent?.fullName === "string"
      ? snapStudent.fullName
      : null;

  const className = placement?.schoolClass
    ? `${placement.schoolClass.name}${placement.classArm ? ` ${placement.classArm.name}` : ""}`
    : typeof snap?.className === "string"
      ? snap.className
      : null;

  const periodLabel = card.academicTerm?.name
    ? card.academicTerm.name
    : card.reportScope === "ANNUAL"
      ? card.academicSession?.name
        ? `Annual ${card.academicSession.name}`
        : "Annual"
      : typeof snap?.termName === "string"
        ? snap.termName
        : typeof snap?.sessionName === "string"
          ? `Annual ${snap.sessionName}`
          : null;

  if (studentName || className || periodLabel) {
    return formatReportCardFileName({
      studentName,
      className,
      periodLabel,
      fallback: card.id,
    });
  }
  return card.fileName ?? `${card.id}.pdf`;
}
import {
  renderReportCardPdf,
  sanitizeAndValidateCustomPdfScript,
  type ReportPdfPayload,
  type ReportPdfSignatories,
} from "./report-pdf-renderer.js";

async function resolveReportPdfAssets(params: {
  branchId: string;
  schoolClassId: string;
  academicSessionId: string;
  logoUrl?: string | null;
  principalSignatoryAccountId?: string | null;
}): Promise<{ logoBuffer: Buffer | null; signatories: ReportPdfSignatories }> {
  const prisma = getPrismaClient();
  const [classTeacherAssignment, principalAccount] = await Promise.all([
    prisma.classTeacherAssignment.findFirst({
      where: {
        branchId: params.branchId,
        schoolClassId: params.schoolClassId,
        academicSessionId: params.academicSessionId,
        status: "ACTIVE",
      },
      include: {
        teacherProfile: {
          include: {
            account: { select: { fullName: true, signatureUrl: true } },
          },
        },
      },
      orderBy: { effectiveFrom: "desc" },
    }),
    params.principalSignatoryAccountId
      ? prisma.userAccount.findFirst({
          where: {
            id: params.principalSignatoryAccountId,
            branchId: params.branchId,
            status: "ACTIVE",
          },
          select: { fullName: true, signatureUrl: true },
        })
      : Promise.resolve(null),
  ]);

  const classTeacherAcc = classTeacherAssignment?.teacherProfile?.account ?? null;
  const [logoBuffer, classTeacherSignatureBuffer, principalSignatureBuffer] = await Promise.all([
    resolveLocalMediaBuffer(params.logoUrl),
    resolveLocalMediaBuffer(classTeacherAcc?.signatureUrl),
    resolveLocalMediaBuffer(principalAccount?.signatureUrl),
  ]);

  return {
    logoBuffer,
    signatories: {
      classTeacherName: classTeacherAcc?.fullName ?? null,
      classTeacherSignatureBuffer,
      principalName: principalAccount?.fullName ?? null,
      principalSignatureBuffer,
    },
  };
}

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

    if (input.definition.mode === "custom") {
      if (!actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE)) {
        throw new ApiHttpError(
          403,
          ERROR_CODES.FORBIDDEN,
          "Only Platform Super Administrators can attach custom PDFKit scripts.",
        );
      }
      try {
        sanitizeAndValidateCustomPdfScript(input.definition.customPdfScript ?? "");
      } catch (err) {
        throw new ApiHttpError(
          400,
          ERROR_CODES.VALIDATION_ERROR,
          err instanceof Error ? err.message : "Invalid custom PDFKit script",
        );
      }
    }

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

const AUTO_PROVISIONED_BASELINE_NAME = "Standard Term & Annual Report";

type ReportTemplateReaderClient = Pick<
  Prisma.TransactionClient,
  "reportCardTemplateVersion" | "branch"
>;

async function resolveEffectiveBranchTemplate(
  db: ReportTemplateReaderClient,
  branchId: string,
) {
  const [branchActiveVersion, branchOrg] = await Promise.all([
    db.reportCardTemplateVersion.findFirst({
      where: {
        branchId,
        status: "ACTIVE",
        template: { name: { not: AUTO_PROVISIONED_BASELINE_NAME } },
      },
      include: {
        template: { select: { id: true, name: true, description: true } },
      },
      orderBy: [{ activatedAt: "desc" }, { versionNumber: "desc" }],
    }),
    db.branch.findUnique({
      where: { id: branchId },
      select: {
        organization: {
          select: { defaultReportTemplateDefinition: true, portalAccentColor: true },
        },
      },
    }),
  ]);

  const orgAccent = branchOrg?.organization?.portalAccentColor?.trim();
  const validOrgAccent =
    orgAccent && /^#[0-9a-fA-F]{6}$/.test(orgAccent) ? orgAccent : undefined;

  const rawOrgDefault =
    (branchOrg?.organization?.defaultReportTemplateDefinition as
      | Partial<ReportTemplateDefinitionDto>
      | null
      | undefined) ?? null;

  const orgDefaultDefinition = rawOrgDefault
    ? {
        ...rawOrgDefault,
        ...(validOrgAccent ? { primaryColor: validOrgAccent } : {}),
      }
    : validOrgAccent
      ? { primaryColor: validOrgAccent }
      : null;

  const baseEffective =
    (branchActiveVersion?.definition as Partial<ReportTemplateDefinitionDto> | undefined) ??
    orgDefaultDefinition ??
    undefined;

  const effectiveDefinition = baseEffective
    ? {
        ...baseEffective,
        ...(validOrgAccent ? { primaryColor: validOrgAccent } : {}),
      }
    : undefined;

  const effectiveSource: "BRANCH" | "ORGANIZATION" | "DEFAULT" = branchActiveVersion
    ? "BRANCH"
    : rawOrgDefault
      ? "ORGANIZATION"
      : "DEFAULT";

  return {
    activeVersion: branchActiveVersion,
    organizationDefaultDefinition: orgDefaultDefinition,
    effectiveDefinition,
    effectiveSource,
  };
}

export async function getActiveBranchTemplate(
  actor: AuthAccountDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();
  return resolveEffectiveBranchTemplate(prisma, branchId);
}

export async function resetBranchTemplateToOrganizationDefault(
  actor: AuthAccountDto,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  await prisma.reportCardTemplateVersion.updateMany({
    where: { branchId, status: "ACTIVE" },
    data: { status: "RETIRED" },
  });

  return resolveEffectiveBranchTemplate(prisma, branchId);
}

export async function getOrganizationDefaultTemplate(
  actor: AuthAccountDto,
  requestedOrgId?: string,
) {
  const orgId = resolveCreateOrganizationId(actor, requestedOrgId);
  const prisma = getPrismaClient();

  const org = await prisma.schoolOrganization.findUnique({
    where: { id: orgId },
    select: {
      id: true,
      name: true,
      logoUrl: true,
      defaultReportTemplateDefinition: true,
    },
  });
  if (!org) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "School organization not found");
  }

  return {
    organization: { id: org.id, name: org.name, logoUrl: org.logoUrl },
    definition:
      (org.defaultReportTemplateDefinition as Partial<ReportTemplateDefinitionDto> | null) ?? null,
  };
}

export async function upsertOrganizationDefaultTemplate(
  actor: AuthAccountDto,
  input: UpsertOrganizationReportTemplateDto,
) {
  const orgId = resolveCreateOrganizationId(actor, input.organizationId);
  const prisma = getPrismaClient();

  const existing = await prisma.schoolOrganization.findUnique({
    where: { id: orgId },
    select: { id: true, name: true },
  });
  if (!existing) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "School organization not found");
  }

  if (input.definition.mode === "custom") {
    if (!actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE)) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Only Platform Super Administrators can configure custom PDFKit scripts.",
      );
    }
    try {
      sanitizeAndValidateCustomPdfScript(input.definition.customPdfScript ?? "");
    } catch (err) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        err instanceof Error ? err.message : "Invalid custom PDFKit script",
      );
    }
  }

  const updated = await prisma.schoolOrganization.update({
    where: { id: orgId },
    data: {
      defaultReportTemplateDefinition: input.definition as Prisma.InputJsonValue,
    },
    select: {
      id: true,
      name: true,
      logoUrl: true,
      defaultReportTemplateDefinition: true,
    },
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: orgId,
    actionType: "ORG_REPORT_TEMPLATE_UPDATED",
    severity: "INFO",
    targetType: "SCHOOL_ORGANIZATION",
    targetId: orgId,
    summary: `Updated organization default report card template (${input.definition.mode === "custom" ? "custom" : input.definition.preset})`,
  });

  return {
    organization: { id: updated.id, name: updated.name, logoUrl: updated.logoUrl },
    definition: updated.defaultReportTemplateDefinition as Partial<ReportTemplateDefinitionDto>,
  };
}

export async function generateOrganizationSampleReportPdf(
  actor: AuthAccountDto,
  input: PreviewOrganizationSampleTemplateDto,
): Promise<{ buffer: Buffer; fileName: string }> {
  const orgId = resolveCreateOrganizationId(actor, input.organizationId);
  const prisma = getPrismaClient();

  if (input.definition?.mode === "custom") {
    if (!actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE)) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Only Platform Super Administrators can preview custom PDFKit scripts.",
      );
    }
  }

  const org = await prisma.schoolOrganization.findUnique({
    where: { id: orgId },
    select: {
      id: true,
      name: true,
      slug: true,
      logoUrl: true,
      portalAccentColor: true,
      defaultReportTemplateDefinition: true,
      billingProfile: {
        select: {
          billingPhone: true,
          streetAddress: true,
          city: true,
          stateOrRegion: true,
        },
      },
      branches: {
        take: 1,
        orderBy: { createdAt: "asc" },
        select: { name: true, address: true, phoneNumber: true },
      },
    },
  });
  if (!org) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "School organization not found");
  }

  const baseTemplateDefinition =
    input.definition ??
    ((org.defaultReportTemplateDefinition as Partial<ReportTemplateDefinitionDto> | null) ??
      undefined);
  const validOrgAccent =
    org.portalAccentColor && /^#[0-9a-fA-F]{6}$/.test(org.portalAccentColor.trim())
      ? org.portalAccentColor.trim()
      : undefined;
  const templateDefinition =
    baseTemplateDefinition || validOrgAccent
      ? {
          ...(baseTemplateDefinition ?? {}),
          ...(validOrgAccent ? { primaryColor: validOrgAccent } : {}),
        }
      : undefined;
  const logoBuffer = await resolveLocalMediaBuffer(org.logoUrl);
  const firstBranch = org.branches[0] ?? null;
  const orgAddress =
    [
      org.billingProfile?.streetAddress,
      org.billingProfile?.city,
      org.billingProfile?.stateOrRegion,
    ]
      .filter(Boolean)
      .join(", ") ||
    firstBranch?.address ||
    null;

  const isDetailedPreset = templateDefinition?.preset === "detailed";
  const samplePayload: ReportPdfPayload = {
    scope: isDetailedPreset ? "CUSTOM" : "TERM",
    school: {
      organizationName: org.name,
      branchName: firstBranch?.name ?? org.name,
      address: orgAddress,
      phone: org.billingProfile?.billingPhone ?? firstBranch?.phoneNumber ?? null,
      logoUrl: org.logoUrl,
      logoBuffer,
    },
    sessionName: "2026/2027",
    periodLabel: isDetailedPreset ? "First Term + Second Term" : "First Term (Sample Preview)",
    activeTermId: isDetailedPreset ? "sample-term-2" : "sample-term-1",
    activeTermName: isDetailedPreset ? "Second Term" : "First Term",
    termColumns: isDetailedPreset
      ? [
          { id: "sample-term-1", name: "First Term" },
          { id: "sample-term-2", name: "Second Term" },
        ]
      : [{ id: "sample-term-1", name: "First Term" }],
    student: {
      admissionNumber: "ADM-SAMPLE-001",
      fullName: "Bello Zainab Amina",
      className: "JSS 1",
    },
    summary: {
      overallAverage: isDetailedPreset ? 81.1 : 83.25,
      gradeLabel: "A1",
      gradeRemark: "Excellent",
      classPosition: null,
      showSubjectPosition: false,
      showClassPosition: false,
      subjectCount: 4,
    },
    assessmentColumns: [
      { code: "CA1", title: "First CA", maxScore: 20 },
      { code: "CA2", title: "Second CA", maxScore: 20 },
      { code: "EXAM", title: "Examination", maxScore: 60 },
    ],
    subjects: [
      {
        code: "MTH",
        name: "Mathematics",
        status: "SCORED",
        componentScores: { CA1: 18, CA2: 17, EXAM: 53 },
        termScores: isDetailedPreset
          ? { "sample-term-1": 80, "sample-term-2": 88 }
          : { "sample-term-1": 88 },
        totalScore: 88,
        maxTotalScore: 100,
        percentageDisplay: isDetailedPreset ? 84 : 88,
        gradeLabel: "A1",
        gradeRemark: "Excellent",
        subjectPosition: null,
      },
      {
        code: "ENG",
        name: "English Language",
        status: "SCORED",
        componentScores: { CA1: 16, CA2: 16, EXAM: 49 },
        termScores: isDetailedPreset
          ? { "sample-term-1": 77, "sample-term-2": 81 }
          : { "sample-term-1": 81 },
        totalScore: 81,
        maxTotalScore: 100,
        percentageDisplay: isDetailedPreset ? 79 : 81,
        gradeLabel: "A1",
        gradeRemark: "Excellent",
        subjectPosition: null,
      },
      {
        code: "BSC",
        name: "Basic Science",
        status: "SCORED",
        componentScores: { CA1: 17, CA2: 15, EXAM: 50 },
        termScores: isDetailedPreset
          ? { "sample-term-1": 79, "sample-term-2": 82 }
          : { "sample-term-1": 82 },
        totalScore: 82,
        maxTotalScore: 100,
        percentageDisplay: isDetailedPreset ? 80.5 : 82,
        gradeLabel: "A1",
        gradeRemark: "Excellent",
        subjectPosition: null,
      },
      {
        code: "CIV",
        name: "Civic Education",
        status: "SCORED",
        componentScores: { CA1: 16, CA2: 16, EXAM: 50 },
        termScores: isDetailedPreset
          ? { "sample-term-1": 80, "sample-term-2": 82 }
          : { "sample-term-1": 82 },
        totalScore: 82,
        maxTotalScore: 100,
        percentageDisplay: isDetailedPreset ? 81 : 82,
        gradeLabel: "A1",
        gradeRemark: "Excellent",
        subjectPosition: null,
      },
    ],
    comments: [
      {
        type: "CLASS_TEACHER",
        body: "Consistent academic focus throughout the term. Keep it up.",
      },
      {
        type: "BRANCH_HEAD",
        body: "Commendable overall performance.",
      },
    ],
    gradingBands: [
      { gradeLabel: "A1", minScore: 75, maxScore: 100, remark: "Excellent" },
      { gradeLabel: "B2", minScore: 70, maxScore: 74.99, remark: "Very Good" },
      { gradeLabel: "C4", minScore: 60, maxScore: 69.99, remark: "Credit" },
      { gradeLabel: "P7", minScore: 45, maxScore: 59.99, remark: "Pass" },
      { gradeLabel: "F9", minScore: 0, maxScore: 44.99, remark: "Fail" },
    ],
    signatories: {
      classTeacherName: null,
      classTeacherSignatureBuffer: null,
      principalName: null,
      principalSignatureBuffer: null,
    },
    templateDefinition,
  };

  try {
    const buffer = await renderReportCardPdf(samplePayload, { throwOnCustomError: true });
    return {
      buffer,
      fileName: `sample-report-card-${org.slug || "organization"}.pdf`,
    };
  } catch (err) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      err instanceof Error ? err.message : "Sample report PDF rendering failed",
    );
  }
}

export async function upsertAndActivateBranchTemplate(
  actor: AuthAccountDto,
  input: UpsertBranchReportTemplateDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  if (input.definition.mode === "custom") {
    if (!actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE)) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Only Platform Super Administrators can configure custom PDFKit scripts.",
      );
    }
    try {
      sanitizeAndValidateCustomPdfScript(input.definition.customPdfScript ?? "");
    } catch (err) {
      throw new ApiHttpError(
        400,
        ERROR_CODES.VALIDATION_ERROR,
        err instanceof Error ? err.message : "Invalid custom PDFKit script",
      );
    }
  }

  return prisma.$transaction(async (tx) => {
    let template = await tx.reportCardTemplate.findFirst({
      where: { branchId, name: input.name },
    });
    if (!template) {
      template = await tx.reportCardTemplate.create({
        data: {
          branchId,
          name: input.name,
          description: input.description ?? null,
          createdByAccountId: actor.id,
        },
      });
    } else if (input.description !== undefined) {
      template = await tx.reportCardTemplate.update({
        where: { id: template.id },
        data: { description: input.description },
      });
    }

    const latestVersion = await tx.reportCardTemplateVersion.findFirst({
      where: { templateId: template.id },
      orderBy: { versionNumber: "desc" },
      select: { versionNumber: true },
    });
    const nextVersion = (latestVersion?.versionNumber ?? 0) + 1;

    if (input.activate) {
      await tx.reportCardTemplateVersion.updateMany({
        where: { branchId, status: "ACTIVE" },
        data: { status: "RETIRED" },
      });
    }

    const version = await tx.reportCardTemplateVersion.create({
      data: {
        branchId,
        templateId: template.id,
        versionNumber: nextVersion,
        definition: input.definition as Prisma.InputJsonValue,
        status: input.activate ? "ACTIVE" : "DRAFT",
        activatedAt: input.activate ? new Date() : null,
        createdByAccountId: actor.id,
      },
      include: {
        template: { select: { id: true, name: true, description: true } },
      },
    });

    return { template, version };
  });
}

export async function generateSampleReportPdf(
  actor: AuthAccountDto,
  input: PreviewSampleTemplateDto,
): Promise<{ buffer: Buffer; fileName: string }> {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  if (input.definition?.mode === "custom") {
    if (!actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE)) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Only Platform Super Administrators can preview custom PDFKit scripts.",
      );
    }
  }

  const [branch, branchSettings, effectiveTemplate, gradingResolved] = await Promise.all([
    prisma.branch.findUniqueOrThrow({
      where: { id: branchId },
      include: {
        organization: { select: { name: true, logoUrl: true, portalAccentColor: true } },
      },
    }),
    prisma.branchSettings.findUnique({
      where: { branchId },
      select: {
        showSubjectPosition: true,
        showClassPosition: true,
        principalSignatoryAccountId: true,
        principalCommentRules: true,
      },
    }),
    resolveEffectiveBranchTemplate(prisma, branchId),
    resolveGradingBandsForSession(prisma, branchId).catch(() => ({ bands: [] })),
  ]);

  const branchOrgAccent =
    branch.organization.portalAccentColor &&
    /^#[0-9a-fA-F]{6}$/.test(branch.organization.portalAccentColor.trim())
      ? branch.organization.portalAccentColor.trim()
      : undefined;
  const baseTemplateDefinition = input.definition ?? effectiveTemplate.effectiveDefinition;
  const templateDefinition =
    baseTemplateDefinition || branchOrgAccent
      ? {
          ...(baseTemplateDefinition ?? {}),
          ...(branchOrgAccent ? { primaryColor: branchOrgAccent } : {}),
        }
      : undefined;

  const [logoBuffer, actorSignatureBuffer, principalAccount] = await Promise.all([
    resolveLocalMediaBuffer(branch.organization.logoUrl),
    resolveLocalMediaBuffer(actor.signatureUrl),
    branchSettings?.principalSignatoryAccountId
      ? prisma.userAccount.findFirst({
          where: { id: branchSettings.principalSignatoryAccountId, branchId },
          select: { fullName: true, signatureUrl: true },
        })
      : Promise.resolve(null),
  ]);
  const principalSignatureBuffer = await resolveLocalMediaBuffer(principalAccount?.signatureUrl);

  const isDetailedPreset = templateDefinition?.preset === "detailed";
  const samplePayload: ReportPdfPayload = {
    scope: isDetailedPreset ? "CUSTOM" : "TERM",
    school: {
      organizationName: branch.organization.name,
      branchName: branch.name,
      address: branch.address,
      phone: branch.phoneNumber,
      logoUrl: branch.organization.logoUrl,
      logoBuffer,
    },
    sessionName: "2026/2027",
    periodLabel: isDetailedPreset ? "First Term + Second Term" : "First Term (Sample Preview)",
    activeTermId: isDetailedPreset ? "sample-term-2" : "sample-term-1",
    activeTermName: isDetailedPreset ? "Second Term" : "First Term",
    termColumns: isDetailedPreset
      ? [
          { id: "sample-term-1", name: "First Term" },
          { id: "sample-term-2", name: "Second Term" },
        ]
      : [{ id: "sample-term-1", name: "First Term" }],
    student: {
      admissionNumber: "ADM-SAMPLE-001",
      fullName: "Bello Zainab Amina",
      className: "JSS 1",
    },
    summary: {
      overallAverage: isDetailedPreset ? 81.1 : 83.25,
      gradeLabel: "A1",
      gradeRemark: "Excellent",
      classPosition: "2nd",
      showSubjectPosition: Boolean(branchSettings?.showSubjectPosition),
      showClassPosition: Boolean(branchSettings?.showClassPosition),
      subjectCount: 4,
    },
    assessmentColumns: [
      { code: "CA1", title: "First CA", maxScore: 20 },
      { code: "CA2", title: "Second CA", maxScore: 20 },
      { code: "EXAM", title: "Examination", maxScore: 60 },
    ],
    subjects: [
      {
        code: "MTH",
        name: "Mathematics",
        status: "SCORED",
        componentScores: { CA1: 18, CA2: 17, EXAM: 53 },
        termScores: isDetailedPreset
          ? { "sample-term-1": 80, "sample-term-2": 88 }
          : { "sample-term-1": 88 },
        totalScore: 88,
        maxTotalScore: 100,
        percentageDisplay: isDetailedPreset ? 84 : 88,
        gradeLabel: "A1",
        gradeRemark: "Excellent",
        subjectPosition: "1st",
      },
      {
        code: "ENG",
        name: "English Language",
        status: "SCORED",
        componentScores: { CA1: 16, CA2: 16, EXAM: 49 },
        termScores: isDetailedPreset
          ? { "sample-term-1": 77, "sample-term-2": 81 }
          : { "sample-term-1": 81 },
        totalScore: 81,
        maxTotalScore: 100,
        percentageDisplay: isDetailedPreset ? 79 : 81,
        gradeLabel: "A1",
        gradeRemark: "Excellent",
        subjectPosition: "3rd",
      },
      {
        code: "BSC",
        name: "Basic Science",
        status: "SCORED",
        componentScores: { CA1: 17, CA2: 15, EXAM: 50 },
        termScores: isDetailedPreset
          ? { "sample-term-1": 79, "sample-term-2": 82 }
          : { "sample-term-1": 82 },
        totalScore: 82,
        maxTotalScore: 100,
        percentageDisplay: isDetailedPreset ? 80.5 : 82,
        gradeLabel: "A1",
        gradeRemark: "Excellent",
        subjectPosition: "2nd",
      },
      {
        code: "CIV",
        name: "Civic Education",
        status: "SCORED",
        componentScores: { CA1: 16, CA2: 16, EXAM: 50 },
        termScores: isDetailedPreset
          ? { "sample-term-1": 80, "sample-term-2": 82 }
          : { "sample-term-1": 82 },
        totalScore: 82,
        maxTotalScore: 100,
        percentageDisplay: isDetailedPreset ? 81 : 82,
        gradeLabel: "A1",
        gradeRemark: "Excellent",
        subjectPosition: "4th",
      },
    ],
    comments: [
      {
        type: "CLASS_TEACHER",
        body: "Consistent academic focus throughout the term. Keep it up.",
      },
      {
        type: "BRANCH_HEAD",
        body: "Commendable overall performance.",
      },
    ],
    gradingBands:
      gradingResolved.bands.length > 0
        ? gradingResolved.bands.map((b) => ({
            gradeLabel: b.gradeLabel,
            minScore: b.minPercentage,
            maxScore: b.maxPercentage,
            remark: b.remark,
          }))
        : [
            { gradeLabel: "A1", minScore: 75, maxScore: 100, remark: "Excellent" },
            { gradeLabel: "B2", minScore: 70, maxScore: 74.99, remark: "Very Good" },
            { gradeLabel: "C4", minScore: 60, maxScore: 69.99, remark: "Credit" },
            { gradeLabel: "P7", minScore: 45, maxScore: 59.99, remark: "Pass" },
            { gradeLabel: "F9", minScore: 0, maxScore: 44.99, remark: "Fail" },
          ],
    signatories: {
      classTeacherName: actor.canSignAsClassTeacher ? actor.fullName : null,
      classTeacherSignatureBuffer: actor.canSignAsClassTeacher ? actorSignatureBuffer : null,
      principalName: principalAccount?.fullName ?? null,
      principalSignatureBuffer,
    },
    templateDefinition,
  };

  try {
    const buffer = await renderReportCardPdf(samplePayload, { throwOnCustomError: true });
    return {
      buffer,
      fileName: `sample-report-card-${branch.code ?? "branch"}.pdf`,
    };
  } catch (err) {
    throw new ApiHttpError(
      400,
      ERROR_CODES.VALIDATION_ERROR,
      err instanceof Error ? err.message : "Sample report PDF rendering failed",
    );
  }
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
      where: { branchId, status: "ACTIVE", id: { not: target.id } },
      data: { status: "RETIRED" },
    });

    const version = await tx.reportCardTemplateVersion.update({
      where: { id: target.id },
      data: { status: "ACTIVE", activatedAt: new Date() },
    });
    return { version };
  });
}

export async function listReportComments(
  actor: AuthAccountDto,
  query: { branchId?: string; academicTermId?: string; studentEnrollmentId?: string },
) {
  const branchId = await resolveOperationalBranchId(actor, query.branchId);
  const prisma = getPrismaClient();

  return prisma.reportCardComment.findMany({
    where: {
      branchId,
      ...(query.academicTermId ? { academicTermId: query.academicTermId } : {}),
      ...(query.studentEnrollmentId ? { studentEnrollmentId: query.studentEnrollmentId } : {}),
    },
    orderBy: { updatedAt: "desc" },
  });
}

export async function upsertReportComment(actor: AuthAccountDto, input: UpsertReportCommentDto) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  const hasBranchCommentPerm =
    actor.permissions.includes(PERMISSIONS.REPORTS_COMMENTS_MANAGE) ||
    actor.permissions.includes(PERMISSIONS.REPORTS_GENERATE) ||
    actor.permissions.includes(PERMISSIONS.REPORTS_PUBLISH) ||
    actor.permissions.includes(PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE);

  if (!hasBranchCommentPerm) {
    if (input.commentType !== "CLASS_TEACHER") {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Only Branch Management may add Head of School or General report card comments.",
      );
    }
    const placement = await prisma.studentClassPlacement.findFirst({
      where: { branchId, studentEnrollmentId: input.studentEnrollmentId, effectiveTo: null },
      select: { schoolClassId: true, studentEnrollment: { select: { academicSessionId: true } } },
    });
    const cta = placement
      ? await prisma.classTeacherAssignment.findFirst({
          where: {
            branchId,
            schoolClassId: placement.schoolClassId,
            academicSessionId: placement.studentEnrollment.academicSessionId,
            status: "ACTIVE",
            teacherProfile: { accountId: actor.id },
          },
          select: { id: true },
        })
      : null;
    if (!cta) {
      throw new ApiHttpError(
        403,
        ERROR_CODES.FORBIDDEN,
        "Only the active Class Teacher for this student's class or a Branch Admin can write comments.",
      );
    }
  }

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

export async function getPrincipalCommentRules(actor: AuthAccountDto, requestedBranchId?: string) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const [settings, activeScale] = await Promise.all([
    prisma.branchSettings.findUnique({
      where: { branchId },
      select: { principalCommentRules: true },
    }),
    prisma.gradingScale.findFirst({
      where: { branchId, status: "ACTIVE" },
      include: { bands: { orderBy: { displayOrder: "asc" } } },
    }),
  ]);

  return {
    rules: parsePrincipalCommentRules(settings?.principalCommentRules),
    activeGradingScale: activeScale
      ? {
          id: activeScale.id,
          name: activeScale.name,
          version: activeScale.version,
          bands: activeScale.bands.map((b) => ({
            gradeLabel: b.gradeLabel,
            minPercentage: Number(b.minPercentage),
            maxPercentage: Number(b.maxPercentage),
            remark: b.remark,
          })),
        }
      : null,
  };
}

export async function upsertPrincipalCommentRules(
  actor: AuthAccountDto,
  input: UpsertPrincipalCommentRulesDto,
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();

  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { id: true, name: true, organizationId: true },
  });
  if (!branch) {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Branch not found");
  }

  const normalizedRules = [...input.rules]
    .map((r) => ({
      gradeLabel: r.gradeLabel?.trim() || null,
      minPercentage: Number(r.minPercentage),
      maxPercentage: Number(r.maxPercentage),
      comment: r.comment.trim(),
    }))
    .sort((a, b) => b.minPercentage - a.minPercentage || b.maxPercentage - a.maxPercentage);

  await prisma.branchSettings.update({
    where: { branchId },
    data: {
      principalCommentRules: normalizedRules as Prisma.InputJsonValue,
    },
  });

  await recordPlatformAudit({
    actorAccountId: actor.id,
    actorUsername: actor.username,
    organizationId: branch.organizationId,
    branchId: branch.id,
    actionType: "REPORT_COMMENT_RULES_UPDATED",
    severity: "INFO",
    targetType: "BRANCH_SETTINGS",
    targetId: branch.id,
    summary: `Configured ${normalizedRules.length} ranged Principal comment rule(s) for ${branch.name}`,
  });

  return { rules: normalizedRules };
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
    const [explicitVer, branchOrg] = await Promise.all([
      tx.reportCardTemplateVersion.findFirst({
        where: { id: requestedTemplateVersionId, branchId },
        select: { id: true, status: true, definition: true },
      }),
      tx.branch.findUnique({
        where: { id: branchId },
        select: { organization: { select: { portalAccentColor: true } } },
      }),
    ]);
    if (!explicitVer || explicitVer.status !== "ACTIVE") {
      throw new ApiHttpError(
        422,
        ERROR_CODES.CONSTRAINT_VIOLATION,
        "Report generation requires an ACTIVE template version in this branch",
      );
    }
    const orgAccent = branchOrg?.organization?.portalAccentColor?.trim();
    if (orgAccent && /^#[0-9a-fA-F]{6}$/.test(orgAccent)) {
      return {
        ...explicitVer,
        definition: {
          ...((explicitVer.definition as Record<string, unknown> | null) ?? {}),
          primaryColor: orgAccent,
        },
      };
    }
    return explicitVer;
  }

  const effective = await resolveEffectiveBranchTemplate(tx, branchId);
  if (effective.activeVersion) {
    return effective.activeVersion;
  }

  const defaultDefinition = {
    showAttendanceSection: false,
    showComments: true,
    showGradingScaleLegend: true,
  };
  const effectiveDef = (effective.effectiveDefinition ?? defaultDefinition) as Prisma.InputJsonValue;

  const existingBaseline = await tx.reportCardTemplateVersion.findFirst({
    where: {
      branchId,
      template: { name: AUTO_PROVISIONED_BASELINE_NAME },
    },
    orderBy: { versionNumber: "desc" },
    select: { id: true, status: true },
  });
  if (existingBaseline) {
    return {
      id: existingBaseline.id,
      status: existingBaseline.status,
      definition: effectiveDef,
    };
  }

  const template = await tx.reportCardTemplate.create({
    data: {
      branchId,
      name: AUTO_PROVISIONED_BASELINE_NAME,
      description: "Auto-provisioned branch standard report card template",
      createdByAccountId: actorId,
    },
  });
  const createdBaseline = await tx.reportCardTemplateVersion.create({
    data: {
      branchId,
      templateId: template.id,
      versionNumber: 1,
      definition: effectiveDef,
      status: "RETIRED",
      activatedAt: null,
      createdByAccountId: actorId,
    },
    select: { id: true, status: true },
  });
  return {
    id: createdBaseline.id,
    status: createdBaseline.status,
    definition: effectiveDef,
  };
}

async function assertBranchResultBillingAllowed(
  db: Parameters<typeof assertOrganizationResultAccessAllowed>[0],
  branchId: string,
  scope?: ResultBillingScope,
) {
  const b = await db.branch.findUnique({
    where: { id: branchId },
    select: { organizationId: true },
  });
  if (b) {
    await assertOrganizationResultAccessAllowed(db, b.organizationId, scope);
  }
}

export async function generateReportBatch(
  actor: AuthAccountDto,
  input: GenerateReportBatchDto,
  options?: { forcePublish?: boolean },
) {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  const prisma = getPrismaClient();
  await assertBranchResultBillingAllowed(prisma, branchId, {
    academicTermId: input.academicTermId,
    academicSessionId: input.academicSessionId,
  });

  const shouldPublish =
    Boolean(options?.forcePublish) ||
    (input.autoPublish && actor.permissions.includes("reports.publish"));

  const prepared = await prisma.$transaction(async (tx) => {
    const branch = await tx.branch.findUniqueOrThrow({
      where: { id: branchId },
      include: { organization: { select: { id: true, name: true, logoUrl: true } } },
    });

    const [tmplVer, branchSettings, resolvedGrading] = await Promise.all([
      resolveOrProvisionActiveTemplateVersionTx(tx, branchId, actor.id, input.templateVersionId),
      tx.branchSettings.findUnique({
        where: { branchId },
        select: {
          showSubjectPosition: true,
          showClassPosition: true,
          principalSignatoryAccountId: true,
          principalCommentRules: true,
        },
      }),
      resolveGradingBandsForSession(tx, branchId).catch(() => ({ bands: [] })),
    ]);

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

    const generatedCards: Array<{
      card: { id: string; [key: string]: unknown };
      storageKey: string;
      pdfPayload: ReportPdfPayload;
    }> = [];

    const principalRules = parsePrincipalCommentRules(branchSettings?.principalCommentRules);
    const showSubjectPos = Boolean(branchSettings?.showSubjectPosition);
    const showClassPos = Boolean(branchSettings?.showClassPosition);
    const positionData =
      input.reportScope === "TERM" && termRecord && (showSubjectPos || showClassPos)
        ? await computeClassPositionsForTerms({
            branchId,
            schoolClassId: input.schoolClassId,
            academicSessionId: resolvedSessionId,
            academicTermIds: [termRecord.id],
            includeSubjectPosition: showSubjectPos,
            includeClassPosition: showClassPos,
          })
        : {
            subjectPositionsByEnrollment: new Map<string, Map<string, RankedPosition>>(),
            classPositionByEnrollment: new Map<string, RankedPosition>(),
          };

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
            assessmentScores: {
              include: {
                assessmentComponent: {
                  select: { code: true, name: true, maxScore: true, displayOrder: true },
                },
              },
            },
            resultSheet: {
              include: {
                assessmentStructure: {
                  include: {
                    components: { orderBy: { displayOrder: "asc" } },
                  },
                },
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
          comments: mergeCommentsWithPrincipalRule(
            comments.map((c) => ({ type: c.commentType, body: c.body })),
            termOverallUnrounded,
            principalRules,
          ),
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
            fileName: formatReportCardFileName({
              studentName: `${student.lastName} ${student.firstName}`,
              className: `${placement.schoolClass.name}${placement.classArm ? ` ${placement.classArm.name}` : ""}`,
              periodLabel: termRecord.name,
            }),
            mimeType: "application/pdf",
            generatedByAccountId: actor.id,
            supersedesId: latestCard?.id ?? null,
          },
        });

        const firstStructureComponents = subjectRows.find(
          (r) => r.resultSheet.assessmentStructure.components.length > 0,
        )?.resultSheet.assessmentStructure.components;

        const enrollmentSubjectPos = positionData.subjectPositionsByEnrollment.get(enrollment.id);
        const enrollmentClassPos = positionData.classPositionByEnrollment.get(enrollment.id) ?? null;
        const termOverallGrade =
          snapshot.termOverallDisplay !== null && resolvedGrading.bands.length > 0
            ? evaluateGradingScale(snapshot.termOverallDisplay, resolvedGrading.bands)
            : null;

        const pdfPayload: ReportPdfPayload = {
          scope: "TERM",
          school: {
            organizationName: branch.organization.name,
            branchName: branch.name,
            address: branch.address,
            phone: branch.phoneNumber,
            logoUrl: branch.organization.logoUrl,
          },
          sessionName: sessionRecord.name,
          periodLabel: termRecord.name,
          termColumns: [{ id: termRecord.id, name: termRecord.name }],
          student: {
            admissionNumber: student.admissionNumber,
            fullName: `${student.lastName} ${student.firstName}`,
            className: snapshot.className,
          },
          summary: {
            overallAverage: snapshot.termOverallDisplay,
            gradeLabel: termOverallGrade?.gradeLabel ?? null,
            gradeRemark: termOverallGrade?.remark ?? null,
            classPosition: enrollmentClassPos?.ordinal ?? null,
            showSubjectPosition: showSubjectPos,
            showClassPosition: showClassPos,
            subjectCount: snapshot.subjects.length,
          },
          assessmentColumns: firstStructureComponents?.map((c) => ({
            code: c.code,
            title: c.name,
            maxScore: Number(c.maxScore),
          })),
          subjects: subjectRows
            .map((r) => {
              const compMap: Record<string, number | null> = {};
              for (const sc of r.assessmentScores) {
                compMap[sc.assessmentComponent.code] =
                  sc.entryStatus === "SCORED" && sc.score !== null ? Number(sc.score) : null;
              }
              const pct = r.percentage !== null ? roundHalfUp2dp(Number(r.percentage)) : null;
              return {
                code: r.resultSheet.classSubject.subject.code,
                name: r.resultSheet.classSubject.subject.name,
                status: r.subjectTermStatus,
                componentScores: compMap,
                termScores: { [termRecord.id]: pct },
                totalScore: r.totalScore !== null ? Number(r.totalScore) : null,
                percentageDisplay: pct,
                gradeLabel: r.gradeLabel,
                gradeRemark: r.gradeRemark,
                subjectPosition:
                  showSubjectPos
                    ? (enrollmentSubjectPos?.get(r.resultSheet.classSubject.subject.code)?.ordinal ??
                      null)
                    : null,
              };
            })
            .sort((a, b) => a.name.localeCompare(b.name)),
          comments: snapshot.comments,
          gradingBands: resolvedGrading.bands.map((b) => ({
            gradeLabel: b.gradeLabel,
            minScore: b.minPercentage,
            maxScore: b.maxPercentage,
            remark: b.remark,
          })),
          templateDefinition: tmplVer.definition as Partial<ReportTemplateDefinitionDto>,
        };

        const publishedCard = shouldPublish ? await publishCardTx(tx, card.id, actor.id) : card;
        generatedCards.push({ card: publishedCard, storageKey, pdfPayload });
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

        const annualAverage =
          annual.overallAverageDisplay !== null ? Number(annual.overallAverageDisplay) : null;
        const annualComments = mergeCommentsWithPrincipalRule([], annualAverage, principalRules);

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
          overallAverageDisplay: annualAverage,
          gradeLabel: annual.gradeLabel,
          gradeRemark: annual.gradeRemark,
          comments: annualComments,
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
            fileName: formatReportCardFileName({
              studentName: `${student.lastName} ${student.firstName}`,
              className: `${placement.schoolClass.name}${placement.classArm ? ` ${placement.classArm.name}` : ""}`,
              periodLabel: `Annual ${sessionRecord.name}`,
            }),
            mimeType: "application/pdf",
            generatedByAccountId: actor.id,
            supersedesId: latestCard?.id ?? null,
          },
        });

        const pdfPayload: ReportPdfPayload = {
          scope: "ANNUAL",
          school: {
            organizationName: branch.organization.name,
            branchName: branch.name,
            address: branch.address,
            phone: branch.phoneNumber,
            logoUrl: branch.organization.logoUrl,
          },
          sessionName: sessionRecord.name,
          periodLabel: `Annual Result · ${sessionRecord.name}`,
          student: {
            admissionNumber: student.admissionNumber,
            fullName: `${student.lastName} ${student.firstName}`,
            className: snapshot.className,
          },
          summary: {
            overallAverage: snapshot.overallAverageDisplay,
            gradeLabel: snapshot.gradeLabel,
            gradeRemark: snapshot.gradeRemark,
            showSubjectPosition: false,
            showClassPosition: false,
            subjectCount: snapshot.subjects.length,
          },
          subjects: snapshot.subjects
            .map((s) => ({
              code: s.subjectCode,
              name: s.subjectName,
              status: "SCORED",
              termCount: s.eligibleTermCount,
              percentageDisplay: s.cumulativeAverageDisplay,
              gradeLabel: s.gradeLabel,
              gradeRemark: s.gradeRemark,
            }))
            .sort((a, b) => a.name.localeCompare(b.name)),
          comments: annualComments,
          gradingBands: resolvedGrading.bands.map((b) => ({
            gradeLabel: b.gradeLabel,
            minScore: b.minPercentage,
            maxScore: b.maxPercentage,
            remark: b.remark,
          })),
          templateDefinition: tmplVer.definition as Partial<ReportTemplateDefinitionDto>,
        };

        const publishedCard = shouldPublish ? await publishCardTx(tx, card.id, actor.id) : card;
        generatedCards.push({ card: publishedCard, storageKey, pdfPayload });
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

    return {
      batch: completedBatch,
      generatedCards,
      logoUrl: branch.organization.logoUrl,
      principalSignatoryAccountId: branchSettings?.principalSignatoryAccountId ?? null,
      resolvedSessionId,
    };
  });

  const assets = await resolveReportPdfAssets({
    branchId,
    schoolClassId: input.schoolClassId,
    academicSessionId: prepared.resolvedSessionId,
    logoUrl: prepared.logoUrl,
    principalSignatoryAccountId: prepared.principalSignatoryAccountId,
  });

  // Persist PDF binaries outside DB transaction and update recorded byte counts
  const finalCards = [];
  for (const item of prepared.generatedCards) {
    const buf = await renderReportCardPdf({
      ...item.pdfPayload,
      school: { ...item.pdfPayload.school, logoBuffer: assets.logoBuffer },
      signatories: assets.signatories,
    });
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
  const branchRow = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { organizationId: true },
  });
  const lifecycle = branchRow
    ? await getOrganizationBillingLifecycleState(prisma, branchRow.organizationId)
    : null;
  const blockedPeriodCodes = new Set(lifecycle?.blockedPeriodCodes ?? []);

  const [cards, sessionLockedMap] = await Promise.all([
    prisma.generatedReportCard.findMany({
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
        academicTerm: { select: { id: true, name: true, sequenceNumber: true } },
        academicSession: { select: { id: true, name: true, startDate: true } },
      },
      orderBy: { generatedAt: "desc" },
    }),
    (async () => {
      const lockedSessions = new Set<string>();
      if (blockedPeriodCodes.size === 0) return lockedSessions;
      const terms = await prisma.academicTerm.findMany({
        where: { branchId, status: { in: ["ACTIVE", "COMPLETED"] } },
        select: {
          academicSessionId: true,
          sequenceNumber: true,
          academicSession: { select: { startDate: true } },
        },
      });
      for (const t of terms) {
        const code = buildBillingPeriodCodeForTerm(t.academicSession.startDate, t.sequenceNumber);
        if (blockedPeriodCodes.has(code)) {
          lockedSessions.add(t.academicSessionId);
        }
      }
      return lockedSessions;
    })(),
  ]);

  return cards.map((c) => {
    const isLocked =
      Boolean(lifecycle?.organizationSuspended) ||
      (c.reportScope === "TERM" && c.academicTerm && c.academicSession
        ? blockedPeriodCodes.has(
            buildBillingPeriodCodeForTerm(c.academicSession.startDate, c.academicTerm.sequenceNumber),
          )
        : Boolean(c.academicSessionId && sessionLockedMap.has(c.academicSessionId)));

    return {
      ...c,
      billingLocked: isLocked,
      fileSizeBytes: c.fileSizeBytes !== null ? Number(c.fileSizeBytes) : null,
    };
  });
}

export async function publishReportCard(
  actor: AuthAccountDto,
  cardId: string,
  requestedBranchId?: string,
) {
  const branchId = await resolveOperationalBranchId(actor, requestedBranchId);
  const prisma = getPrismaClient();

  const targetMeta = await prisma.generatedReportCard.findFirst({
    where: { id: cardId, branchId },
    select: { academicTermId: true, academicSessionId: true },
  });
  if (targetMeta) {
    await assertBranchResultBillingAllowed(prisma, branchId, {
      academicTermId: targetMeta.academicTermId,
      academicSessionId: targetMeta.academicSessionId,
    });
  }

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

  const [branch, enrollment, branchSettings, effectiveTemplate] = await Promise.all([
    prisma.branch.findUnique({
      where: { id: branchId },
      select: {
        name: true,
        address: true,
        phoneNumber: true,
        organization: { select: { name: true, logoUrl: true } },
      },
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
      select: {
        showSubjectPosition: true,
        showClassPosition: true,
        principalSignatoryAccountId: true,
        principalCommentRules: true,
      },
    }),
    resolveEffectiveBranchTemplate(prisma, branchId),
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
  const [subjectResults, comments] = await Promise.all([
    prisma.studentSubjectResult.findMany({
      where: {
        branchId,
        studentEnrollmentId: enrollment.id,
        resultSheet: {
          academicTermId: { in: selectedTerms.map((t) => t.id) },
          status: "PUBLISHED",
        },
      },
      include: {
        assessmentScores: {
          include: {
            assessmentComponent: {
              select: { code: true, name: true, maxScore: true, displayOrder: true },
            },
          },
        },
        resultSheet: {
          include: {
            academicTerm: { select: { id: true, name: true, sequenceNumber: true } },
            assessmentStructure: {
              include: { components: { orderBy: { displayOrder: "asc" } } },
            },
            classSubject: { include: { subject: { select: { id: true, name: true, code: true } } } },
          },
        },
      },
      orderBy: { resultSheet: { academicTerm: { sequenceNumber: "asc" } } },
    }),
    prisma.reportCardComment.findMany({
      where: {
        studentEnrollmentId: enrollment.id,
        academicTermId: { in: selectedTerms.map((t) => t.id) },
      },
      orderBy: { updatedAt: "desc" },
      select: { commentType: true, body: true },
    }),
  ]);

  const uniqueCommentsByType = new Map<string, { type: string; body: string }>();
  for (const c of comments) {
    if (!uniqueCommentsByType.has(c.commentType)) {
      uniqueCommentsByType.set(c.commentType, { type: c.commentType, body: c.body });
    }
  }

  const bySubject = new Map<
    string,
    {
      code: string;
      name: string;
      percentages: number[];
      singleScore: number | null;
      componentScores: Record<string, number | null>;
      termScores: Record<string, number | null>;
    }
  >();

  const focusTerm =
    selectedTerms.find((t) => t.status === "ACTIVE") ?? selectedTerms[selectedTerms.length - 1]!;

  for (const row of subjectResults) {
    if (row.subjectTermStatus !== "SCORED" || row.percentage === null) continue;
    const sub = row.resultSheet.classSubject.subject;
    const entry = bySubject.get(sub.id) ?? {
      code: sub.code,
      name: sub.name,
      percentages: [],
      singleScore: null,
      componentScores: {},
      termScores: {},
    };
    const pctNum = Number(row.percentage);
    entry.percentages.push(pctNum);
    entry.termScores[row.resultSheet.academicTerm.id] = roundHalfUp2dp(pctNum);
    if (row.resultSheet.academicTerm.id === focusTerm.id) {
      if (row.totalScore !== null) {
        entry.singleScore = Number(row.totalScore);
      }
      for (const sc of row.assessmentScores) {
        entry.componentScores[sc.assessmentComponent.code] =
          sc.entryStatus === "SCORED" && sc.score !== null ? Number(sc.score) : null;
      }
    }
    bySubject.set(sub.id, entry);
  }

  const subjectRowsPayload: ReportPdfPayload["subjects"] = [];
  for (const item of [...bySubject.values()].sort((a, b) => a.name.localeCompare(b.name))) {
    const rawAvg = item.percentages.reduce((s, p) => s + p, 0) / item.percentages.length;
    const avgDisplay = roundHalfUp2dp(rawAvg);
    const grade = bands.length > 0 ? evaluateGradingScale(avgDisplay, bands) : null;
    subjectRowsPayload.push({
      code: item.code,
      name: item.name,
      status: "SCORED",
      componentScores:
        Object.keys(item.componentScores).length > 0 ? item.componentScores : undefined,
      termScores: item.termScores,
      totalScore: item.singleScore,
      termCount: item.percentages.length,
      totalSelectedTerms: selectedTerms.length,
      percentageDisplay: avgDisplay,
      gradeLabel: grade?.gradeLabel ?? null,
      gradeRemark: grade?.remark ?? null,
      subjectPosition: showSubPos ? (mySubjectPositions?.get(item.code)?.ordinal ?? null) : null,
    });
  }

  const rawOverallUnrounded =
    subjectRowsPayload.length > 0
      ? subjectRowsPayload.reduce((sum, s) => sum + (s.percentageDisplay ?? 0), 0) /
        subjectRowsPayload.length
      : null;
  const overallDisplay =
    rawOverallUnrounded !== null ? roundHalfUp2dp(rawOverallUnrounded) : null;
  const overallGrade =
    overallDisplay !== null && bands.length > 0
      ? evaluateGradingScale(overallDisplay, bands)
      : null;
  const principalRules = parsePrincipalCommentRules(branchSettings?.principalCommentRules);
  const resolvedComments = mergeCommentsWithPrincipalRule(
    [...uniqueCommentsByType.values()],
    rawOverallUnrounded,
    principalRules,
  );

  const periodLabel = selectedTerms.map((t) => t.name).join(" + ");

  const classLabel = `${placement.schoolClass.name}${placement.classArm ? ` (${placement.classArm.name})` : ""}`;
  const fullName = `${enrollment.student.lastName} ${enrollment.student.firstName}`;
  const focusTermComponents =
    subjectResults.find(
      (r) =>
        r.resultSheet.academicTerm.id === focusTerm.id &&
        r.resultSheet.assessmentStructure.components.length > 0,
    )?.resultSheet.assessmentStructure.components ??
    subjectResults.find((r) => r.resultSheet.assessmentStructure.components.length > 0)?.resultSheet
      .assessmentStructure.components;

  const assets = await resolveReportPdfAssets({
    branchId,
    schoolClassId: placement.schoolClassId,
    academicSessionId: enrollment.academicSessionId,
    logoUrl: branch.organization.logoUrl,
    principalSignatoryAccountId: branchSettings?.principalSignatoryAccountId ?? null,
  });

  const payload: ReportPdfPayload = {
    scope: selectedTerms.length === 1 ? "TERM" : "CUSTOM",
    school: {
      organizationName: branch.organization.name,
      branchName: branch.name,
      address: branch.address,
      phone: branch.phoneNumber,
      logoUrl: branch.organization.logoUrl,
      logoBuffer: assets.logoBuffer,
    },
    sessionName: enrollment.academicSession.name,
    periodLabel,
    activeTermId: focusTerm.id,
    activeTermName: focusTerm.name,
    termColumns: selectedTerms.map((t) => ({ id: t.id, name: t.name })),
    student: {
      admissionNumber: enrollment.student.admissionNumber,
      fullName,
      className: classLabel,
    },
    summary: {
      overallAverage: overallDisplay,
      gradeLabel: overallGrade?.gradeLabel ?? null,
      gradeRemark: overallGrade?.remark ?? null,
      classPosition: showClsPos ? (myClassPosition?.ordinal ?? null) : null,
      showSubjectPosition: showSubPos,
      showClassPosition: showClsPos,
      subjectCount: subjectRowsPayload.length,
    },
    assessmentColumns: focusTermComponents?.map((c) => ({
      code: c.code,
      title: c.name,
      maxScore: Number(c.maxScore),
    })),
    subjects: subjectRowsPayload,
    comments: resolvedComments,
    gradingBands: bands.map((b) => ({
      gradeLabel: b.gradeLabel,
      minScore: b.minPercentage,
      maxScore: b.maxPercentage,
      remark: b.remark,
    })),
    signatories: assets.signatories,
    templateDefinition: effectiveTemplate.effectiveDefinition,
  };

  return {
    buffer: await renderReportCardPdf(payload),
    fileName: formatReportCardFileName({
      studentName: fullName,
      className: classLabel,
      periodLabel: selectedTerms.map((t) => t.name).join(" "),
      fallback: enrollment.student.admissionNumber,
    }),
  };
}

export async function generateCustomStudentReportPdf(
  actor: AuthAccountDto,
  input: GenerateCustomStudentReportPdfDto,
): Promise<{ buffer: Buffer; fileName: string }> {
  const branchId = await resolveOperationalBranchId(actor, input.branchId);
  await assertBranchResultBillingAllowed(getPrismaClient(), branchId, {
    academicTermIds: input.academicTermIds,
  });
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
    select: {
      id: true,
      fileStorageKey: true,
      fileName: true,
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
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Report card PDF not available");
  }
  await assertBranchResultBillingAllowed(prisma, branchId, {
    academicTermId: card.academicTermId,
    academicSessionId: card.academicSessionId,
  });

  return {
    ...createSignedReportDownloadPath(card.id),
    fileName: resolveCardDownloadFileName(card),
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
    select: {
      id: true,
      branchId: true,
      reportScope: true,
      academicTermId: true,
      academicSessionId: true,
      studentEnrollmentId: true,
      contentSnapshot: true,
      fileStorageKey: true,
      fileName: true,
      mimeType: true,
      status: true,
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
      branch: {
        select: {
          organizationId: true,
          name: true,
          address: true,
          phoneNumber: true,
          organization: { select: { name: true, logoUrl: true } },
        },
      },
    },
  });

  if (!card || !card.fileStorageKey || card.status === "REVOKED") {
    throw new ApiHttpError(404, ERROR_CODES.NOT_FOUND, "Report card PDF unavailable");
  }
  await assertOrganizationResultAccessAllowed(prisma, card.branch.organizationId, {
    academicTermId: card.academicTermId,
    academicSessionId: card.academicSessionId,
  });

  // Always render live published subject/assessment breakdown for TERM cards so downloaded cards match portal & custom PDFs
  if (card.reportScope === "TERM" && card.academicTermId) {
    try {
      const livePdf = await buildCustomStudentReportPdfForEnrollment({
        branchId: card.branchId,
        studentEnrollmentId: card.studentEnrollmentId,
        academicTermIds: [card.academicTermId],
      });
      return {
        buffer: livePdf.buffer,
        fileName: resolveCardDownloadFileName(card),
        mimeType: card.mimeType ?? "application/pdf",
      };
    } catch {
      // Fall back to stored contentSnapshot below if live enrollment/term data is incomplete
    }
  }

  const snap = card.contentSnapshot as Record<string, unknown> | null;
  if (snap && typeof snap === "object" && Array.isArray(snap.subjects)) {
    const [effectiveTemplate, branchSettings, resolvedGrading, placement] = await Promise.all([
      resolveEffectiveBranchTemplate(prisma, card.branchId),
      prisma.branchSettings.findUnique({
        where: { branchId: card.branchId },
        select: {
          showSubjectPosition: true,
          showClassPosition: true,
          principalSignatoryAccountId: true,
          principalCommentRules: true,
        },
      }),
      resolveGradingBandsForSession(prisma, card.branchId).catch(() => ({ bands: [] })),
      prisma.studentClassPlacement.findFirst({
        where: { studentEnrollmentId: card.studentEnrollmentId, effectiveTo: null },
        orderBy: { effectiveFrom: "desc" },
        select: { schoolClassId: true },
      }),
    ]);

    const principalRules = parsePrincipalCommentRules(branchSettings?.principalCommentRules);
    const showSubjectPos = Boolean(branchSettings?.showSubjectPosition);
    const showClassPos = Boolean(branchSettings?.showClassPosition);
    let subjectPositions: Map<string, RankedPosition> | undefined;
    let classPosition: RankedPosition | null = null;

    if (
      card.reportScope === "TERM" &&
      card.academicTermId &&
      card.academicSessionId &&
      (showSubjectPos || showClassPos) &&
      placement
    ) {
      const posData = await computeClassPositionsForTerms({
        branchId: card.branchId,
        schoolClassId: placement.schoolClassId,
        academicSessionId: card.academicSessionId,
        academicTermIds: [card.academicTermId],
        includeSubjectPosition: showSubjectPos,
        includeClassPosition: showClassPos,
      });
      subjectPositions = posData.subjectPositionsByEnrollment.get(card.studentEnrollmentId);
      classPosition = posData.classPositionByEnrollment.get(card.studentEnrollmentId) ?? null;
    }

    const assets =
      placement && card.academicSessionId
        ? await resolveReportPdfAssets({
            branchId: card.branchId,
            schoolClassId: placement.schoolClassId,
            academicSessionId: card.academicSessionId,
            logoUrl: card.branch.organization.logoUrl,
            principalSignatoryAccountId: branchSettings?.principalSignatoryAccountId ?? null,
          })
        : {
            logoBuffer: await resolveLocalMediaBuffer(card.branch.organization.logoUrl),
            signatories: {},
          };

    const snapStudent = (snap.student ?? {}) as { admissionNumber?: string; fullName?: string };
    const snapSubjects = snap.subjects as Array<Record<string, unknown>>;
    const snapComments = Array.isArray(snap.comments)
      ? (snap.comments as Array<{ type: string; body: string }>)
      : [];

    const overallVal =
      card.reportScope === "ANNUAL"
        ? typeof snap.overallAverageDisplay === "number"
          ? snap.overallAverageDisplay
          : null
        : typeof snap.termOverallDisplay === "number"
          ? snap.termOverallDisplay
          : null;
    const computedTermGrade =
      card.reportScope === "TERM" && overallVal !== null && resolvedGrading.bands.length > 0
        ? evaluateGradingScale(overallVal, resolvedGrading.bands)
        : null;

    const termIdKey = card.academicTermId ?? "term";
    const termColName =
      card.reportScope === "ANNUAL"
        ? String(snap.sessionName ?? "Annual")
        : String(snap.termName ?? "Term");

    const payload: ReportPdfPayload = {
      scope: card.reportScope === "ANNUAL" ? "ANNUAL" : "TERM",
      school: {
        organizationName:
          card.branch.organization.name || String(snap.organizationName ?? "School"),
        branchName: card.branch.name || String(snap.branchName ?? "Branch"),
        address: card.branch.address,
        phone: card.branch.phoneNumber,
        logoUrl: card.branch.organization.logoUrl,
        logoBuffer: assets.logoBuffer,
      },
      sessionName: String(snap.sessionName ?? ""),
      periodLabel:
        card.reportScope === "ANNUAL"
          ? `Annual Result · ${String(snap.sessionName ?? "")}`
          : String(snap.termName ?? "Term Report"),
      termColumns:
        card.reportScope === "TERM" ? [{ id: termIdKey, name: termColName }] : undefined,
      student: {
        admissionNumber: String(snapStudent.admissionNumber ?? ""),
        fullName: String(snapStudent.fullName ?? ""),
        className: String(snap.className ?? ""),
      },
      summary: {
        overallAverage: overallVal,
        gradeLabel:
          typeof snap.gradeLabel === "string"
            ? snap.gradeLabel
            : (computedTermGrade?.gradeLabel ?? null),
        gradeRemark:
          typeof snap.gradeRemark === "string"
            ? snap.gradeRemark
            : (computedTermGrade?.remark ?? null),
        classPosition: showClassPos ? (classPosition?.ordinal ?? null) : null,
        showSubjectPosition: card.reportScope === "TERM" && showSubjectPos,
        showClassPosition: card.reportScope === "TERM" && showClassPos,
        subjectCount: snapSubjects.length,
      },
      subjects: snapSubjects
        .map((s) => {
          const code = String(s.subjectCode ?? "");
          const pct =
            card.reportScope === "ANNUAL"
              ? typeof s.cumulativeAverageDisplay === "number"
                ? s.cumulativeAverageDisplay
                : null
              : typeof s.percentageDisplay === "number"
                ? s.percentageDisplay
                : null;
          return {
            code,
            name: String(s.subjectName ?? ""),
            status: String(s.status ?? "SCORED"),
            termScores: card.reportScope === "TERM" ? { [termIdKey]: pct } : undefined,
            totalScore: typeof s.totalScore === "number" ? s.totalScore : null,
            termCount: typeof s.eligibleTermCount === "number" ? s.eligibleTermCount : null,
            percentageDisplay: pct,
            gradeLabel: typeof s.gradeLabel === "string" ? s.gradeLabel : null,
            gradeRemark: typeof s.gradeRemark === "string" ? s.gradeRemark : null,
            subjectPosition:
              card.reportScope === "TERM" && showSubjectPos
                ? (subjectPositions?.get(code)?.ordinal ?? null)
                : null,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
      comments: mergeCommentsWithPrincipalRule(
        snapComments,
        overallVal,
        parsePrincipalCommentRules(branchSettings?.principalCommentRules),
      ),
      gradingBands: resolvedGrading.bands.map((b) => ({
        gradeLabel: b.gradeLabel,
        minScore: b.minPercentage,
        maxScore: b.maxPercentage,
        remark: b.remark,
      })),
      signatories: assets.signatories,
      templateDefinition: effectiveTemplate.effectiveDefinition,
    };

    const buffer = await renderReportCardPdf(payload);
    return {
      buffer,
      fileName: resolveCardDownloadFileName(card),
      mimeType: card.mimeType ?? "application/pdf",
    };
  }

  const buffer = await readReportPdfArtifact(card.fileStorageKey);
  return {
    buffer,
    fileName: resolveCardDownloadFileName(card),
    mimeType: card.mimeType ?? "application/pdf",
  };
}
