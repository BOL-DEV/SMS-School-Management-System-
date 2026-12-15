import { z } from "zod";

export const resolveExceptionSchema = z
  .object({
    branchId: z.string().uuid().optional(),
    resolutionStatus: z.enum(["SCORED", "EXEMPTED", "NOT_APPLICABLE"]),
    componentScores: z
      .array(
        z.object({
          assessmentComponentId: z.string().uuid(),
          score: z.number().min(0),
        }),
      )
      .optional(),
    reason: z.string().trim().min(3, "Mandatory audit reason required").max(500),
  })
  .superRefine((val, ctx) => {
    if (val.resolutionStatus === "SCORED" && (!val.componentScores || val.componentScores.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "componentScores are required when resolving exception to SCORED",
        path: ["componentScores"],
      });
    }
  });
export type ResolveExceptionDto = z.infer<typeof resolveExceptionSchema>;

export const releaseCumulativeSchema = z.object({
  branchId: z.string().uuid().optional(),
  academicSessionId: z.string().uuid(),
  throughTermSequence: z.number().int().min(1),
});

export const finalizeAnnualResultSchema = z.object({
  branchId: z.string().uuid().optional(),
  academicSessionId: z.string().uuid(),
  studentEnrollmentIds: z.array(z.string().uuid()).min(1).optional(),
  gradingScaleId: z.string().uuid().optional(),
  reason: z.string().trim().max(500).optional(),
});
export type FinalizeAnnualResultDto = z.infer<typeof finalizeAnnualResultSchema>;
