import { z } from "zod";

export const reportTemplateDefinitionSchema = z.object({
  mode: z.enum(["preset", "custom"]).default("preset"),
  preset: z.enum(["modern", "classic", "minimal", "detailed"]).default("modern"),
  primaryColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Primary color must be a valid hex color (e.g. #1e3a8a)")
    .default("#1e3a8a"),
  motto: z.string().trim().max(180).optional(),
  headerSubtitle: z.string().trim().max(180).optional(),
  footerNote: z.string().trim().max(300).optional(),
  classTeacherSignatureLabel: z.string().trim().max(80).default("Class Teacher's Signature"),
  principalSignatureLabel: z.string().trim().max(80).default("Principal / Head of School"),
  showAttendanceSection: z.boolean().default(false),
  showComments: z.boolean().default(true),
  showGradingScaleLegend: z.boolean().default(true),
  showGradeRemark: z.boolean().default(true),
  customPdfScript: z.string().max(100_000).optional(),
});
export type ReportTemplateDefinitionDto = z.infer<typeof reportTemplateDefinitionSchema>;

export const createReportTemplateSchema = z.object({
  branchId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional(),
  definition: reportTemplateDefinitionSchema.default({
    mode: "preset",
    preset: "modern",
    primaryColor: "#1e3a8a",
    classTeacherSignatureLabel: "Class Teacher's Signature",
    principalSignatureLabel: "Principal / Head of School",
    showAttendanceSection: false,
    showComments: true,
    showGradingScaleLegend: true,
    showGradeRemark: true,
  }),
});
export type CreateReportTemplateDto = z.infer<typeof createReportTemplateSchema>;

export const upsertBranchReportTemplateSchema = z.object({
  branchId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(120).default("Branch Official Report Card"),
  description: z.string().trim().max(500).optional(),
  activate: z.boolean().default(true),
  definition: reportTemplateDefinitionSchema,
});
export type UpsertBranchReportTemplateDto = z.infer<typeof upsertBranchReportTemplateSchema>;

export const previewSampleTemplateSchema = z.object({
  branchId: z.string().uuid().optional(),
  definition: reportTemplateDefinitionSchema.optional(),
});
export type PreviewSampleTemplateDto = z.infer<typeof previewSampleTemplateSchema>;

export const upsertOrganizationReportTemplateSchema = z.object({
  organizationId: z.string().uuid().optional(),
  definition: reportTemplateDefinitionSchema,
});
export type UpsertOrganizationReportTemplateDto = z.infer<
  typeof upsertOrganizationReportTemplateSchema
>;

export const previewOrganizationSampleTemplateSchema = z.object({
  organizationId: z.string().uuid().optional(),
  definition: reportTemplateDefinitionSchema.optional(),
});
export type PreviewOrganizationSampleTemplateDto = z.infer<
  typeof previewOrganizationSampleTemplateSchema
>;

export const upsertReportCommentSchema = z.object({
  branchId: z.string().uuid().optional(),
  studentEnrollmentId: z.string().uuid(),
  academicTermId: z.string().uuid(),
  commentType: z.enum(["CLASS_TEACHER", "BRANCH_HEAD", "GENERAL"]),
  body: z.string().trim().min(1).max(1000),
});
export type UpsertReportCommentDto = z.infer<typeof upsertReportCommentSchema>;

export const principalCommentRuleSchema = z
  .object({
    gradeLabel: z.string().trim().max(20).nullable().optional(),
    minPercentage: z.number().min(0).max(100),
    maxPercentage: z.number().min(0).max(100),
    comment: z.string().trim().min(1).max(1000),
  })
  .refine((val) => val.minPercentage <= val.maxPercentage, {
    message: "Minimum percentage cannot exceed maximum percentage",
  });
export type PrincipalCommentRuleDto = z.infer<typeof principalCommentRuleSchema>;

export const upsertPrincipalCommentRulesSchema = z.object({
  branchId: z.string().uuid().optional(),
  rules: z.array(principalCommentRuleSchema).max(30),
});
export type UpsertPrincipalCommentRulesDto = z.infer<typeof upsertPrincipalCommentRulesSchema>;

export const generateReportBatchSchema = z
  .object({
    branchId: z.string().uuid().optional(),
    reportScope: z.enum(["TERM", "ANNUAL"]),
    academicSessionId: z.string().uuid().optional(),
    academicTermId: z.string().uuid().optional(),
    schoolClassId: z.string().uuid(),
    classArmId: z.string().uuid().nullable().optional(),
    templateVersionId: z.string().uuid().optional(),
    autoPublish: z.boolean().default(false),
    allowPartial: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
    if (val.reportScope === "TERM" && !val.academicTermId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "academicTermId is required for TERM report generation",
        path: ["academicTermId"],
      });
    }
    if (val.reportScope === "ANNUAL" && !val.academicSessionId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "academicSessionId is required for ANNUAL report generation",
        path: ["academicSessionId"],
      });
    }
  });
export type GenerateReportBatchDto = z.infer<typeof generateReportBatchSchema>;

export const revokeReportCardSchema = z.object({
  reason: z.string().trim().min(3, "Mandatory revocation reason required").max(500),
});
export type RevokeReportCardDto = z.infer<typeof revokeReportCardSchema>;

export const classReleaseReportSchema = z.object({
  branchId: z.string().uuid().optional(),
  academicTermId: z.string().uuid(),
  schoolClassId: z.string().uuid(),
  classArmId: z.string().uuid().nullable().optional(),
});
export type ClassReleaseReportDto = z.infer<typeof classReleaseReportSchema>;

export const generateCustomStudentReportPdfSchema = z.object({
  branchId: z.string().uuid().optional(),
  studentEnrollmentId: z.string().uuid(),
  academicTermIds: z.array(z.string().uuid()).min(1, "Select at least one academic term"),
  includeSubjectPosition: z.boolean().optional(),
  includeClassPosition: z.boolean().optional(),
});
export type GenerateCustomStudentReportPdfDto = z.infer<
  typeof generateCustomStudentReportPdfSchema
>;
