-- Slice 8: Per-Student, Per-Academic-Term Pricing, Consolidated Organization Billing & Immutable Financial Ledger
-- Migration 0006_term_billing_ledger

CREATE TYPE pricing_agreement_mode AS ENUM (
  'CUSTOM_UNIT_RATE',
  'FIXED_DISCOUNT',
  'PERCENTAGE_DISCOUNT'
);

CREATE TYPE pricing_agreement_status AS ENUM (
  'ACTIVE',
  'ENDED',
  'SUPERSEDED'
);

CREATE TYPE billing_period_status AS ENUM (
  'OPEN',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'GRACE_PERIOD',
  'SUSPENDED'
);

CREATE TYPE billing_ledger_entry_type AS ENUM (
  'ENROLLMENT_CHARGE',
  'ADDITIONAL_ENROLLMENT_CHARGE',
  'BILLING_CREDIT',
  'PAYMENT_RECEIVED',
  'PAYMENT_FAILED',
  'PAYMENT_REVERSAL',
  'REFUND',
  'CREDIT_APPLIED'
);

CREATE TYPE term_billing_document_type AS ENUM (
  'INVOICE',
  'RECEIPT',
  'STATEMENT_SNAPSHOT'
);

CREATE TYPE enrollment_charge_status AS ENUM (
  'ACTIVE',
  'PARTIALLY_CREDITED',
  'FULLY_CREDITED'
);

ALTER TABLE payment_webhook_event
  ADD COLUMN term_billing_payment_id UUID;

CREATE TABLE platform_pricing_rate (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN',
  unit_amount_minor BIGINT NOT NULL,
  effective_from TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  effective_to TIMESTAMPTZ(6),
  status pricing_agreement_status NOT NULL DEFAULT 'ACTIVE',
  notes TEXT,
  created_by_account_id UUID NOT NULL,
  ended_by_account_id UUID,
  ended_at TIMESTAMPTZ(6),
  end_reason TEXT,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_ppr_created_by FOREIGN KEY (created_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_ppr_ended_by FOREIGN KEY (ended_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_ppr_unit_nonneg CHECK (unit_amount_minor >= 0),
  CONSTRAINT ck_ppr_effective_range CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE UNIQUE INDEX uq_platform_pricing_rate_active_currency
  ON platform_pricing_rate (currency_code)
  WHERE status = 'ACTIVE';

CREATE INDEX ix_platform_pricing_rate_currency_status
  ON platform_pricing_rate (currency_code, status);

CREATE TABLE organization_pricing_agreement (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  pricing_mode pricing_agreement_mode NOT NULL,
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN',
  custom_unit_minor BIGINT,
  discount_fixed_minor BIGINT,
  discount_bps INTEGER,
  effective_from TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  effective_to TIMESTAMPTZ(6),
  status pricing_agreement_status NOT NULL DEFAULT 'ACTIVE',
  internal_notes TEXT,
  created_by_account_id UUID NOT NULL,
  updated_by_account_id UUID,
  ended_by_account_id UUID,
  ended_at TIMESTAMPTZ(6),
  end_reason TEXT,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_opa_org FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_opa_created_by FOREIGN KEY (created_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_opa_updated_by FOREIGN KEY (updated_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_opa_ended_by FOREIGN KEY (ended_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_opa_mode_values CHECK (
    (pricing_mode = 'CUSTOM_UNIT_RATE' AND custom_unit_minor IS NOT NULL AND custom_unit_minor >= 0)
    OR (pricing_mode = 'FIXED_DISCOUNT' AND discount_fixed_minor IS NOT NULL AND discount_fixed_minor >= 0)
    OR (pricing_mode = 'PERCENTAGE_DISCOUNT' AND discount_bps IS NOT NULL AND discount_bps BETWEEN 0 AND 10000)
  ),
  CONSTRAINT ck_opa_effective_range CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

CREATE UNIQUE INDEX uq_opa_org_id ON organization_pricing_agreement (organization_id, id);
CREATE UNIQUE INDEX uq_opa_active_per_org_currency
  ON organization_pricing_agreement (organization_id, currency_code)
  WHERE status = 'ACTIVE';
CREATE INDEX ix_opa_org_status_currency ON organization_pricing_agreement (organization_id, status, currency_code);

CREATE TABLE organization_billing_period (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  period_code VARCHAR(60) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  term_sequence INTEGER,
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN',
  status billing_period_status NOT NULL DEFAULT 'OPEN',
  due_at TIMESTAMPTZ(6),
  grace_period_ends_at TIMESTAMPTZ(6),
  access_restricted_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_obp_org FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX uq_obp_org_period_code ON organization_billing_period (organization_id, period_code);
CREATE UNIQUE INDEX uq_obp_org_id ON organization_billing_period (organization_id, id);
CREATE INDEX ix_obp_org_status ON organization_billing_period (organization_id, status);

CREATE TABLE term_enrollment_charge (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  branch_id UUID NOT NULL,
  organization_billing_period_id UUID NOT NULL,
  academic_term_id UUID NOT NULL,
  student_enrollment_id UUID NOT NULL,
  standard_pricing_rate_id UUID,
  pricing_agreement_id UUID,
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN',
  standard_unit_minor BIGINT NOT NULL,
  discount_minor BIGINT NOT NULL DEFAULT 0,
  net_amount_minor BIGINT NOT NULL,
  status enrollment_charge_status NOT NULL DEFAULT 'ACTIVE',
  pricing_snapshot_json JSONB NOT NULL,
  billed_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_tec_org FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tec_org_branch FOREIGN KEY (organization_id, branch_id) REFERENCES branch(organization_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tec_org_period FOREIGN KEY (organization_id, organization_billing_period_id) REFERENCES organization_billing_period(organization_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tec_branch_term FOREIGN KEY (branch_id, academic_term_id) REFERENCES academic_term(branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tec_branch_enrollment FOREIGN KEY (branch_id, student_enrollment_id) REFERENCES student_enrollment(branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tec_std_rate FOREIGN KEY (standard_pricing_rate_id) REFERENCES platform_pricing_rate(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tec_org_agreement FOREIGN KEY (organization_id, pricing_agreement_id) REFERENCES organization_pricing_agreement(organization_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_tec_amounts CHECK (standard_unit_minor >= 0 AND discount_minor >= 0 AND net_amount_minor >= 0)
);

CREATE UNIQUE INDEX uq_term_enrollment_charge_idempotent
  ON term_enrollment_charge (student_enrollment_id, academic_term_id);
CREATE UNIQUE INDEX uq_tec_org_id ON term_enrollment_charge (organization_id, id);
CREATE INDEX ix_tec_period_branch ON term_enrollment_charge (organization_billing_period_id, branch_id);
CREATE INDEX ix_tec_branch_term ON term_enrollment_charge (branch_id, academic_term_id);

CREATE TABLE billing_credit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  branch_id UUID,
  academic_term_id UUID,
  organization_billing_period_id UUID NOT NULL,
  term_enrollment_charge_id UUID,
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN',
  amount_minor BIGINT NOT NULL,
  reason TEXT NOT NULL,
  issued_by_account_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_bc_org FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_bc_org_period FOREIGN KEY (organization_id, organization_billing_period_id) REFERENCES organization_billing_period(organization_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_bc_org_branch FOREIGN KEY (organization_id, branch_id) REFERENCES branch(organization_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_bc_branch_term FOREIGN KEY (branch_id, academic_term_id) REFERENCES academic_term(branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_bc_org_charge FOREIGN KEY (organization_id, term_enrollment_charge_id) REFERENCES term_enrollment_charge(organization_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_bc_issued_by FOREIGN KEY (issued_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_bc_amount_pos CHECK (amount_minor > 0),
  CONSTRAINT ck_bc_reason_nonempty CHECK (length(btrim(reason)) >= 3)
);

CREATE INDEX ix_bc_period_created ON billing_credit (organization_billing_period_id, created_at);
CREATE INDEX ix_bc_charge ON billing_credit (term_enrollment_charge_id);

CREATE TABLE term_billing_payment (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  organization_billing_period_id UUID NOT NULL,
  provider_code VARCHAR(40) NOT NULL DEFAULT 'UNSELECTED',
  payment_reference VARCHAR(120) NOT NULL,
  idempotency_key VARCHAR(120),
  provider_transaction_id VARCHAR(160),
  amount_minor BIGINT NOT NULL,
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN',
  status payment_status NOT NULL DEFAULT 'PENDING',
  verified_evidence_reference VARCHAR(180),
  initiated_by_account_id UUID,
  confirmed_by_account_id UUID,
  failure_reason TEXT,
  metadata_json JSONB,
  initiated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_tbp_org FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tbp_org_period FOREIGN KEY (organization_id, organization_billing_period_id) REFERENCES organization_billing_period(organization_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tbp_initiated_by FOREIGN KEY (initiated_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tbp_confirmed_by FOREIGN KEY (confirmed_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_tbp_amount_pos CHECK (amount_minor > 0)
);

CREATE UNIQUE INDEX uq_tbp_payment_reference ON term_billing_payment (payment_reference);
CREATE UNIQUE INDEX uq_tbp_idempotency_key ON term_billing_payment (idempotency_key);
CREATE UNIQUE INDEX uq_tbp_provider_txn ON term_billing_payment (provider_code, provider_transaction_id)
  WHERE provider_transaction_id IS NOT NULL;
CREATE INDEX ix_tbp_period_status ON term_billing_payment (organization_billing_period_id, status);

ALTER TABLE payment_webhook_event
  ADD CONSTRAINT fk_pwe_term_billing_payment
  FOREIGN KEY (term_billing_payment_id) REFERENCES term_billing_payment(id) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE billing_ledger_entry (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  branch_id UUID,
  organization_billing_period_id UUID NOT NULL,
  academic_term_id UUID,
  term_enrollment_charge_id UUID,
  billing_credit_id UUID,
  term_billing_payment_id UUID,
  entry_type billing_ledger_entry_type NOT NULL,
  amount_minor BIGINT NOT NULL,
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN',
  description TEXT NOT NULL,
  source_reference VARCHAR(180) NOT NULL,
  idempotency_key VARCHAR(180) NOT NULL,
  actor_account_id UUID,
  occurred_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_ble_org FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_ble_org_branch FOREIGN KEY (organization_id, branch_id) REFERENCES branch(organization_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_ble_org_period FOREIGN KEY (organization_id, organization_billing_period_id) REFERENCES organization_billing_period(organization_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_ble_branch_term FOREIGN KEY (branch_id, academic_term_id) REFERENCES academic_term(branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_ble_charge FOREIGN KEY (term_enrollment_charge_id) REFERENCES term_enrollment_charge(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_ble_credit FOREIGN KEY (billing_credit_id) REFERENCES billing_credit(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_ble_payment FOREIGN KEY (term_billing_payment_id) REFERENCES term_billing_payment(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_ble_actor FOREIGN KEY (actor_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_ble_amount_nonneg CHECK (amount_minor >= 0)
);

CREATE UNIQUE INDEX uq_ble_idempotency_key ON billing_ledger_entry (idempotency_key);
CREATE INDEX ix_ble_period_occurred ON billing_ledger_entry (organization_billing_period_id, occurred_at);
CREATE INDEX ix_ble_org_occurred ON billing_ledger_entry (organization_id, occurred_at);

CREATE TABLE term_billing_document (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL,
  organization_billing_period_id UUID NOT NULL,
  term_billing_payment_id UUID,
  document_type term_billing_document_type NOT NULL,
  document_number VARCHAR(60) NOT NULL,
  currency_code CHAR(3) NOT NULL DEFAULT 'NGN',
  student_count_snapshot INTEGER NOT NULL,
  charges_total_minor BIGINT NOT NULL,
  credits_total_minor BIGINT NOT NULL,
  payments_total_minor BIGINT NOT NULL,
  balance_due_minor BIGINT NOT NULL,
  available_credit_minor BIGINT NOT NULL DEFAULT 0,
  snapshot_json JSONB NOT NULL,
  issued_by_account_id UUID,
  issued_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_tbd_org FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tbd_org_period FOREIGN KEY (organization_id, organization_billing_period_id) REFERENCES organization_billing_period(organization_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tbd_payment FOREIGN KEY (term_billing_payment_id) REFERENCES term_billing_payment(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_tbd_issued_by FOREIGN KEY (issued_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_tbd_nonneg CHECK (student_count_snapshot >= 0 AND charges_total_minor >= 0 AND credits_total_minor >= 0 AND payments_total_minor >= 0 AND balance_due_minor >= 0 AND available_credit_minor >= 0)
);

CREATE UNIQUE INDEX uq_tbd_org_doc_number ON term_billing_document (organization_id, document_number);
CREATE INDEX ix_tbd_period_issued ON term_billing_document (organization_billing_period_id, issued_at);

-- Financial integrity & immutability triggers

CREATE OR REPLACE FUNCTION enforce_term_enrollment_charge_integrity()
RETURNS TRIGGER AS $$
DECLARE
  term_session UUID;
  enroll_session UUID;
BEGIN
  SELECT academic_session_id INTO term_session
  FROM academic_term
  WHERE id = NEW.academic_term_id AND branch_id = NEW.branch_id;

  SELECT academic_session_id INTO enroll_session
  FROM student_enrollment
  WHERE id = NEW.student_enrollment_id AND branch_id = NEW.branch_id;

  IF term_session IS NULL OR enroll_session IS NULL OR term_session <> enroll_session THEN
    RAISE EXCEPTION 'Term enrollment charge term and student_enrollment must belong to the same branch academic session'
      USING ERRCODE = '23514';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.organization_id <> NEW.organization_id
       OR OLD.branch_id <> NEW.branch_id
       OR OLD.organization_billing_period_id <> NEW.organization_billing_period_id
       OR OLD.academic_term_id <> NEW.academic_term_id
       OR OLD.student_enrollment_id <> NEW.student_enrollment_id
       OR OLD.standard_unit_minor <> NEW.standard_unit_minor
       OR OLD.discount_minor <> NEW.discount_minor
       OR OLD.net_amount_minor <> NEW.net_amount_minor
       OR OLD.currency_code <> NEW.currency_code THEN
      RAISE EXCEPTION 'Original term_enrollment_charge financial record is immutable; issue a billing_credit instead'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_term_enrollment_charge_integrity
BEFORE INSERT OR UPDATE ON term_enrollment_charge
FOR EACH ROW EXECUTE FUNCTION enforce_term_enrollment_charge_integrity();

CREATE TRIGGER trg_term_enrollment_charge_nodelete
BEFORE DELETE ON term_enrollment_charge
FOR EACH ROW EXECUTE FUNCTION reject_immutable_row_mutation();

CREATE OR REPLACE FUNCTION enforce_billing_credit_platform_issuer()
RETURNS TRIGGER AS $$
DECLARE
  issuer_scope account_scope;
BEGIN
  SELECT scope_type INTO issuer_scope
  FROM user_account
  WHERE id = NEW.issued_by_account_id;

  IF issuer_scope IS DISTINCT FROM 'PLATFORM' THEN
    RAISE EXCEPTION 'Only PLATFORM accounts may issue billing_credit records'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_billing_credit_platform_issuer
BEFORE INSERT ON billing_credit
FOR EACH ROW EXECUTE FUNCTION enforce_billing_credit_platform_issuer();

CREATE TRIGGER trg_billing_credit_immutable
BEFORE UPDATE OR DELETE ON billing_credit
FOR EACH ROW EXECUTE FUNCTION reject_immutable_row_mutation();

CREATE TRIGGER trg_billing_ledger_entry_immutable
BEFORE UPDATE OR DELETE ON billing_ledger_entry
FOR EACH ROW EXECUTE FUNCTION reject_immutable_row_mutation();

CREATE TRIGGER trg_term_billing_document_immutable
BEFORE UPDATE OR DELETE ON term_billing_document
FOR EACH ROW EXECUTE FUNCTION reject_immutable_row_mutation();
