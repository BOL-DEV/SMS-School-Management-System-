import { z } from "zod";
import { accountScopeSchema } from "./api.js";
import { accountStatusSchema } from "./auth.js";

const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const codeRegex = /^[A-Za-z0-9_-]+$/;

export const organizationStatusSchema = z.enum(["SETUP", "ACTIVE", "SUSPENDED", "ARCHIVED"]);
export const branchStatusSchema = z.enum(["ACTIVE", "SUSPENDED", "ARCHIVED"]);
export const resultEntryModeSchema = z.enum(["CLASS_TEACHER", "SUBJECT_TEACHER"]);
export const approvalModeSchema = z.enum(["DIRECT_PUBLISH", "REQUIRES_APPROVAL"]);
export const scoreTreatmentSchema = z.enum(["REQUIRE_RESOLUTION", "EXCLUDE", "ZERO"]);
export const cumulativeVisibilityModeSchema = z.enum([
  "AFTER_EACH_TERM_PUBLICATION",
  "MANUAL_RELEASE",
  "ANNUAL_ONLY",
]);
export const annualResultModeSchema = z.enum(["REQUIRED", "OPTIONAL"]);
export const portalLayoutSchema = z.enum([
  "CLASSIC_ACADEMIC",
  "SPLIT_SHOWCASE",
  "MINIMAL_PORTAL",
]);
export type PortalLayoutDto = z.infer<typeof portalLayoutSchema>;

export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(180),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(80)
    .regex(slugRegex, "Slug must be lowercase alphanumeric with hyphens"),
  country: z.string().trim().min(2).max(80).default("Nigeria"),
  timezone: z.string().trim().min(2).max(80).default("Africa/Lagos"),
  status: z.enum(["SETUP", "ACTIVE"]).optional(),
  billingContactEmail: z.string().trim().email().max(254).optional(),
  billingContactPhone: z.string().trim().max(40).optional(),
  billingAddress: z.string().trim().max(240).optional(),
  ownerAccount: z
    .object({
      fullName: z.string().trim().min(2).max(180),
      username: z.string().trim().toLowerCase().min(3).max(80).optional(),
      email: z.string().trim().email().max(254).optional(),
      phoneNumber: z.string().trim().max(40).optional(),
      password: z.string().min(8).max(200),
    })
    .optional(),
});
export type CreateOrganizationDto = z.infer<typeof createOrganizationSchema>;

export const updateOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(180).optional(),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(80)
    .regex(slugRegex, "Slug must be lowercase alphanumeric with hyphens")
    .optional(),
  country: z.string().trim().min(2).max(80).optional(),
  timezone: z.string().trim().min(2).max(80).optional(),
  logoUrl: z
    .string()
    .trim()
    .max(500)
    .refine(
      (v) => v.startsWith("/api/v1/media/") || /^https?:\/\/.+/i.test(v),
      "Logo must be a valid URL or uploaded media path",
    )
    .nullable()
    .optional(),
  contactEmail: z.string().trim().email().max(254).nullable().optional(),
  contactPhone: z.string().trim().max(40).nullable().optional(),
  streetAddress: z.string().trim().max(240).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  stateOrRegion: z.string().trim().max(100).nullable().optional(),
  portalLayout: portalLayoutSchema.optional(),
  portalHeadline: z
    .string()
    .trim()
    .max(160)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  portalDescription: z
    .string()
    .trim()
    .max(500)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  portalAccentColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, "Accent color must be a 6-digit hex code (e.g. #16A34A)")
    .or(z.literal("").transform(() => null))
    .nullable()
    .optional(),
  status: organizationStatusSchema.optional(),
});
export type UpdateOrganizationDto = z.infer<typeof updateOrganizationSchema>;

export const createBranchSchema = z.object({
  organizationId: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(160),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(40)
    .regex(codeRegex, "Code may only include letters, numbers, underscores and hyphens"),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(80)
    .regex(slugRegex, "Slug must be lowercase alphanumeric with hyphens"),
  address: z.string().trim().max(500).optional(),
  phoneNumber: z.string().trim().max(40).optional(),
  resultEntryMode: resultEntryModeSchema.default("CLASS_TEACHER"),
  approvalMode: approvalModeSchema.default("DIRECT_PUBLISH"),
  cumulativeVisibilityMode: cumulativeVisibilityModeSchema.default("AFTER_EACH_TERM_PUBLICATION"),
  annualResultMode: annualResultModeSchema.default("REQUIRED"),
  admissionNumberPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .max(20)
    .regex(/^[A-Z0-9-]*$/, "Admission prefix may only include letters, numbers, or hyphens")
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  initialHead: z
    .object({
      fullName: z.string().trim().min(2).max(180),
      username: z.string().trim().toLowerCase().min(3).max(80).optional(),
      email: z.string().trim().email().max(254).optional(),
      password: z.string().min(8).max(200),
    })
    .optional(),
});
export type CreateBranchDto = z.infer<typeof createBranchSchema>;

export const assignBranchHeadSchema = z.object({
  accountId: z.string().uuid().nullable(),
});
export type AssignBranchHeadDto = z.infer<typeof assignBranchHeadSchema>;

export const updateBranchSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .min(2)
    .max(40)
    .regex(codeRegex)
    .optional(),
  address: z.string().trim().max(500).nullable().optional(),
  phoneNumber: z.string().trim().max(40).nullable().optional(),
  status: branchStatusSchema.optional(),
});
export type UpdateBranchDto = z.infer<typeof updateBranchSchema>;

export const updateBranchSettingsSchema = z.object({
  resultEntryMode: resultEntryModeSchema.optional(),
  approvalMode: approvalModeSchema.optional(),
  absentScorePolicy: scoreTreatmentSchema.optional(),
  excusedScorePolicy: scoreTreatmentSchema.optional(),
  cumulativeVisibilityMode: cumulativeVisibilityModeSchema.optional(),
  annualResultMode: annualResultModeSchema.optional(),
  allowSingleTermCumulative: z.boolean().optional(),
  resultUploadOpen: z.boolean().optional(),
  showSubjectPosition: z.boolean().optional(),
  showClassPosition: z.boolean().optional(),
  admissionNumberPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .max(20)
    .regex(/^[A-Z0-9-]*$/, "Admission prefix may only include letters, numbers, or hyphens")
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional(),
  principalSignatoryAccountId: z.string().uuid().nullable().optional(),
});
export type UpdateBranchSettingsDto = z.infer<typeof updateBranchSettingsSchema>;

export const createAccountSchema = z
  .object({
    fullName: z.string().trim().min(2).max(180),
    username: z.string().trim().toLowerCase().min(3).max(80).optional(),
    email: z.string().trim().email().max(254).optional(),
    scopeType: accountScopeSchema,
    organizationId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    password: z.string().min(8).max(200),
    roleIds: z.array(z.string().uuid()).min(1, "Assign at least one role").optional(),
    roleName: z.string().trim().min(2).max(100).optional(),
    permissionKeys: z.array(z.string().trim().min(3)).min(1, "Select at least one permission").optional(),
  })
  .refine(
    (data) =>
      (data.roleIds && data.roleIds.length > 0) ||
      (data.permissionKeys && data.permissionKeys.length > 0),
    { message: "Either roleIds or inline permissionKeys must be supplied" },
  );
export type CreateAccountDto = z.infer<typeof createAccountSchema>;

export const updateAccountSchema = z.object({
  fullName: z.string().trim().min(2).max(180).optional(),
  email: z.string().trim().email().max(254).nullable().optional(),
  roleName: z.string().trim().min(2).max(100).optional(),
  permissionKeys: z.array(z.string().trim().min(3)).min(1, "Select at least one permission").optional(),
});
export type UpdateAccountDto = z.infer<typeof updateAccountSchema>;

export const updateAccountStatusSchema = z.object({
  status: accountStatusSchema,
});

export const resetAccountPasswordSchema = z.object({
  password: z.string().min(8).max(200),
});

export const createRoleSchema = z.object({
  name: z.string().trim().min(2).max(100),
  scopeType: accountScopeSchema,
  organizationId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  permissionKeys: z.array(z.string().min(1)).min(1),
});
export type CreateRoleDto = z.infer<typeof createRoleSchema>;

export const updateRolePermissionsSchema = z.object({
  permissionKeys: z.array(z.string().min(1)).min(1),
});

export const assignAccountRolesSchema = z.object({
  roleIds: z.array(z.string().uuid()).min(1),
});
