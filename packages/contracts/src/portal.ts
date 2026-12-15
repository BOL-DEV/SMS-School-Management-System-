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
  temporaryPassword: z.string().min(8).max(200),
});
export type ProvisionStudentPortalDto = z.infer<typeof provisionStudentPortalSchema>;
