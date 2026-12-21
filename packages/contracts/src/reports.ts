import { z } from "zod";

export const createReportTemplateSchema = z.object({
  branchId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional(),
  definition: z
    .object({
      showAttendanceSection: z.boolean().default(false),
      showComments: z.boolean().default(true),
      showGradingScaleLegend: z.boolean().default(true),
      headerSubtitle: z.string().trim().max(180).optional(),
      footerNote: z.string().trim().max(300).optional(),
    })
    .default({
      showAttendanceSection: false,
      showComments: true,
      showGradingScaleLegend: true,
    }),
});
export type CreateReportTemplateDto = z.infer<typeof createReportTemplateSchema>;

export const upsertReportCommentSchema = z.object({
  branchId: z.string().uuid().optional(),
  studentEnrollmentId: z.string().uuid(),
  academicTermId: z.string().uuid(),
  commentType: z.enum(["CLASS_TEACHER", "BRANCH_HEAD", "GENERAL"]),
  body: z.string().trim().min(1).max(1000),
});
export type UpsertReportCommentDto = z.infer<typeof upsertReportCommentSchema>;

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
