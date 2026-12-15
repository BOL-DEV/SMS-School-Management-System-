-- Audit hardening migration for the BOLXOLVE School Management Platform.
-- Preserves 0001_init, 0002_integrity and 0003_workflow_guards history while
-- closing tenant-isolation, workflow-immutability, overlap, payment and v2.3 spec gaps.

-- 1. Align AssessmentEntryStatus with Working Spec v2.3 (§48.6.1) and precision (§50.1).
ALTER TABLE assessment_score DROP CONSTRAINT ck_assessment_score_status;
DROP TRIGGER trg_assessment_score_component ON assessment_score;

CREATE TYPE assessment_entry_status_new AS ENUM (
  'SCORED',
  'ABSENT',
  'MISSING',
  'EXEMPTED',
  'NOT_APPLICABLE'
);

ALTER TABLE assessment_score
  ALTER COLUMN entry_status TYPE assessment_entry_status_new
  USING (
    CASE
      WHEN entry_status::text = 'EXCUSED' THEN 'EXEMPTED'
      ELSE entry_status::text
    END
  )::assessment_entry_status_new;

DROP TYPE assessment_entry_status;
ALTER TYPE assessment_entry_status_new RENAME TO assessment_entry_status;

CREATE TRIGGER trg_assessment_score_component
BEFORE INSERT OR UPDATE OF branch_id, student_subject_result_id, assessment_component_id, score, entry_status
ON assessment_score
FOR EACH ROW EXECUTE FUNCTION enforce_assessment_score_component();

ALTER TABLE assessment_score
  ADD CONSTRAINT ck_assessment_score_status CHECK (
    (entry_status = 'SCORED' AND score IS NOT NULL AND score >= 0)
    OR (entry_status IN ('ABSENT', 'MISSING', 'EXEMPTED', 'NOT_APPLICABLE') AND score IS NULL)
  );

-- Retain unrounded intermediate/term percentage precision (4 decimal places).
ALTER TABLE student_subject_result
  ALTER COLUMN percentage TYPE DECIMAL(10,4);

-- 2. Add missing cross-branch composite foreign keys on branch-owned tables.
ALTER TABLE assessment_structure
  ADD CONSTRAINT fk_assessment_struct_scale_tenant
  FOREIGN KEY (branch_id, grading_scale_id)
  REFERENCES grading_scale (branch_id, id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE report_card_comment
  ADD CONSTRAINT fk_report_comment_enroll_tenant
  FOREIGN KEY (branch_id, student_enrollment_id)
  REFERENCES student_enrollment (branch_id, id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE report_card_comment
  ADD CONSTRAINT fk_report_comment_term_tenant
  FOREIGN KEY (branch_id, academic_term_id)
  REFERENCES academic_term (branch_id, id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE report_card_generation_batch
  ADD CONSTRAINT fk_report_batch_tmpl_ver_tenant
  FOREIGN KEY (branch_id, template_version_id)
  REFERENCES report_card_template_version (branch_id, id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE generated_report_card
  ADD CONSTRAINT fk_gen_report_tmpl_ver_tenant
  FOREIGN KEY (branch_id, template_version_id)
  REFERENCES report_card_template_version (branch_id, id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE generated_report_card
  ADD CONSTRAINT fk_gen_report_batch_tenant
  FOREIGN KEY (branch_id, generation_batch_id)
  REFERENCES report_card_generation_batch (branch_id, id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE generated_report_card
  ADD CONSTRAINT fk_gen_report_supersedes_tenant
  FOREIGN KEY (branch_id, supersedes_id)
  REFERENCES generated_report_card (branch_id, id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE student_promotion_record
  ADD CONSTRAINT fk_promotion_student_tenant
  FOREIGN KEY (branch_id, student_id)
  REFERENCES student (branch_id, id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE student_promotion_record
  ADD CONSTRAINT fk_promotion_term_tenant
  FOREIGN KEY (branch_id, promotion_term_id)
  REFERENCES academic_term (branch_id, id)
  ON DELETE RESTRICT ON UPDATE CASCADE;

-- Enforce matching academic session between enrollment and term on report comments/cards.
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

  SELECT academic_session_id INTO v_term_session
  FROM academic_term
  WHERE id = NEW.academic_term_id AND branch_id = NEW.branch_id;

  IF v_enroll_session IS NULL OR v_term_session IS NULL OR v_enroll_session IS DISTINCT FROM v_term_session THEN
    RAISE EXCEPTION 'Report record enrollment and academic term must belong to the same session and branch'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_report_comment_session_match
BEFORE INSERT OR UPDATE OF branch_id, student_enrollment_id, academic_term_id
ON report_card_comment
FOR EACH ROW EXECUTE FUNCTION enforce_report_session_match();

CREATE TRIGGER trg_generated_report_session_match
BEFORE INSERT OR UPDATE OF branch_id, student_enrollment_id, academic_term_id
ON generated_report_card
FOR EACH ROW EXECUTE FUNCTION enforce_report_session_match();

-- Enforce same-branch and same-sheet consistency on result_audit_log nullable references.
CREATE OR REPLACE FUNCTION enforce_result_audit_log_tenant()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.student_subject_result_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM student_subject_result ssr
    WHERE ssr.id = NEW.student_subject_result_id
      AND ssr.branch_id = NEW.branch_id
      AND ssr.result_sheet_id = NEW.result_sheet_id
  ) THEN
    RAISE EXCEPTION 'Audit log student_subject_result does not match branch and result sheet'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.assessment_score_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM assessment_score asc_row
    JOIN student_subject_result ssr ON ssr.id = asc_row.student_subject_result_id
    WHERE asc_row.id = NEW.assessment_score_id
      AND asc_row.branch_id = NEW.branch_id
      AND ssr.result_sheet_id = NEW.result_sheet_id
  ) THEN
    RAISE EXCEPTION 'Audit log assessment_score does not match branch and result sheet'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_result_audit_log_tenant
BEFORE INSERT OR UPDATE OF branch_id, result_sheet_id, student_subject_result_id, assessment_score_id
ON result_audit_log
FOR EACH ROW EXECUTE FUNCTION enforce_result_audit_log_tenant();

-- 3. Partial unique indexes for report publication, submission & payment idempotency.
CREATE UNIQUE INDEX uq_gen_report_published_per_term
  ON generated_report_card (student_enrollment_id, academic_term_id)
  WHERE status = 'PUBLISHED';

CREATE UNIQUE INDEX uq_sub_payment_provider_tx_id
  ON subscription_payment (provider, provider_transaction_id)
  WHERE provider_transaction_id IS NOT NULL;

CREATE UNIQUE INDEX uq_result_sheet_sub_active
  ON result_sheet_submission (result_sheet_id)
  WHERE status = 'SUBMITTED';

-- 4. Temporal, placement, term-bounds and whole-class/arm overlap protections.
ALTER TABLE class_teacher_assignment
  DROP CONSTRAINT ck_class_teacher_assignment_dates,
  ADD CONSTRAINT ck_class_teacher_assignment_dates
  CHECK (effective_to IS NULL OR effective_to >= effective_from);

ALTER TABLE teaching_assignment
  DROP CONSTRAINT ck_teaching_assignment_dates,
  ADD CONSTRAINT ck_teaching_assignment_dates
  CHECK (effective_to IS NULL OR effective_to >= effective_from);

ALTER TABLE student_class_placement
  ADD CONSTRAINT ck_placement_dates_valid
  CHECK (effective_to IS NULL OR effective_to >= effective_from);

CREATE OR REPLACE FUNCTION enforce_placement_no_overlap()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM student_class_placement p
    WHERE p.student_enrollment_id = NEW.student_enrollment_id
      AND p.id <> NEW.id
      AND p.effective_from <= COALESCE(NEW.effective_to, DATE '9999-12-31')
      AND COALESCE(p.effective_to, DATE '9999-12-31') >= NEW.effective_from
  ) THEN
    RAISE EXCEPTION 'Student class placement date ranges cannot overlap within the same enrollment'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_placement_no_overlap
BEFORE INSERT OR UPDATE OF student_enrollment_id, effective_from, effective_to
ON student_class_placement
FOR EACH ROW EXECUTE FUNCTION enforce_placement_no_overlap();

CREATE OR REPLACE FUNCTION enforce_academic_term_bounds()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_session_start DATE;
  v_session_end DATE;
BEGIN
  SELECT start_date, end_date INTO v_session_start, v_session_end
  FROM academic_session
  WHERE id = NEW.academic_session_id AND branch_id = NEW.branch_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Academic term references an invalid session for its branch'
      USING ERRCODE = '23514';
  END IF;

  IF NEW.start_date < v_session_start OR NEW.end_date > v_session_end THEN
    RAISE EXCEPTION 'Academic term dates must fall within parent academic session dates'
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM academic_term t
    WHERE t.academic_session_id = NEW.academic_session_id
      AND t.id <> NEW.id
      AND t.start_date <= NEW.end_date
      AND t.end_date >= NEW.start_date
  ) THEN
    RAISE EXCEPTION 'Academic term dates cannot overlap within the same academic session'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_academic_term_bounds
BEFORE INSERT OR UPDATE OF branch_id, academic_session_id, start_date, end_date
ON academic_term
FOR EACH ROW EXECUTE FUNCTION enforce_academic_term_bounds();

CREATE OR REPLACE FUNCTION enforce_class_teacher_arm_overlap()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = 'ACTIVE' AND EXISTS (
    SELECT 1
    FROM class_teacher_assignment cta
    WHERE cta.branch_id = NEW.branch_id
      AND cta.academic_session_id = NEW.academic_session_id
      AND cta.school_class_id = NEW.school_class_id
      AND cta.status = 'ACTIVE'
      AND cta.id <> NEW.id
      AND (cta.class_arm_id IS NULL OR NEW.class_arm_id IS NULL)
  ) THEN
    RAISE EXCEPTION 'Whole-class and arm-specific Class Teacher assignments cannot both be active for the same class and session'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_class_teacher_arm_overlap
BEFORE INSERT OR UPDATE OF branch_id, academic_session_id, school_class_id, class_arm_id, status
ON class_teacher_assignment
FOR EACH ROW EXECUTE FUNCTION enforce_class_teacher_arm_overlap();

CREATE OR REPLACE FUNCTION enforce_teaching_assignment_arm_overlap()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = 'ACTIVE' AND EXISTS (
    SELECT 1
    FROM teaching_assignment ta
    WHERE ta.branch_id = NEW.branch_id
      AND ta.class_subject_id = NEW.class_subject_id
      AND ta.status = 'ACTIVE'
      AND ta.id <> NEW.id
      AND (ta.class_arm_id IS NULL OR NEW.class_arm_id IS NULL)
  ) THEN
    RAISE EXCEPTION 'Whole-class and arm-specific Teaching Assignments cannot both be active for the same class subject'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_teaching_assignment_arm_overlap
BEFORE INSERT OR UPDATE OF branch_id, class_subject_id, class_arm_id, status
ON teaching_assignment
FOR EACH ROW EXECUTE FUNCTION enforce_teaching_assignment_arm_overlap();

CREATE OR REPLACE FUNCTION enforce_result_sheet_arm_overlap()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM result_sheet rs
    WHERE rs.class_subject_id = NEW.class_subject_id
      AND rs.academic_term_id = NEW.academic_term_id
      AND rs.id <> NEW.id
      AND (rs.class_arm_id IS NULL OR NEW.class_arm_id IS NULL)
  ) THEN
    RAISE EXCEPTION 'Whole-class and arm-specific result sheets cannot coexist for the same class subject and term'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_result_sheet_arm_overlap
BEFORE INSERT OR UPDATE OF class_subject_id, academic_term_id, class_arm_id
ON result_sheet
FOR EACH ROW EXECUTE FUNCTION enforce_result_sheet_arm_overlap();

-- 5. Workflow immutability guards, teaching request null-reviewer fix & self-review deadlock fix.
CREATE OR REPLACE FUNCTION enforce_teaching_request_reviewer()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_school_class_id UUID;
  v_session_id UUID;
  v_term_start DATE;
  v_term_end DATE;
BEGIN
  IF NEW.status IN ('APPROVED', 'REJECTED') AND NEW.reviewed_by_account_id IS NULL THEN
    RAISE EXCEPTION 'Approved or rejected teaching assignment request must record reviewed_by_account_id'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.reviewed_by_account_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT cs.school_class_id, cs.academic_session_id, s.start_date, s.end_date
    INTO v_school_class_id, v_session_id, v_term_start, v_term_end
  FROM class_subject cs
  JOIN academic_session s ON s.id = cs.academic_session_id AND s.branch_id = cs.branch_id
  WHERE cs.id = NEW.class_subject_id AND cs.branch_id = NEW.branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Teaching request class subject or session is invalid' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM class_teacher_assignment cta
    JOIN teacher_profile tp ON tp.id = cta.teacher_profile_id AND tp.branch_id = cta.branch_id
    JOIN user_account ua ON ua.id = tp.account_id AND ua.branch_id = tp.branch_id AND ua.status = 'ACTIVE'
    WHERE cta.branch_id = NEW.branch_id
      AND cta.school_class_id = v_school_class_id
      AND cta.academic_session_id = v_session_id
      AND cta.status = 'ACTIVE'
      AND ua.id = NEW.reviewed_by_account_id
      AND cta.effective_from <= v_term_end
      AND (cta.effective_to IS NULL OR cta.effective_to >= v_term_start)
      AND (cta.class_arm_id IS NULL OR cta.class_arm_id IS NOT DISTINCT FROM NEW.class_arm_id)
  ) THEN
    RAISE EXCEPTION 'Teaching assignment request must be reviewed by the assigned Class Teacher' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

-- Resolve SUBJECT_TEACHER + DIRECT_PUBLISH self-review deadlock when submitter is also Class Teacher.
CREATE OR REPLACE FUNCTION enforce_result_review_authority()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_submitter UUID;
  v_school_class_id UUID;
  v_session_id UUID;
  v_term_start DATE;
  v_term_end DATE;
  v_class_arm_id UUID;
  v_entry_mode result_entry_mode;
  v_approval_mode approval_mode;
  v_submitter_is_class_teacher BOOLEAN;
BEGIN
  SELECT submitter_account_id INTO v_submitter
  FROM result_sheet_submission
  WHERE id = NEW.submission_id
    AND result_sheet_id = NEW.result_sheet_id
    AND branch_id = NEW.branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Review must reference a submission for the same result sheet and branch' USING ERRCODE = '23514';
  END IF;
  IF v_submitter = NEW.reviewed_by_account_id THEN
    RAISE EXCEPTION 'A submitter cannot review their own submission' USING ERRCODE = '23514';
  END IF;
  SELECT cs.school_class_id, t.academic_session_id, t.start_date, t.end_date, rs.class_arm_id,
         rs.result_entry_mode_snapshot, rs.approval_mode_snapshot
    INTO v_school_class_id, v_session_id, v_term_start, v_term_end, v_class_arm_id,
         v_entry_mode, v_approval_mode
  FROM result_sheet rs
  JOIN class_subject cs ON cs.id = rs.class_subject_id AND cs.branch_id = rs.branch_id
  JOIN academic_term t ON t.id = rs.academic_term_id AND t.branch_id = rs.branch_id
  WHERE rs.id = NEW.result_sheet_id AND rs.branch_id = NEW.branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Review references an invalid result sheet' USING ERRCODE = '23514';
  END IF;

  IF NEW.review_stage = 'CLASS_TEACHER_REVIEW' THEN
    IF v_entry_mode IS DISTINCT FROM 'SUBJECT_TEACHER' THEN
      RAISE EXCEPTION 'Class Teacher review stage is reserved for Subject Teacher result entry mode' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM class_teacher_assignment cta
      JOIN teacher_profile tp ON tp.id = cta.teacher_profile_id AND tp.branch_id = cta.branch_id
      JOIN user_account ua ON ua.id = tp.account_id AND ua.branch_id = tp.branch_id AND ua.status = 'ACTIVE'
      WHERE cta.branch_id = NEW.branch_id
        AND cta.school_class_id = v_school_class_id
        AND cta.academic_session_id = v_session_id
        AND cta.status = 'ACTIVE'
        AND tp.account_id = NEW.reviewed_by_account_id
        AND cta.effective_from <= v_term_end
        AND (cta.effective_to IS NULL OR cta.effective_to >= v_term_start)
        AND ((v_class_arm_id IS NULL AND cta.class_arm_id IS NULL)
          OR (v_class_arm_id IS NOT NULL AND (cta.class_arm_id IS NULL OR cta.class_arm_id = v_class_arm_id)))
    ) THEN
      RAISE EXCEPTION 'Class Teacher review must be performed by the assigned Class Teacher' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.review_stage = 'BRANCH_APPROVAL' THEN
    SELECT EXISTS (
      SELECT 1
      FROM class_teacher_assignment cta
      JOIN teacher_profile tp ON tp.id = cta.teacher_profile_id AND tp.branch_id = cta.branch_id
      WHERE cta.branch_id = NEW.branch_id
        AND cta.school_class_id = v_school_class_id
        AND cta.academic_session_id = v_session_id
        AND cta.status = 'ACTIVE'
        AND tp.account_id = v_submitter
        AND cta.effective_from <= v_term_end
        AND (cta.effective_to IS NULL OR cta.effective_to >= v_term_start)
        AND ((v_class_arm_id IS NULL AND cta.class_arm_id IS NULL)
          OR (v_class_arm_id IS NOT NULL AND (cta.class_arm_id IS NULL OR cta.class_arm_id = v_class_arm_id)))
    ) INTO v_submitter_is_class_teacher;

    IF v_approval_mode IS DISTINCT FROM 'REQUIRES_APPROVAL'
       AND NOT (v_entry_mode = 'SUBJECT_TEACHER' AND v_submitter_is_class_teacher) THEN
      RAISE EXCEPTION 'Branch approval is not part of this result sheet approval mode' USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM user_account ua
      JOIN branch b ON b.id = NEW.branch_id
      JOIN account_role ar ON ar.account_id = ua.id
      JOIN role r ON r.id = ar.role_id
      JOIN role_permission rp ON rp.role_id = r.id
      JOIN permission p ON p.id = rp.permission_id
      WHERE ua.id = NEW.reviewed_by_account_id
        AND ua.status = 'ACTIVE'
        AND p.key = 'results.approve'
        AND (
          (ua.scope_type = 'BRANCH' AND ua.branch_id = NEW.branch_id
            AND r.scope_type = 'BRANCH' AND r.branch_id = NEW.branch_id)
          OR
          (ua.scope_type = 'ORGANIZATION' AND ua.organization_id = b.organization_id
            AND r.scope_type = 'ORGANIZATION' AND r.organization_id = b.organization_id)
        )
    ) THEN
      RAISE EXCEPTION 'Branch approval requires the results.approve permission in the same tenant scope' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Prevent score/result mutations once a ResultSheet leaves editable states.
CREATE OR REPLACE FUNCTION enforce_result_sheet_editable()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_sheet_id UUID;
  v_status result_sheet_status;
BEGIN
  IF TG_TABLE_NAME = 'student_subject_result' THEN
    v_sheet_id := COALESCE(NEW.result_sheet_id, OLD.result_sheet_id);
  ELSE
    SELECT result_sheet_id INTO v_sheet_id
    FROM student_subject_result
    WHERE id = COALESCE(NEW.student_subject_result_id, OLD.student_subject_result_id);
  END IF;

  SELECT status INTO v_status FROM result_sheet WHERE id = v_sheet_id;
  IF v_status NOT IN ('DRAFT', 'RETURNED_FOR_CORRECTION', 'REOPENED') THEN
    RAISE EXCEPTION 'Result scores cannot be modified while result sheet status is %', v_status
      USING ERRCODE = '55000';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_student_result_sheet_editable
BEFORE INSERT OR UPDATE OR DELETE ON student_subject_result
FOR EACH ROW EXECUTE FUNCTION enforce_result_sheet_editable();

CREATE TRIGGER trg_assessment_score_sheet_editable
BEFORE INSERT OR UPDATE OR DELETE ON assessment_score
FOR EACH ROW EXECUTE FUNCTION enforce_result_sheet_editable();

-- Prevent lowering component max_score below already recorded SCORED values.
CREATE OR REPLACE FUNCTION enforce_component_max_score_bounds()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.max_score < OLD.max_score AND EXISTS (
    SELECT 1 FROM assessment_score
    WHERE assessment_component_id = NEW.id
      AND entry_status = 'SCORED'
      AND score > NEW.max_score
  ) THEN
    RAISE EXCEPTION 'Cannot lower component max_score below existing recorded scores'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_component_max_score_bounds
BEFORE UPDATE OF max_score ON assessment_component
FOR EACH ROW EXECUTE FUNCTION enforce_component_max_score_bounds();

-- Append-only / delete protections for review, submission, billing invoice & subscription events.
CREATE TRIGGER trg_result_review_immutable
BEFORE UPDATE OR DELETE ON result_review
FOR EACH ROW EXECUTE FUNCTION reject_immutable_row_mutation();

CREATE TRIGGER trg_subscription_event_immutable
BEFORE UPDATE OR DELETE ON subscription_event
FOR EACH ROW EXECUTE FUNCTION reject_immutable_row_mutation();

CREATE OR REPLACE FUNCTION reject_row_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% rows cannot be deleted', TG_TABLE_NAME
    USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER trg_result_sheet_submission_nodelete
BEFORE DELETE ON result_sheet_submission
FOR EACH ROW EXECUTE FUNCTION reject_row_delete();

CREATE TRIGGER trg_billing_invoice_nodelete
BEFORE DELETE ON billing_invoice
FOR EACH ROW EXECUTE FUNCTION reject_row_delete();
