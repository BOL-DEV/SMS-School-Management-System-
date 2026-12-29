import { z } from "zod";
import { accountScopeSchema } from "./api.js";

export const accountStatusSchema = z.enum([
  "PENDING_ACTIVATION",
  "ACTIVE",
  "SUSPENDED",
  "LOCKED",
]);
export type AccountStatusDto = z.infer<typeof accountStatusSchema>;

export const loginRequestSchema = z.object({
  username: z.string().trim().min(2).max(254),
  password: z.string().min(1).max(200),
  deviceLabel: z.string().trim().max(160).optional(),
});
export type LoginRequestDto = z.infer<typeof loginRequestSchema>;

export const changePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: z
    .string()
    .min(8, "New password must be at least 8 characters long")
    .max(200),
});
export type ChangePasswordRequestDto = z.infer<typeof changePasswordRequestSchema>;

export const uploadImageAssetSchema = z.object({
  mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
  base64Data: z.string().min(10).max(2_200_000),
});
export type UploadImageAssetDto = z.infer<typeof uploadImageAssetSchema>;

const safeMediaUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (v) => v.startsWith("/api/v1/media/") || /^https?:\/\/.+/i.test(v),
    "Must be an uploaded media path or valid HTTP(S) URL",
  );

export const updateOwnProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(180).optional(),
  email: z.string().trim().email().max(254).nullable().optional(),
  phoneNumber: z.string().trim().max(40).nullable().optional(),
  avatarUrl: safeMediaUrlSchema.nullable().optional(),
});
export type UpdateOwnProfileDto = z.infer<typeof updateOwnProfileSchema>;

export const authAccountDtoSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  fullName: z.string(),
  email: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  signatureUrl: z.string().nullable().optional(),
  canSignAsClassTeacher: z.boolean().optional(),
  canSignAsBranchHead: z.boolean().optional(),
  scopeType: accountScopeSchema,
  organizationId: z.string().uuid().nullable(),
  organizationSlug: z.string().nullable(),
  organizationName: z.string().nullable(),
  organizationLogoUrl: z.string().nullable().optional(),
  organizationAccentColor: z.string().nullable().optional(),
  branchId: z.string().uuid().nullable(),
  branchSlug: z.string().nullable(),
  branchName: z.string().nullable(),
  branchActiveTermIsPromotion: z.boolean().nullable().optional(),
  branchResultEntryMode: z.enum(["CLASS_TEACHER", "SUBJECT_TEACHER"]).nullable().optional(),
  branchAdmissionPrefix: z.string().nullable().optional(),
  status: accountStatusSchema,
  lastLoginAt: z.string().nullable(),
  roles: z.array(z.string()),
  permissions: z.array(z.string()),
});
export type AuthAccountDto = z.infer<typeof authAccountDtoSchema>;

export const loginResponseSchema = z.object({
  account: authAccountDtoSchema,
  csrfToken: z.string(),
});
export type LoginResponseDto = z.infer<typeof loginResponseSchema>;

export const tenantHostContextSchema = z.object({
  hostname: z.string(),
  mode: z.enum(["PLATFORM", "ORGANIZATION", "BRANCH"]),
  platformName: z.string().optional(),
  platformBaseDomain: z.string().optional(),
  standardPriceMinor: z.number().int().nonnegative().nullable().optional(),
  standardCurrencyCode: z.string().nullable().optional(),
  organizationId: z.string().uuid().nullable(),
  organizationSlug: z.string().nullable(),
  organizationName: z.string().nullable(),
  organizationLogoUrl: z.string().nullable().optional(),
  portalLayout: z.enum(["CLASSIC_ACADEMIC", "SPLIT_SHOWCASE", "MINIMAL_PORTAL"]).optional(),
  portalHeadline: z.string().nullable().optional(),
  portalDescription: z.string().nullable().optional(),
  portalAccentColor: z.string().nullable().optional(),
  contactEmail: z.string().nullable().optional(),
  contactPhone: z.string().nullable().optional(),
  locationLabel: z.string().nullable().optional(),
  branchId: z.string().uuid().nullable(),
  branchSlug: z.string().nullable(),
  branchName: z.string().nullable(),
});
export type TenantHostContextDto = z.infer<typeof tenantHostContextSchema>;
