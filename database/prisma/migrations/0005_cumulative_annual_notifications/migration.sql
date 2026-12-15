-- Migration 0005: Cumulative & Annual Results (§48/§50), Branch-Owned Transfer Ref,
-- Annual Report Cards and PostgreSQL In-App Notifications (§49.4 / Stage 10).

-- 1. New enums for cumulative visibility, annual result lifecycle, and report scope.
CREATE TYPE cumulative_visibility_mode AS ENUM (
  'AFTER_EACH_TERM_PUBLICATION',
  'MANUAL_RELEASE',
  'ANNUAL_ONLY'
);

CREATE TYPE annual_result_mode AS ENUM (
  'REQUIRED',
  'OPTIONAL'
);

CREATE TYPE cumulative_result_status AS ENUM (
  'PROVISIONAL',
  'READY',
  'FINALIZED',
  'NEEDS_RECALCULATION',
  'SUPERSEDED'
);

CREATE TYPE report_scope AS ENUM (
  'TERM',
  'ANNUAL'
);

-- 2. Extend BranchSettings, Student, and StudentSubjectResult.
ALTER TABLE branch_settings
  ADD COLUMN cumulative_visibility_mode CUMULATIVE_VISIBILITY_MODE NOT NULL DEFAULT 'AFTER_EACH_TERM_PUBLICATION',
  ADD COLUMN annual_result_mode ANNUAL_RESULT_MODE NOT NULL DEFAULT 'REQUIRED',
  ADD COLUMN allow_single_term_cumulative BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE student
  ADD COLUMN previous_admission_reference VARCHAR(80);

ALTER TABLE student_subject_result
  ADD COLUMN subject_term_status ASSESSMENT_ENTRY_STATUS NOT NULL DEFAULT 'MISSING';

-- 3. CumulativeResultSnapshot & AnnualResult / AnnualResultSubject.
CREATE TABLE cumulative_result_snapshot (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  student_enrollment_id UUID NOT NULL,
  academic_session_id UUID NOT NULL,
  through_term_sequence INTEGER NOT NULL,
  version_number INTEGER NOT NULL,
  status CUMULATIVE_RESULT_STATUS NOT NULL DEFAULT 'PROVISIONAL',
  overall_average_unrounded DECIMAL(10,4),
  overall_average_display DECIMAL(5,2),
  grade_label VARCHAR(20),
  grade_remark VARCHAR(150),
  calculation_policy_version VARCHAR(40) NOT NULL,
  source_result_sheet_version_ids JSONB NOT NULL,
  subject_breakdown JSONB NOT NULL,
  has_unresolved_entries BOOLEAN NOT NULL DEFAULT false,
  computed_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  released_at TIMESTAMPTZ(6),
  released_by_account_id UUID,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_cum_snap_branch FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_cum_snap_enroll_tenant FOREIGN KEY (branch_id, student_enrollment_id) REFERENCES student_enrollment(branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_cum_snap_session_tenant FOREIGN KEY (branch_id, academic_session_id) REFERENCES academic_session(branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_cum_snap_released_by FOREIGN KEY (released_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_cum_snap_avg_range CHECK (
    (overall_average_unrounded IS NULL AND overall_average_display IS NULL)
    OR (overall_average_unrounded >= 0 AND overall_average_unrounded <= 100 AND overall_average_display >= 0 AND overall_average_display <= 100)
  ),
  CONSTRAINT ck_cum_snap_ver_pos CHECK (version_number >= 1 AND through_term_sequence >= 1)
);

CREATE UNIQUE INDEX uq_cum_snap_enroll_seq_ver
  ON cumulative_result_snapshot (student_enrollment_id, through_term_sequence, version_number);
CREATE UNIQUE INDEX uq_cum_snap_branch_id
  ON cumulative_result_snapshot (branch_id, id);
CREATE INDEX ix_cum_snap_branch_session_status
  ON cumulative_result_snapshot (branch_id, academic_session_id, status);

CREATE TABLE annual_result (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  student_enrollment_id UUID NOT NULL,
  academic_session_id UUID NOT NULL,
  version_number INTEGER NOT NULL,
  status CUMULATIVE_RESULT_STATUS NOT NULL DEFAULT 'FINALIZED',
  overall_average_unrounded DECIMAL(10,4) NOT NULL,
  overall_average_display DECIMAL(5,2) NOT NULL,
  grading_scale_id UUID,
  grade_label VARCHAR(20),
  grade_remark VARCHAR(150),
  calculation_policy_version VARCHAR(40) NOT NULL,
  source_result_sheet_version_ids JSONB NOT NULL,
  finalized_by_account_id UUID NOT NULL,
  finalized_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  supersedes_id UUID,
  reason TEXT,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_annual_res_branch FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_annual_res_enroll_tenant FOREIGN KEY (branch_id, student_enrollment_id) REFERENCES student_enrollment(branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_annual_res_session_tenant FOREIGN KEY (branch_id, academic_session_id) REFERENCES academic_session(branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_annual_res_scale_tenant FOREIGN KEY (branch_id, grading_scale_id) REFERENCES grading_scale(branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_annual_res_finalized_by FOREIGN KEY (finalized_by_account_id) REFERENCES user_account(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_annual_res_avg_range CHECK (
    overall_average_unrounded >= 0 AND overall_average_unrounded <= 100
    AND overall_average_display >= 0 AND overall_average_display <= 100
  ),
  CONSTRAINT ck_annual_res_status CHECK (status IN ('FINALIZED', 'NEEDS_RECALCULATION', 'SUPERSEDED')),
  CONSTRAINT ck_annual_res_ver_pos CHECK (version_number >= 1)
);

CREATE UNIQUE INDEX uq_annual_res_enroll_ver
  ON annual_result (student_enrollment_id, version_number);
CREATE UNIQUE INDEX uq_annual_res_branch_id
  ON annual_result (branch_id, id);
ALTER TABLE annual_result
  ADD CONSTRAINT fk_annual_res_supersedes_tenant
  FOREIGN KEY (branch_id, supersedes_id) REFERENCES annual_result(branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX uq_annual_res_active_finalized
  ON annual_result (student_enrollment_id)
  WHERE status = 'FINALIZED';
CREATE INDEX ix_annual_res_branch_session_status
  ON annual_result (branch_id, academic_session_id, status);

CREATE TABLE annual_result_subject (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  branch_id UUID NOT NULL,
  annual_result_id UUID NOT NULL,
  class_subject_id UUID NOT NULL,
  subject_name_snapshot VARCHAR(120) NOT NULL,
  subject_code_snapshot VARCHAR(40) NOT NULL,
  term_breakdown JSONB NOT NULL,
  eligible_term_count INTEGER NOT NULL,
  cumulative_average_unrounded DECIMAL(10,4) NOT NULL,
  cumulative_average_display DECIMAL(5,2) NOT NULL,
  grade_label VARCHAR(20),
  grade_remark VARCHAR(150),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_annual_subj_branch FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_annual_subj_res_tenant FOREIGN KEY (branch_id, annual_result_id) REFERENCES annual_result(branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_annual_subj_cs_tenant FOREIGN KEY (branch_id, class_subject_id) REFERENCES class_subject(branch_id, id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_annual_subj_avg_range CHECK (
    cumulative_average_unrounded >= 0 AND cumulative_average_unrounded <= 100
    AND cumulative_average_display >= 0 AND cumulative_average_display <= 100
  ),
  CONSTRAINT ck_annual_subj_term_cnt CHECK (eligible_term_count >= 1)
);

CREATE UNIQUE INDEX uq_annual_subj_res_cs
  ON annual_result_subject (annual_result_id, class_subject_id);
CREATE INDEX ix_annual_subj_branch_res
  ON annual_result_subject (branch_id, annual_result_id);

-- Session-match & immutability triggers for CumulativeResultSnapshot and AnnualResult.
CREATE OR REPLACE FUNCTION enforce_session_result_match()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_enroll_session UUID;
BEGIN
  SELECT academic_session_id INTO v_enroll_session
  FROM student_enrollment
  WHERE id = NEW.student_enrollment_id AND branch_id = NEW.branch_id;

  IF v_enroll_session IS NULL OR v_enroll_session IS DISTINCT FROM NEW.academic_session_id THEN
    RAISE EXCEPTION 'Cumulative or annual result academic_session_id must match student_enrollment session'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_cum_snap_session_match
BEFORE INSERT OR UPDATE OF branch_id, student_enrollment_id, academic_session_id
ON cumulative_result_snapshot
FOR EACH ROW EXECUTE FUNCTION enforce_session_result_match();

CREATE TRIGGER trg_annual_res_session_match
BEFORE INSERT OR UPDATE OF branch_id, student_enrollment_id, academic_session_id
ON annual_result
FOR EACH ROW EXECUTE FUNCTION enforce_session_result_match();

CREATE OR REPLACE FUNCTION guard_annual_result_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'annual_result rows are immutable and cannot be deleted' USING ERRCODE = '55000';
  END IF;
  IF NEW.overall_average_unrounded IS DISTINCT FROM OLD.overall_average_unrounded
     OR NEW.overall_average_display IS DISTINCT FROM OLD.overall_average_display
     OR NEW.source_result_sheet_version_ids IS DISTINCT FROM OLD.source_result_sheet_version_ids
     OR NEW.calculation_policy_version IS DISTINCT FROM OLD.calculation_policy_version THEN
    RAISE EXCEPTION 'annual_result calculated snapshot fields are immutable; create a new version instead'
      USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_annual_res_immutable
BEFORE UPDATE OR DELETE ON annual_result
FOR EACH ROW EXECUTE FUNCTION guard_annual_result_mutation();

CREATE TRIGGER trg_annual_subj_immutable
BEFORE UPDATE OR DELETE ON annual_result_subject
FOR EACH ROW EXECUTE FUNCTION reject_immutable_row_mutation();

-- 4. Support TERM and ANNUAL report scopes on report batches & generated report cards.
ALTER TABLE report_card_generation_batch
  ADD COLUMN report_scope REPORT_SCOPE NOT NULL DEFAULT 'TERM',
  ADD COLUMN academic_session_id UUID,
  ALTER COLUMN academic_term_id DROP NOT NULL;

ALTER TABLE report_card_generation_batch
  ADD CONSTRAINT fk_report_batch_session_tenant
  FOREIGN KEY (branch_id, academic_session_id)
  REFERENCES academic_session (branch_id, id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE report_card_generation_batch
  ADD CONSTRAINT ck_report_batch_scope_refs CHECK (
    (report_scope = 'TERM' AND academic_term_id IS NOT NULL)
    OR (report_scope = 'ANNUAL' AND academic_session_id IS NOT NULL)
  );

ALTER TABLE generated_report_card
  ADD COLUMN report_scope REPORT_SCOPE NOT NULL DEFAULT 'TERM',
  ADD COLUMN academic_session_id UUID,
  ADD COLUMN annual_result_id UUID,
  ALTER COLUMN academic_term_id DROP NOT NULL;

ALTER TABLE generated_report_card
  ADD CONSTRAINT fk_gen_report_session_tenant
  FOREIGN KEY (branch_id, academic_session_id)
  REFERENCES academic_session (branch_id, id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE generated_report_card
  ADD CONSTRAINT fk_gen_report_annual_tenant
  FOREIGN KEY (branch_id, annual_result_id)
  REFERENCES annual_result (branch_id, id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE generated_report_card
  ADD CONSTRAINT ck_gen_report_scope_refs CHECK (
    (report_scope = 'TERM' AND academic_term_id IS NOT NULL AND annual_result_id IS NULL)
    OR (report_scope = 'ANNUAL' AND academic_session_id IS NOT NULL AND annual_result_id IS NOT NULL)
  );

DROP INDEX uq_gen_report_published_per_term;
CREATE UNIQUE INDEX uq_gen_report_pub_term
  ON generated_report_card (student_enrollment_id, academic_term_id)
  WHERE status = 'PUBLISHED' AND report_scope = 'TERM';

CREATE UNIQUE INDEX uq_gen_report_pub_annual
  ON generated_report_card (student_enrollment_id, academic_session_id)
  WHERE status = 'PUBLISHED' AND report_scope = 'ANNUAL';

CREATE UNIQUE INDEX uq_gen_report_annual_ver
  ON generated_report_card (student_enrollment_id, academic_session_id, version_number)
  WHERE report_scope = 'ANNUAL';

CREATE OR REPLACE FUNCTION enforce_report_session_match()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_enroll_session UUID;
  v_term_session UUID;
BEGIN
  SELECT academic_session_id INTO v_enroll_session
  FROM student_enrollment
  WHERE id = NEW.student_enrollment_id AND branch_id = NEW.branch_id;

  IF v_enroll_session IS NULL THEN
    RAISE EXCEPTION 'Report record references invalid student_enrollment for branch' USING ERRCODE = '23514';
  END IF;

  IF TG_TABLE_NAME = 'generated_report_card' AND NEW.report_scope = 'ANNUAL' THEN
    IF NEW.academic_session_id IS DISTINCT FROM v_enroll_session THEN
      RAISE EXCEPTION 'Annual report academic_session_id must match student_enrollment session'
        USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  SELECT academic_session_id INTO v_term_session
  FROM academic_term
  WHERE id = NEW.academic_term_id AND branch_id = NEW.branch_id;

  IF v_term_session IS NULL OR v_enroll_session IS DISTINCT FROM v_term_session THEN
    RAISE EXCEPTION 'Report record enrollment and academic term must belong to the same session and branch'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- 5. PostgreSQL In-App Notifications (§49.4 / Stage 10 Notifications module).
CREATE TABLE in_app_notification (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  recipient_account_id UUID NOT NULL,
  scope_type ACCOUNT_SCOPE NOT NULL,
  organization_id UUID,
  branch_id UUID,
  type VARCHAR(80) NOT NULL,
  title VARCHAR(180) NOT NULL,
  body TEXT NOT NULL,
  link_path VARCHAR(255),
  metadata_json JSONB,
  read_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notif_recipient FOREIGN KEY (recipient_account_id) REFERENCES user_account(id) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_notif_org FOREIGN KEY (organization_id) REFERENCES school_organization(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_notif_branch FOREIGN KEY (branch_id) REFERENCES branch(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT ck_notif_scope CHECK (
    (scope_type = 'PLATFORM' AND organization_id IS NULL AND branch_id IS NULL)
    OR (scope_type = 'ORGANIZATION' AND organization_id IS NOT NULL AND branch_id IS NULL)
    OR (scope_type = 'BRANCH' AND branch_id IS NOT NULL AND organization_id IS NULL)
  )
);

CREATE INDEX ix_notif_recipient_unread
  ON in_app_notification (recipient_account_id, read_at, created_at);
CREATE INDEX ix_notif_branch_created
  ON in_app_notification (branch_id, created_at);
