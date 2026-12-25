import { z } from "zod";

export const updatePortalSettingsSchema = z.object({
  branchId: z.string().uuid().optional(),
  portalEnabled: z.boolean().optional(),
  showPublishedResults: z.boolean().optional(),
  showPublishedReportCards: z.boolean().optional(),
  showHistoricalRecords: z.boolean().optional(),
});
export type UpdatePortalSettingsDto = z.infer<typeof updatePortalSettingsSchema>;

export const provisionStudentPortalSchema = z.object({
  branchId: z.string().uuid().optional(),
  studentId: z.string().uuid(),
  username: z.string().trim().toLowerCase().min(3).max(80).optional(),
  password: z.string().min(8).max(200),
});
export type ProvisionStudentPortalDto = z.infer<typeof provisionStudentPortalSchema>;

export const upsertStudentPortalCredentialsSchema = z
  .object({
    branchId: z.string().uuid().optional(),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .min(3, "Username must be at least 3 characters")
      .max(80)
      .regex(
        /^[a-z0-9._-]+$/,
        "Use lowercase letters, numbers, dots, underscores, or hyphens only",
      )
      .optional(),
    password: z.string().min(8, "Password must be at least 8 characters").max(200).optional(),
  })
  .refine((data) => data.username !== undefined || data.password !== undefined, {
    message: "Provide a username or password to update",
  });
export type UpsertStudentPortalCredentialsDto = z.infer<
  typeof upsertStudentPortalCredentialsSchema
>;
