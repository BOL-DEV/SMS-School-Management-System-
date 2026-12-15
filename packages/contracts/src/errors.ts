import { z } from "zod";

export const apiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
    requestId: z.string(),
  }),
});

export type ApiErrorEnvelope = z.infer<typeof apiErrorEnvelopeSchema>;

export const ERROR_CODES = {
  VALIDATION_ERROR: "VALIDATION_ERROR",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  PASSWORD_CHANGE_REQUIRED: "PASSWORD_CHANGE_REQUIRED",
  SUBSCRIPTION_SUSPENDED: "SUBSCRIPTION_SUSPENDED",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  CONSTRAINT_VIOLATION: "CONSTRAINT_VIOLATION",
  IMMUTABLE_RECORD: "IMMUTABLE_RECORD",
  INTERNAL_ERROR: "INTERNAL_ERROR",
} as const;
