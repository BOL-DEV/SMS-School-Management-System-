import { z } from "zod";
import { organizationStatusSchema, resultEntryModeSchema } from "./tenants.js";

export const updatePlatformConfigSchema = z.object({
  platformName: z.string().trim().min(2).max(120).optional(),
  supportEmail: z.string().trim().email().max(254).nullable().optional(),
  platformBaseDomain: z.union([z.literal(""), z.string().trim().min(3).max(120)]).optional(),
  defaultOrganizationStatus: z.enum(["SETUP", "ACTIVE"]).optional(),
  allowCustomDomains: z.boolean().optional(),
  maintenanceMode: z.boolean().optional(),
  requireBranchApprovalDefault: z.boolean().optional(),
  defaultResultEntryMode: resultEntryModeSchema.optional(),
  notificationEmailEnabled: z.boolean().optional(),
});
export type UpdatePlatformConfigDto = z.infer<typeof updatePlatformConfigSchema>;

const domainHostnameRegex = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

export const createOrganizationDomainSchema = z.object({
  hostname: z
    .string()
    .trim()
    .toLowerCase()
    .min(4)
    .max(253)
    .regex(domainHostnameRegex, "Enter a valid fully-qualified hostname (e.g. results.school.edu.ng)"),
  branchId: z.string().uuid().nullable().optional(),
  isPrimary: z.boolean().optional().default(false),
});
export type CreateOrganizationDomainDto = z.infer<typeof createOrganizationDomainSchema>;

export const verifyOrganizationDomainSchema = z.object({
  verificationToken: z.string().trim().min(6).max(128).optional(),
  forceAdminApprove: z.boolean().optional().default(false),
  activateSsl: z.boolean().optional().default(false),
});
export type VerifyOrganizationDomainDto = z.infer<typeof verifyOrganizationDomainSchema>;

export const updateOrganizationDomainSchema = z.object({
  status: z.enum(["ACTIVE", "DISABLED", "PENDING_VERIFICATION"]).optional(),
  branchId: z.string().uuid().nullable().optional(),
  isPrimary: z.boolean().optional(),
  sslStatus: z.enum(["NOT_REQUESTED", "PENDING", "ACTIVE", "FAILED"]).optional(),
});
export type UpdateOrganizationDomainDto = z.infer<typeof updateOrganizationDomainSchema>;

export const createPlatformAdminSchema = z.object({
  fullName: z.string().trim().min(2).max(180),
  username: z.string().trim().toLowerCase().min(3).max(80).optional(),
  email: z.string().trim().email().max(254).optional(),
  password: z.string().min(8).max(200),
  roleName: z.string().trim().min(2).max(100).optional(),
  permissionKeys: z.array(z.string().trim().min(3)).min(1).optional(),
  roleId: z.string().uuid().optional(),
});
export type CreatePlatformAdminDto = z.infer<typeof createPlatformAdminSchema>;

export const updatePlatformAdminSchema = z.object({
  fullName: z.string().trim().min(2).max(180).optional(),
  email: z.string().trim().email().max(254).nullable().optional(),
  roleName: z.string().trim().min(2).max(100).optional(),
  permissionKeys: z.array(z.string().trim().min(3)).min(1).optional(),
});
export type UpdatePlatformAdminDto = z.infer<typeof updatePlatformAdminSchema>;

export { organizationStatusSchema };
