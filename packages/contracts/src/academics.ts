import { z } from "zod";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createAcademicSessionSchema = z.object({
  branchId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().max(50).optional(),
  startDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
  endDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
  activateImmediately: z.boolean().default(false).optional(),
});
export type CreateAcademicSessionDto = z.infer<typeof createAcademicSessionSchema>;

export const updateAcademicSessionSchema = z
  .object({
    name: z.string().trim().min(2).max(100).optional(),
    startDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format").optional(),
    endDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format").optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one session field to update",
  });
export type UpdateAcademicSessionDto = z.infer<typeof updateAcademicSessionSchema>;

export const activateSessionSchema = z.object({
  completePreviousActive: z.boolean().default(false),
});

export const createAcademicTermSchema = z.object({
  name: z.string().trim().min(2).max(80),
  sequenceNumber: z.number().int().min(1).max(12).optional(),
  startDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
  endDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
  isPromotionTerm: z.boolean().default(false),
});
export type CreateAcademicTermDto = z.infer<typeof createAcademicTermSchema>;

export const updateAcademicTermSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    sequenceNumber: z.number().int().min(1).max(12).optional(),
    startDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format").optional(),
    endDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format").optional(),
    isPromotionTerm: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one term field to update",
  });
export type UpdateAcademicTermDto = z.infer<typeof updateAcademicTermSchema>;

export const createSchoolClassSchema = z.object({
  branchId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(80),
  code: z.string().trim().toUpperCase().min(1).max(40),
  displayOrder: z.number().int().min(0).max(500).optional(),
  isGraduatingClass: z.boolean().default(false).optional(),
  allowNextClassPromotion: z.boolean().default(false).optional(),
  defaultNextClassId: z.string().uuid().nullable().optional(),
});
export type CreateSchoolClassDto = z.infer<typeof createSchoolClassSchema>;

export const updateSchoolClassSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    code: z.string().trim().toUpperCase().min(1).max(40).optional(),
    displayOrder: z.number().int().min(0).max(500).nullable().optional(),
    isGraduatingClass: z.boolean().optional(),
    allowNextClassPromotion: z.boolean().optional(),
    defaultNextClassId: z.string().uuid().nullable().optional(),
    status: z.enum(["ACTIVE", "ARCHIVED"]).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one class field to update",
  });
export type UpdateSchoolClassDto = z.infer<typeof updateSchoolClassSchema>;

export const reorderSchoolClassesSchema = z.object({
  branchId: z.string().uuid().optional(),
  orderedClassIds: z.array(z.string().uuid()).min(1).max(200),
});
export type ReorderSchoolClassesDto = z.infer<typeof reorderSchoolClassesSchema>;

export const createClassArmSchema = z.object({
  name: z.string().trim().min(1).max(60),
  code: z.string().trim().toUpperCase().max(40).optional(),
  displayOrder: z.number().int().min(0).max(500).optional(),
});
export type CreateClassArmDto = z.infer<typeof createClassArmSchema>;

export const createSubjectSchema = z.object({
  branchId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(100),
  code: z.string().trim().toUpperCase().min(1).max(40).optional(),
  description: z.string().trim().max(500).optional(),
});
export type CreateSubjectDto = z.infer<typeof createSubjectSchema>;

export const updateSubjectSchema = z.object({
  name: z.string().trim().min(1).max(100),
});
export type UpdateSubjectDto = z.infer<typeof updateSubjectSchema>;

export const createClassSubjectOfferingSchema = z.object({
  branchId: z.string().uuid().optional(),
  subjectName: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500).optional(),
  academicSessionId: z.string().uuid(),
  schoolClassIds: z.array(z.string().uuid()).min(1, "Select at least one class"),
});
export type CreateClassSubjectOfferingDto = z.infer<typeof createClassSubjectOfferingSchema>;

export const assignClassSubjectSchema = z.object({
  branchId: z.string().uuid().optional(),
  schoolClassId: z.string().uuid(),
  subjectId: z.string().uuid(),
  academicSessionId: z.string().uuid(),
  displayOrder: z.number().int().min(0).max(500).optional(),
});
export type AssignClassSubjectDto = z.infer<typeof assignClassSubjectSchema>;
