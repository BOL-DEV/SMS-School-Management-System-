import { z } from "zod";

export const setPlatformPricingSchema = z.object({
  currencyCode: z.string().trim().length(3).transform((v) => v.toUpperCase()).default("NGN"),
  unitAmountMinor: z.number().int().min(0),
  effectiveFrom: z.string().datetime().optional(),
  notes: z.string().trim().max(1000).optional(),
});
export type SetPlatformPricingDto = z.infer<typeof setPlatformPricingSchema>;

export const pricingAgreementModeSchema = z.enum([
  "CUSTOM_UNIT_RATE",
  "FIXED_DISCOUNT",
  "PERCENTAGE_DISCOUNT",
]);
export type PricingAgreementModeDto = z.infer<typeof pricingAgreementModeSchema>;

export const upsertOrganizationPricingSchema = z
  .object({
    organizationId: z.string().uuid(),
    pricingMode: pricingAgreementModeSchema,
    currencyCode: z.string().trim().length(3).transform((v) => v.toUpperCase()).default("NGN"),
    customUnitMinor: z.number().int().min(0).nullable().optional(),
    discountFixedMinor: z.number().int().min(0).nullable().optional(),
    discountBps: z.number().int().min(0).max(10000).nullable().optional(),
    effectiveFrom: z.string().datetime().optional(),
    effectiveTo: z.string().datetime().nullable().optional(),
    internalNotes: z.string().trim().max(1500).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.pricingMode === "CUSTOM_UNIT_RATE" && (val.customUnitMinor === null || val.customUnitMinor === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "customUnitMinor is required when pricingMode is CUSTOM_UNIT_RATE",
        path: ["customUnitMinor"],
      });
    }
    if (val.pricingMode === "FIXED_DISCOUNT" && (val.discountFixedMinor === null || val.discountFixedMinor === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "discountFixedMinor is required when pricingMode is FIXED_DISCOUNT",
        path: ["discountFixedMinor"],
      });
    }
    if (val.pricingMode === "PERCENTAGE_DISCOUNT" && (val.discountBps === null || val.discountBps === undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "discountBps (0-10000) is required when pricingMode is PERCENTAGE_DISCOUNT",
        path: ["discountBps"],
      });
    }
  });
export type UpsertOrganizationPricingDto = z.infer<typeof upsertOrganizationPricingSchema>;

export const endPricingAgreementSchema = z.object({
  endReason: z.string().trim().min(3).max(500),
});
export type EndPricingAgreementDto = z.infer<typeof endPricingAgreementSchema>;

export const issueBillingCreditSchema = z.object({
  organizationId: z.string().uuid(),
  branchId: z.string().uuid().nullable().optional(),
  academicTermId: z.string().uuid().nullable().optional(),
  organizationBillingPeriodId: z.string().uuid(),
  termEnrollmentChargeId: z.string().uuid().nullable().optional(),
  amountMinor: z.number().int().positive(),
  reason: z.string().trim().min(3, "Mandatory reason required for billing credit").max(1000),
});
export type IssueBillingCreditDto = z.infer<typeof issueBillingCreditSchema>;

export const updateBillingProfileSchema = z.object({
  billingName: z.string().trim().min(2).max(180),
  billingEmail: z.string().trim().email().max(254).nullable().optional(),
  billingPhone: z.string().trim().max(40).nullable().optional(),
  streetAddress: z.string().trim().max(240).nullable().optional(),
  addressLine2: z.string().trim().max(240).nullable().optional(),
  city: z.string().trim().max(100).nullable().optional(),
  stateOrRegion: z.string().trim().max(100).nullable().optional(),
  postalCode: z.string().trim().max(30).nullable().optional(),
  countryCode: z.string().trim().length(2).transform((v) => v.toUpperCase()).default("NG"),
  taxIdentificationNumber: z.string().trim().max(80).nullable().optional(),
});
export type UpdateBillingProfileDto = z.infer<typeof updateBillingProfileSchema>;

export const initiateTermPaymentSchema = z.object({
  amountMinor: z.number().int().positive(),
  providerCode: z.string().trim().min(2).max(40).default("MANUAL_BANK_TRANSFER"),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});
export type InitiateTermPaymentDto = z.infer<typeof initiateTermPaymentSchema>;

export const initiateCombinedOrgPaymentSchema = z.object({
  organizationId: z.string().uuid().optional(),
  periodIds: z.array(z.string().uuid()).min(1).max(30).optional(),
  amountMinor: z.number().int().positive().optional(),
  providerCode: z.string().trim().min(2).max(40).default("MANUAL_BANK_TRANSFER"),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});
export type InitiateCombinedOrgPaymentDto = z.infer<typeof initiateCombinedOrgPaymentSchema>;

export const confirmTermPaymentSchema = z.object({
  verifiedEvidenceReference: z
    .string()
    .trim()
    .min(3, "Verified payment evidence reference is required")
    .max(180),
  providerTransactionId: z.string().trim().min(3).max(160).optional(),
  idempotencyKey: z.string().trim().min(4).max(120).optional(),
});
export type ConfirmTermPaymentDto = z.infer<typeof confirmTermPaymentSchema>;

export const failTermPaymentSchema = z.object({
  failureReason: z.string().trim().min(3).max(500),
});
export type FailTermPaymentDto = z.infer<typeof failTermPaymentSchema>;

export const updatePeriodAccessSchema = z.object({
  status: z
    .enum(["OPEN", "PARTIALLY_PAID", "PAID", "OVERDUE", "GRACE_PERIOD", "SUSPENDED"])
    .optional(),
  dueAt: z.string().datetime().nullable().optional(),
  gracePeriodEndsAt: z.string().datetime().nullable().optional(),
  restrictAccess: z.boolean().optional(),
  simulationPreset: z
    .enum(["RESET_OPEN", "SIMULATE_GRACE_PERIOD", "SIMULATE_OVERDUE_RESTRICT"])
    .optional(),
});
export type UpdatePeriodAccessDto = z.infer<typeof updatePeriodAccessSchema>;

export const requestWithdrawalCreditSchema = z.object({
  termEnrollmentChargeId: z.string().uuid(),
  reason: z
    .string()
    .trim()
    .min(5, "Explain briefly when/why the student withdrew (min 5 chars)")
    .max(500),
});
export type RequestWithdrawalCreditDto = z.infer<typeof requestWithdrawalCreditSchema>;

export const decideWithdrawalCreditSchema = z.object({
  decision: z.enum(["APPROVE", "DECLINE"]),
  decisionNote: z.string().trim().max(500).optional(),
  creditAmountMinor: z.number().int().positive().optional(),
});
export type DecideWithdrawalCreditDto = z.infer<typeof decideWithdrawalCreditSchema>;
