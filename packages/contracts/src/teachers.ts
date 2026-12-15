import { z } from "zod";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createTeacherSchema = z.object({
  branchId: z.string().uuid().optional(),
  fullName: z.string().trim().min(2).max(180),
  username: z.string().trim().toLowerCase().min(3).max(80).optional(),
  email: z.string().trim().email().max(254).optional(),
  phoneNumber: z.string().trim().max(40).optional(),
  temporaryPassword: z.string().min(8).max(200),
  roleNames: z
    .array(z.enum(["Class Teacher", "Subject Teacher"]))
    .min(1)
    .default(["Subject Teacher"]),
  employeeNumber: z.string().trim().max(50).optional(),
  jobTitle: z.string().trim().max(100).optional(),
  employmentType: z.enum(["FULL_TIME", "PART_TIME", "CONTRACT", "OTHER"]).optional(),
  hireDate: z.string().regex(isoDateRegex).optional(),
});
export type CreateTeacherDto = z.infer<typeof createTeacherSchema>;

export const assignClassTeacherSchema = z.object({
  branchId: z.string().uuid().optional(),
  teacherProfileId: z.string().uuid(),
  schoolClassId: z.string().uuid(),
  classArmId: z.string().uuid().nullable().optional(),
  academicSessionId: z.string().uuid(),
  effectiveFrom: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
});
export type AssignClassTeacherDto = z.infer<typeof assignClassTeacherSchema>;

export const assignSubjectTeacherSchema = z.object({
  branchId: z.string().uuid().optional(),
  teacherProfileId: z.string().uuid(),
  classSubjectId: z.string().uuid(),
  classArmId: z.string().uuid().nullable().optional(),
  effectiveFrom: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
});
export type AssignSubjectTeacherDto = z.infer<typeof assignSubjectTeacherSchema>;

export const endTeacherAssignmentSchema = z.object({
  effectiveTo: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
});

export const createTeachingRequestSchema = z.object({
  branchId: z.string().uuid().optional(),
  classSubjectId: z.string().uuid(),
  classArmId: z.string().uuid().nullable().optional(),
  requestMessage: z.string().trim().max(500).optional(),
});
export type CreateTeachingRequestDto = z.infer<typeof createTeachingRequestSchema>;

export const reviewTeachingRequestSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reviewNote: z.string().trim().max(500).optional(),
  effectiveFrom: z.string().regex(isoDateRegex).optional(),
});
export type ReviewTeachingRequestDto = z.infer<typeof reviewTeachingRequestSchema>;
