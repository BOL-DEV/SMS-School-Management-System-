-- Add optional per-branch admission number prefix for multi-school student login safety
ALTER TABLE "branch_settings"
ADD COLUMN IF NOT EXISTS "admission_number_prefix" VARCHAR(20);
