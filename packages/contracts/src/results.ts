import { z } from "zod";
import { assessmentEntryStatusSchema } from "./api.js";

export const initializeResultSheetSchema = z.object({
  branchId: z.string().uuid().optional(),
  classSubjectId: z.string().uuid(),
  academicTermId: z.string().uuid(),
  classArmId: z.string().uuid().nullable().optional(),
  assessmentStructureId: z.string().uuid(),
});
export type InitializeResultSheetDto = z.infer<typeof initializeResultSheetSchema>;

export const openOrEnsureResultSheetSchema = z.object({
  branchId: z.string().uuid().optional(),
  classSubjectId: z.string().uuid(),
  academicTermId: z.string().uuid().optional(),
});
export type OpenOrEnsureResultSheetDto = z.infer<typeof openOrEnsureResultSheetSchema>;

export const scoreEntryInputSchema = z
  .object({
    studentSubjectResultId: z.string().uuid(),
    assessmentComponentId: z.string().uuid(),
    entryStatus: assessmentEntryStatusSchema,
    score: z.number().min(0).nullable(),
    teacherRemark: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.entryStatus === "SCORED" && val.score === null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Numeric score is required when entryStatus is SCORED",
        path: ["score"],
      });
    }
    if (val.entryStatus !== "SCORED" && val.score !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "score must be null when entryStatus is not SCORED",
        path: ["score"],
      });
    }
  });

export const saveResultScoresSchema = z.object({
  entries: z.array(scoreEntryInputSchema).min(1),
  reason: z.string().trim().max(500).optional(),
});
export type SaveResultScoresDto = z.infer<typeof saveResultScoresSchema>;

export const submitResultSheetSchema = z.object({
  submissionNote: z.string().trim().max(500).optional(),
});

export const reviewResultSheetSchema = z.object({
  decision: z.enum(["APPROVED", "RETURNED_FOR_CORRECTION"]),
  reviewNote: z.string().trim().max(500).optional(),
  publishImmediately: z.boolean().default(true),
});

export const reopenResultSheetSchema = z.object({
  reason: z.string().trim().min(3, "A reason is required to reopen published results").max(500),
});
