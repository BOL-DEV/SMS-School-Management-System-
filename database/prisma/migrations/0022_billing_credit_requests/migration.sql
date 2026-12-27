CREATE TYPE "billing_credit_request_status" AS ENUM ('PENDING', 'APPROVED', 'DECLINED');

CREATE TABLE IF NOT EXISTS "billing_credit_request" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" UUID NOT NULL,
  "organization_billing_period_id" UUID NOT NULL,
  "term_enrollment_charge_id" UUID NOT NULL,
  "requested_amount_minor" BIGINT NOT NULL,
  "currency_code" CHAR(3) NOT NULL DEFAULT 'NGN',
  "reason" TEXT NOT NULL,
  "scored_subjects_count" INTEGER NOT NULL DEFAULT 0,
  "published_subjects_count" INTEGER NOT NULL DEFAULT 0,
  "status" "billing_credit_request_status" NOT NULL DEFAULT 'PENDING',
  "decision_note" TEXT,
  "requested_by_account_id" UUID NOT NULL,
  "decided_by_account_id" UUID,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decided_at" TIMESTAMPTZ(6),
  CONSTRAINT "billing_credit_request_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_credit_request_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "school_organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "billing_credit_request_organization_billing_period_id_fkey" FOREIGN KEY ("organization_billing_period_id") REFERENCES "organization_billing_period"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "billing_credit_request_term_enrollment_charge_id_fkey" FOREIGN KEY ("term_enrollment_charge_id") REFERENCES "term_enrollment_charge"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "billing_credit_request_requested_by_account_id_fkey" FOREIGN KEY ("requested_by_account_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "billing_credit_request_decided_by_account_id_fkey" FOREIGN KEY ("decided_by_account_id") REFERENCES "user_account"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "billing_credit_request_organization_id_status_idx" ON "billing_credit_request"("organization_id", "status");
CREATE INDEX IF NOT EXISTS "billing_credit_request_term_enrollment_charge_id_idx" ON "billing_credit_request"("term_enrollment_charge_id");
