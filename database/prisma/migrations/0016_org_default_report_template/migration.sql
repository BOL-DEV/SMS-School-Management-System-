ALTER TABLE "school_organization"
ADD COLUMN IF NOT EXISTS "default_report_template_definition" JSONB;
