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
  username: z.string().trim().min(2).max(80),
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

export const authAccountDtoSchema = z.object({
  id: z.string().uuid(),
  username: z.string(),
  fullName: z.string(),
  email: z.string().nullable(),
  phoneNumber: z.string().nullable(),
  scopeType: accountScopeSchema,
  organizationId: z.string().uuid().nullable(),
  organizationSlug: z.string().nullable(),
  organizationName: z.string().nullable(),
  branchId: z.string().uuid().nullable(),
  branchSlug: z.string().nullable(),
  branchName: z.string().nullable(),
  status: accountStatusSchema,
  mustChangePassword: z.boolean(),
  lastLoginAt: z.string().nullable(),
  roles: z.array(z.string()),
  permissions: z.array(z.string()),
});
export type AuthAccountDto = z.infer<typeof authAccountDtoSchema>;

export const loginResponseSchema = z.object({
  account: authAccountDtoSchema,
  csrfToken: z.string(),
  mustChangePassword: z.boolean(),
});
export type LoginResponseDto = z.infer<typeof loginResponseSchema>;

export const tenantHostContextSchema = z.object({
  hostname: z.string(),
  mode: z.enum(["PLATFORM", "ORGANIZATION", "BRANCH"]),
  organizationId: z.string().uuid().nullable(),
  organizationSlug: z.string().nullable(),
  organizationName: z.string().nullable(),
  branchId: z.string().uuid().nullable(),
  branchSlug: z.string().nullable(),
  branchName: z.string().nullable(),
});
export type TenantHostContextDto = z.infer<typeof tenantHostContextSchema>;
