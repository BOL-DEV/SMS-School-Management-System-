import { z } from "zod";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createAcademicSessionSchema = z.object({
  branchId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().max(50).optional(),
  startDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
  endDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
});
export type CreateAcademicSessionDto = z.infer<typeof createAcademicSessionSchema>;

export const activateSessionSchema = z.object({
  completePreviousActive: z.boolean().default(false),
});

export const createAcademicTermSchema = z.object({
  name: z.string().trim().min(2).max(80),
  sequenceNumber: z.number().int().min(1).max(12),
  startDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
  endDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
  isPromotionTerm: z.boolean().default(false),
});
export type CreateAcademicTermDto = z.infer<typeof createAcademicTermSchema>;

export const createSchoolClassSchema = z.object({
  branchId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(80),
  code: z.string().trim().toUpperCase().min(1).max(40),
  displayOrder: z.number().int().min(0).max(500).optional(),
});
export type CreateSchoolClassDto = z.infer<typeof createSchoolClassSchema>;

export const updateSchoolClassSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  displayOrder: z.number().int().min(0).max(500).nullable().optional(),
  status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
});

export const createClassArmSchema = z.object({
  name: z.string().trim().min(1).max(60),
  code: z.string().trim().toUpperCase().max(40).optional(),
  displayOrder: z.number().int().min(0).max(500).optional(),
});
export type CreateClassArmDto = z.infer<typeof createClassArmSchema>;

export const createSubjectSchema = z.object({
  branchId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(100),
  code: z.string().trim().toUpperCase().min(1).max(40),
  description: z.string().trim().max(500).optional(),
});
export type CreateSubjectDto = z.infer<typeof createSubjectSchema>;

export const assignClassSubjectSchema = z.object({
  branchId: z.string().uuid().optional(),
  schoolClassId: z.string().uuid(),
  subjectId: z.string().uuid(),
  academicSessionId: z.string().uuid(),
  displayOrder: z.number().int().min(0).max(500).optional(),
});
export type AssignClassSubjectDto = z.infer<typeof assignClassSubjectSchema>;
