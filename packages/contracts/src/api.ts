import { z } from "zod";

export const assessmentEntryStatusSchema = z.enum([
  "SCORED",
  "ABSENT",
  "MISSING",
  "EXEMPTED",
  "NOT_APPLICABLE",
]);
export type AssessmentEntryStatusDto = z.infer<typeof assessmentEntryStatusSchema>;

export const accountScopeSchema = z.enum(["PLATFORM", "ORGANIZATION", "BRANCH"]);
export type AccountScopeDto = z.infer<typeof accountScopeSchema>;

export const healthResponseSchema = z.object({
  status: z.enum(["ok", "degraded"]),
  service: z.string(),
  version: z.string(),
  database: z.enum(["connected", "disconnected", "unconfigured"]),
  timestamp: z.string(),
});
export type HealthResponseDto = z.infer<typeof healthResponseSchema>;
