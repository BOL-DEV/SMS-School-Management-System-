-- Super Admin Workspace: Persistent Platform Configuration & Append-Only Security/Platform Audit Log
-- Migration 0008_super_admin_platform

CREATE TABLE platform_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  platform_name VARCHAR(120) NOT NULL DEFAULT 'BOLXOLVE',
  support_email VARCHAR(254),
  platform_base_domain VARCHAR(120) NOT NULL DEFAULT 'bolxolve.com',
  default_currency_code CHAR(3) NOT NULL DEFAULT 'NGN',
  default_organization_status organization_status NOT NULL DEFAULT 'ACTIVE',
  allow_custom_domains BOOLEAN NOT NULL DEFAULT TRUE,
  maintenance_mode BOOLEAN NOT NULL DEFAULT FALSE,
  require_branch_approval_default BOOLEAN NOT NULL DEFAULT TRUE,
  default_result_entry_mode result_entry_mode NOT NULL DEFAULT 'SUBJECT_TEACHER',
  notification_email_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by_account_id UUID,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_platform_config_updated_by
    FOREIGN KEY (updated_by_account_id)
    REFERENCES user_account(id)
    ON DELETE RESTRICT ON UPDATE CASCADE
);

-- Enforce singleton config row via functional unique index
CREATE UNIQUE INDEX uq_platform_config_singleton ON platform_config ((1));

INSERT INTO platform_config (
  platform_name,
  platform_base_domain,
  default_currency_code,
  default_organization_status,
  allow_custom_domains,
  maintenance_mode,
  require_branch_approval_default,
  default_result_entry_mode,
  notification_email_enabled
)
VALUES (
  'BOLXOLVE',
  'bolxolve.com',
  'NGN',
  'ACTIVE',
  TRUE,
  FALSE,
  TRUE,
  'SUBJECT_TEACHER',
  FALSE
);

CREATE TABLE platform_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_account_id UUID,
  actor_username VARCHAR(80),
  organization_id UUID,
  branch_id UUID,
  action_type VARCHAR(100) NOT NULL,
  severity VARCHAR(20) NOT NULL DEFAULT 'INFO',
  target_type VARCHAR(60),
  target_id VARCHAR(80),
  summary TEXT NOT NULL,
  metadata_json JSONB,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT NOW(),
  CONSTRAINT fk_pal_actor_account
    FOREIGN KEY (actor_account_id)
    REFERENCES user_account(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_pal_organization
    FOREIGN KEY (organization_id)
    REFERENCES school_organization(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_pal_branch
    FOREIGN KEY (branch_id)
    REFERENCES branch(id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_pal_severity CHECK (severity IN ('INFO', 'WARNING', 'CRITICAL'))
);

CREATE INDEX ix_platform_audit_log_created_desc ON platform_audit_log (created_at DESC);
CREATE INDEX ix_platform_audit_log_org_created_desc ON platform_audit_log (organization_id, created_at DESC);
CREATE INDEX ix_platform_audit_log_branch_created_desc ON platform_audit_log (branch_id, created_at DESC);
CREATE INDEX ix_platform_audit_log_action_created_desc ON platform_audit_log (action_type, created_at DESC);
CREATE INDEX ix_platform_audit_log_severity_created_desc ON platform_audit_log (severity, created_at DESC);

CREATE TRIGGER trg_platform_audit_log_immutable
BEFORE UPDATE OR DELETE ON platform_audit_log
FOR EACH ROW EXECUTE FUNCTION reject_immutable_row_mutation();
