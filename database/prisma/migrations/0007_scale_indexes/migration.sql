-- Slice 9: Production Scale Covering & Partial Indexes
-- Migration 0007_scale_indexes

-- 1. Fast authenticated session validation (every protected API request)
CREATE INDEX IF NOT EXISTS ix_auth_session_active_lookup
  ON auth_session (refresh_token_hash, expires_at)
  WHERE revoked_at IS NULL;

-- 2. Active class roster & result-sheet sync lookups
CREATE INDEX IF NOT EXISTS ix_student_class_placement_active_roster
  ON student_class_placement (branch_id, school_class_id, class_arm_id, student_enrollment_id)
  WHERE effective_to IS NULL;

-- 3. Result-sheet score grid & unresolved-status filtering
CREATE INDEX IF NOT EXISTS ix_student_subject_result_sheet_status
  ON student_subject_result (result_sheet_id, subject_term_status, student_enrollment_id);

-- 4. Fast published-sheet lookup for 3-term cumulative & report batch generation
CREATE INDEX IF NOT EXISTS ix_result_sheet_published_term_subject
  ON result_sheet (branch_id, academic_term_id, class_subject_id)
  WHERE status = 'PUBLISHED';

-- 5. Progressive cumulative history & student portal lookup
CREATE INDEX IF NOT EXISTS ix_cum_snap_enroll_latest
  ON cumulative_result_snapshot (student_enrollment_id, through_term_sequence, version_number DESC);

-- 6. Annual results lookup by branch, student enrollment & version
CREATE INDEX IF NOT EXISTS ix_annual_res_branch_enroll_status
  ON annual_result (branch_id, student_enrollment_id, status, version_number DESC);

-- 7. Published report card lookups in Student Portal
CREATE INDEX IF NOT EXISTS ix_gen_report_card_portal_published
  ON generated_report_card (student_enrollment_id, academic_term_id, version_number DESC)
  WHERE status = 'PUBLISHED';

-- 8. Organization consolidated term billing rollup queries
CREATE INDEX IF NOT EXISTS ix_term_enrollment_charge_org_period_status
  ON term_enrollment_charge (organization_id, organization_billing_period_id, status);
