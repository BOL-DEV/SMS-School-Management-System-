import { z } from "zod";

export const gradingBandInputSchema = z.object({
  minPercentage: z.number().min(0).max(100),
  maxPercentage: z.number().min(0).max(100),
  gradeLabel: z.string().trim().min(1).max(20),
  remark: z.string().trim().max(150).optional(),
  displayOrder: z.number().int().min(1),
});

export const createGradingScaleSchema = z.object({
  branchId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(100),
  version: z.number().int().min(1).optional(),
  activateImmediately: z.boolean().default(false),
  exclusive: z.boolean().default(false),
  bands: z.array(gradingBandInputSchema).min(1),
});
export type CreateGradingScaleDto = z.infer<typeof createGradingScaleSchema>;

export const assessmentComponentInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  code: z.string().trim().toUpperCase().min(1).max(40),
  maxScore: z.number().positive(),
  displayOrder: z.number().int().min(1),
  isRequired: z.boolean().default(true),
});

export const createAssessmentStructureSchema = z.object({
  branchId: z.string().uuid().optional(),
  classSubjectId: z.string().uuid(),
  academicTermId: z.string().uuid(),
  gradingScaleId: z.string().uuid(),
  name: z.string().trim().max(100).optional(),
  components: z.array(assessmentComponentInputSchema).min(1),
});
export type CreateAssessmentStructureDto = z.infer<typeof createAssessmentStructureSchema>;

export const applyBranchStandardAssessmentSchema = z.object({
  branchId: z.string().uuid().optional(),
  academicTermId: z.string().uuid(),
  gradingScaleId: z.string().uuid(),
  name: z.string().trim().max(100).optional(),
  components: z.array(assessmentComponentInputSchema).min(1).max(10),
  classSubjectIds: z.array(z.string().uuid()).min(1).optional(),
});
export type ApplyBranchStandardAssessmentDto = z.infer<
  typeof applyBranchStandardAssessmentSchema
>;
