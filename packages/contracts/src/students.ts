import { z } from "zod";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const registerStudentSchema = z.object({
  branchId: z.string().uuid().optional(),
  admissionNumber: z.string().trim().min(2).max(50),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  middleName: z.string().trim().max(100).optional(),
  preferredName: z.string().trim().max(100).optional(),
  dateOfBirth: z.string().regex(isoDateRegex).optional(),
  gender: z.string().trim().max(30).optional(),
  admissionDate: z.string().regex(isoDateRegex).optional(),
  phoneNumber: z.string().trim().max(40).optional(),
  email: z.string().trim().email().max(254).optional(),
  previousAdmissionReference: z.string().trim().max(80).optional(),
  initialEnrollment: z
    .object({
      academicSessionId: z.string().uuid(),
      schoolClassId: z.string().uuid(),
      classArmId: z.string().uuid().nullable().optional(),
      enrollmentDate: z.string().regex(isoDateRegex),
    })
    .optional(),
});
export type RegisterStudentDto = z.infer<typeof registerStudentSchema>;

export const updateStudentSchema = z
  .object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    middleName: z.string().trim().max(100).nullable().optional(),
    preferredName: z.string().trim().max(100).nullable().optional(),
    dateOfBirth: z.string().regex(isoDateRegex).nullable().optional(),
    gender: z.string().trim().max(30).nullable().optional(),
    phoneNumber: z.string().trim().max(40).nullable().optional(),
    email: z.string().trim().email().max(254).nullable().optional(),
    previousAdmissionReference: z.string().trim().max(80).nullable().optional(),
    status: z
      .enum(["ACTIVE", "INACTIVE", "SUSPENDED", "WITHDRAWN", "TRANSFERRED", "GRADUATED"])
      .optional(),
    suspensionReason: z.string().trim().max(500).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "Provide at least one student field to update",
  });
export type UpdateStudentDto = z.infer<typeof updateStudentSchema>;

export const enrollStudentSchema = z.object({
  academicSessionId: z.string().uuid(),
  schoolClassId: z.string().uuid(),
  classArmId: z.string().uuid().nullable().optional(),
  enrollmentDate: z.string().regex(isoDateRegex),
});
export type EnrollStudentDto = z.infer<typeof enrollStudentSchema>;

export const transferPlacementSchema = z.object({
  targetClassId: z.string().uuid(),
  targetClassArmId: z.string().uuid().nullable().optional(),
  effectiveDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
  changeReason: z
    .enum(["INTRA_SESSION_TRANSFER", "REPEAT", "MANUAL_PLACEMENT"])
    .default("INTRA_SESSION_TRANSFER"),
});
export type TransferPlacementDto = z.infer<typeof transferPlacementSchema>;

export const bulkTransferPlacementsSchema = z.object({
  branchId: z.string().uuid().optional(),
  enrollmentIds: z.array(z.string().uuid()).min(1, "Select at least one student"),
  targetClassId: z.string().uuid(),
  targetClassArmId: z.string().uuid().nullable().optional(),
  effectiveDate: z.string().regex(isoDateRegex, "Use YYYY-MM-DD date format"),
  changeReason: z
    .enum(["INTRA_SESSION_TRANSFER", "REPEAT", "MANUAL_PLACEMENT"])
    .default("MANUAL_PLACEMENT"),
});
export type BulkTransferPlacementsDto = z.infer<typeof bulkTransferPlacementsSchema>;

export const promoteStudentItemSchema = z.object({
  studentId: z.string().uuid(),
  sourceEnrollmentId: z.string().uuid(),
  action: z.enum(["PROMOTE", "GRADUATE"]).default("PROMOTE"),
  targetClassId: z.string().uuid().optional(),
  targetClassArmId: z.string().uuid().nullable().optional(),
  note: z.string().trim().max(500).optional(),
});

export const promoteStudentsSchema = z
  .object({
    branchId: z.string().uuid().optional(),
    promotionTermId: z.string().uuid(),
    targetAcademicSessionId: z.string().uuid().optional(),
    autoCreateNextSession: z.boolean().default(false).optional(),
    promotionDate: z.string().regex(isoDateRegex).optional(),
    items: z.array(promoteStudentItemSchema).min(1),
  })
  .refine(
    (data) =>
      data.items.every(
        (item) =>
          item.action === "GRADUATE" ||
          (Boolean(item.targetClassId) &&
            (Boolean(data.targetAcademicSessionId) || Boolean(data.autoCreateNextSession))),
      ),
    {
      message:
        "Target academic session (or auto-create next session) and destination class are required for promoted or repeating students.",
    },
  );
export const withdrawEnrollmentSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});
export type WithdrawEnrollmentDto = z.infer<typeof withdrawEnrollmentSchema>;

export type PromoteStudentsDto = z.infer<typeof promoteStudentsSchema>;
