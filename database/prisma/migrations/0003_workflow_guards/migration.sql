-- Workflow and cross-row integrity guards for the BOLXOLVE School Management Platform.
-- PostgreSQL 18 / Prisma ORM 7 baseline.
-- These guards complement, rather than replace, service-layer authorization and transactions.

-- 1. Prevent assigning a role outside the user's account scope.
CREATE OR REPLACE FUNCTION enforce_account_role_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_account user_account%ROWTYPE;
  v_role role%ROWTYPE;
BEGIN
  SELECT * INTO v_account FROM user_account WHERE id = NEW.account_id;
  SELECT * INTO v_role FROM role WHERE id = NEW.role_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Role % does not exist', NEW.role_id USING ERRCODE = '23503';
  END IF;
  IF v_account.scope_type IS DISTINCT FROM v_role.scope_type
     OR v_account.organization_id IS DISTINCT FROM v_role.organization_id
     OR v_account.branch_id IS DISTINCT FROM v_role.branch_id THEN
    RAISE EXCEPTION 'Account and role scopes do not match' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_account_role_scope
BEFORE INSERT OR UPDATE OF account_id, role_id ON account_role
FOR EACH ROW EXECUTE FUNCTION enforce_account_role_scope();

-- 2. Branch users can only use branch-local class subjects and arms.
CREATE OR REPLACE FUNCTION enforce_assignment_class_arm_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_school_class_id UUID;
BEGIN
  SELECT school_class_id INTO v_school_class_id
  FROM class_subject
  WHERE id = NEW.class_subject_id AND branch_id = NEW.branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Class subject is not part of the assignment branch' USING ERRCODE = '23514';
  END IF;
  IF NEW.class_arm_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM class_arm
    WHERE id = NEW.class_arm_id
      AND branch_id = NEW.branch_id
      AND school_class_id = v_school_class_id
  ) THEN
    RAISE EXCEPTION 'Class arm does not belong to the assigned class and branch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_teaching_assignment_arm_scope
BEFORE INSERT OR UPDATE OF branch_id, class_subject_id, class_arm_id ON teaching_assignment
FOR EACH ROW EXECUTE FUNCTION enforce_assignment_class_arm_scope();
CREATE TRIGGER trg_teaching_assignment_request_arm_scope
BEFORE INSERT OR UPDATE OF branch_id, class_subject_id, class_arm_id ON teaching_assignment_request
FOR EACH ROW EXECUTE FUNCTION enforce_assignment_class_arm_scope();

-- 3. A reviewed teacher request must be reviewed by the Class Teacher for that class.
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
CREATE TRIGGER trg_teaching_request_reviewer
BEFORE INSERT OR UPDATE OF reviewed_by_account_id, status ON teaching_assignment_request
FOR EACH ROW EXECUTE FUNCTION enforce_teaching_request_reviewer();

-- 4. Assessment structures must bind a class subject, academic term and grading scale
-- from the same branch and academic session.
CREATE OR REPLACE FUNCTION enforce_assessment_structure_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM class_subject cs
    JOIN academic_term t ON t.id = NEW.academic_term_id AND t.branch_id = NEW.branch_id
    JOIN grading_scale gs ON gs.id = NEW.grading_scale_id AND gs.branch_id = NEW.branch_id
    WHERE cs.id = NEW.class_subject_id
      AND cs.branch_id = NEW.branch_id
      AND cs.academic_session_id = t.academic_session_id
  ) THEN
    RAISE EXCEPTION 'Assessment structure class subject, term and grading scale must share branch/session scope' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_assessment_structure_scope
BEFORE INSERT OR UPDATE OF branch_id, class_subject_id, academic_term_id, grading_scale_id
ON assessment_structure
FOR EACH ROW EXECUTE FUNCTION enforce_assessment_structure_scope();

-- 5. Result sheets must use the matching assessment structure and class/term scope.
CREATE OR REPLACE FUNCTION enforce_result_sheet_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_school_class_id UUID;
BEGIN
  SELECT cs.school_class_id INTO v_school_class_id
  FROM class_subject cs
  JOIN academic_term t ON t.id = NEW.academic_term_id AND t.branch_id = NEW.branch_id
  JOIN assessment_structure ast ON ast.id = NEW.assessment_structure_id
    AND ast.branch_id = NEW.branch_id
    AND ast.class_subject_id = NEW.class_subject_id
    AND ast.academic_term_id = NEW.academic_term_id
  WHERE cs.id = NEW.class_subject_id
    AND cs.branch_id = NEW.branch_id
    AND cs.academic_session_id = t.academic_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Result sheet class subject, assessment structure and term are inconsistent' USING ERRCODE = '23514';
  END IF;
  IF NEW.class_arm_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM class_arm ca
    WHERE ca.id = NEW.class_arm_id
      AND ca.branch_id = NEW.branch_id
      AND ca.school_class_id = v_school_class_id
  ) THEN
    RAISE EXCEPTION 'Result sheet class arm does not belong to its class' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_result_sheet_scope
BEFORE INSERT OR UPDATE OF branch_id, class_subject_id, academic_term_id, class_arm_id, assessment_structure_id
ON result_sheet
FOR EACH ROW EXECUTE FUNCTION enforce_result_sheet_scope();

-- 6. A student's result must reference an enrollment and a class placement valid
-- for the result sheet's class, academic session and term window.
CREATE OR REPLACE FUNCTION enforce_student_subject_result_scope()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM result_sheet rs
    JOIN class_subject cs ON cs.id = rs.class_subject_id AND cs.branch_id = rs.branch_id
    JOIN academic_term t ON t.id = rs.academic_term_id AND t.branch_id = rs.branch_id
    JOIN student_enrollment se ON se.id = NEW.student_enrollment_id AND se.branch_id = NEW.branch_id
    JOIN student_class_placement p ON p.id = NEW.student_class_placement_id
      AND p.branch_id = NEW.branch_id
      AND p.student_enrollment_id = se.id
    WHERE rs.id = NEW.result_sheet_id
      AND rs.branch_id = NEW.branch_id
      AND se.academic_session_id = t.academic_session_id
      AND p.school_class_id = cs.school_class_id
      AND (rs.class_arm_id IS NULL OR p.class_arm_id = rs.class_arm_id)
      AND p.effective_from <= t.end_date
      AND (p.effective_to IS NULL OR p.effective_to >= t.start_date)
  ) THEN
    RAISE EXCEPTION 'Student result enrollment/placement does not match result sheet scope and term dates' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_student_subject_result_scope
BEFORE INSERT OR UPDATE OF branch_id, result_sheet_id, student_enrollment_id, student_class_placement_id
ON student_subject_result
FOR EACH ROW EXECUTE FUNCTION enforce_student_subject_result_scope();

-- 7. Assessment scores must use a component belonging to the result sheet's
-- assessment structure and cannot exceed that component's maximum score.
CREATE OR REPLACE FUNCTION enforce_assessment_score_component()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_structure_id UUID;
  v_component_structure_id UUID;
  v_max_score NUMERIC(7,2);
BEGIN
  SELECT rs.assessment_structure_id INTO v_structure_id
  FROM student_subject_result ssr
  JOIN result_sheet rs ON rs.id = ssr.result_sheet_id AND rs.branch_id = ssr.branch_id
  WHERE ssr.id = NEW.student_subject_result_id AND ssr.branch_id = NEW.branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Assessment score result does not exist in the same branch' USING ERRCODE = '23514';
  END IF;
  SELECT assessment_structure_id, max_score
    INTO v_component_structure_id, v_max_score
  FROM assessment_component
  WHERE id = NEW.assessment_component_id AND branch_id = NEW.branch_id;
  IF NOT FOUND OR v_component_structure_id IS DISTINCT FROM v_structure_id THEN
    RAISE EXCEPTION 'Assessment component does not belong to the result sheet assessment structure' USING ERRCODE = '23514';
  END IF;
  IF NEW.entry_status = 'SCORED' AND NEW.score > v_max_score THEN
    RAISE EXCEPTION 'Assessment score exceeds the component maximum' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_assessment_score_component
BEFORE INSERT OR UPDATE OF branch_id, student_subject_result_id, assessment_component_id, score, entry_status
ON assessment_score
FOR EACH ROW EXECUTE FUNCTION enforce_assessment_score_component();

-- 8. Submission provenance: only the teacher assignment matching the branch's
-- selected result-entry model may submit a given result sheet.
CREATE OR REPLACE FUNCTION enforce_result_submission_authority()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_mode result_entry_mode;
  v_school_class_id UUID;
  v_session_id UUID;
  v_term_start DATE;
  v_term_end DATE;
  v_class_arm_id UUID;
BEGIN
  SELECT rs.result_entry_mode_snapshot, cs.school_class_id, t.academic_session_id,
         t.start_date, t.end_date, rs.class_arm_id
    INTO v_mode, v_school_class_id, v_session_id, v_term_start, v_term_end, v_class_arm_id
  FROM result_sheet rs
  JOIN class_subject cs ON cs.id = rs.class_subject_id AND cs.branch_id = rs.branch_id
  JOIN academic_term t ON t.id = rs.academic_term_id AND t.branch_id = rs.branch_id
  WHERE rs.id = NEW.result_sheet_id AND rs.branch_id = NEW.branch_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Result sheet submission references an invalid sheet' USING ERRCODE = '23514';
  END IF;

  IF v_mode = 'CLASS_TEACHER' THEN
    IF NEW.class_teacher_assignment_id IS NULL OR NEW.teaching_assignment_id IS NOT NULL THEN
      RAISE EXCEPTION 'Class Teacher result entry requires only a Class Teacher assignment reference' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM class_teacher_assignment cta
      JOIN teacher_profile tp ON tp.id = cta.teacher_profile_id AND tp.branch_id = cta.branch_id
      JOIN user_account ua ON ua.id = tp.account_id AND ua.branch_id = tp.branch_id AND ua.status = 'ACTIVE'
      WHERE cta.id = NEW.class_teacher_assignment_id
        AND cta.branch_id = NEW.branch_id
        AND cta.school_class_id = v_school_class_id
        AND cta.academic_session_id = v_session_id
        AND cta.status = 'ACTIVE'
        AND ua.id = NEW.submitter_account_id
        AND cta.effective_from <= v_term_end
        AND (cta.effective_to IS NULL OR cta.effective_to >= v_term_start)
        AND ((v_class_arm_id IS NULL AND cta.class_arm_id IS NULL)
          OR (v_class_arm_id IS NOT NULL AND (cta.class_arm_id IS NULL OR cta.class_arm_id = v_class_arm_id)))
    ) THEN
      RAISE EXCEPTION 'Submitter is not authorized by the matching Class Teacher assignment' USING ERRCODE = '23514';
    END IF;
  ELSE
    IF NEW.teaching_assignment_id IS NULL OR NEW.class_teacher_assignment_id IS NOT NULL THEN
      RAISE EXCEPTION 'Subject Teacher result entry requires only a Teaching Assignment reference' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (
      SELECT 1
      FROM teaching_assignment ta
      JOIN class_subject cs ON cs.id = ta.class_subject_id AND cs.branch_id = ta.branch_id
      JOIN teacher_profile tp ON tp.id = ta.teacher_profile_id AND tp.branch_id = ta.branch_id
      JOIN user_account ua ON ua.id = tp.account_id AND ua.branch_id = tp.branch_id AND ua.status = 'ACTIVE'
      WHERE ta.id = NEW.teaching_assignment_id
        AND ta.branch_id = NEW.branch_id
        AND ta.class_subject_id = (SELECT class_subject_id FROM result_sheet WHERE id = NEW.result_sheet_id)
        AND ta.status = 'ACTIVE'
        AND ua.id = NEW.submitter_account_id
        AND ta.effective_from <= v_term_end
        AND (ta.effective_to IS NULL OR ta.effective_to >= v_term_start)
        AND ((v_class_arm_id IS NULL AND ta.class_arm_id IS NULL)
          OR (v_class_arm_id IS NOT NULL AND (ta.class_arm_id IS NULL OR ta.class_arm_id = v_class_arm_id)))
    ) THEN
      RAISE EXCEPTION 'Submitter is not authorized by the matching Teaching Assignment' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_result_submission_authority
BEFORE INSERT OR UPDATE OF branch_id, result_sheet_id, submitter_account_id,
  class_teacher_assignment_id, teaching_assignment_id
ON result_sheet_submission
FOR EACH ROW EXECUTE FUNCTION enforce_result_submission_authority();

-- 9. Class Teacher review must be performed by the assigned Class Teacher;
-- no reviewer may review their own submission. BRANCH_APPROVAL requires the
-- explicit results.approve permission in the same branch/organization scope.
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
    IF v_approval_mode IS DISTINCT FROM 'REQUIRES_APPROVAL' THEN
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
CREATE TRIGGER trg_result_review_authority
BEFORE INSERT OR UPDATE OF branch_id, result_sheet_id, submission_id, review_stage, reviewed_by_account_id
ON result_review
FOR EACH ROW EXECUTE FUNCTION enforce_result_review_authority();

-- 10. Promotion is a manual Class Teacher action during a configured promotion
-- term. The database verifies provenance and session relationship; it does not
-- calculate pass/fail or choose a student's destination class.
CREATE OR REPLACE FUNCTION enforce_student_promotion_provenance()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_term_session_id UUID;
  v_source_session_id UUID;
  v_target_session_id UUID;
  v_source_class_id UUID;
  v_source_arm_id UUID;
  v_term_is_promotion BOOLEAN;
BEGIN
  SELECT academic_session_id, is_promotion_term
    INTO v_term_session_id, v_term_is_promotion
  FROM academic_term
  WHERE id = NEW.promotion_term_id AND branch_id = NEW.branch_id;
  IF NOT FOUND OR v_term_is_promotion IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Student promotion must reference a configured Promotion Term in the same branch' USING ERRCODE = '23514';
  END IF;

  SELECT se.academic_session_id, p.school_class_id, p.class_arm_id
    INTO v_source_session_id, v_source_class_id, v_source_arm_id
  FROM student_enrollment se
  JOIN student_class_placement p ON p.id = NEW.source_placement_id
    AND p.branch_id = se.branch_id
    AND p.student_enrollment_id = se.id
  WHERE se.id = NEW.source_enrollment_id
    AND se.branch_id = NEW.branch_id
    AND se.student_id = NEW.student_id;
  IF NOT FOUND OR v_source_session_id IS DISTINCT FROM v_term_session_id THEN
    RAISE EXCEPTION 'Promotion source enrollment must belong to the Promotion Term session' USING ERRCODE = '23514';
  END IF;

  SELECT academic_session_id INTO v_target_session_id
  FROM student_enrollment
  WHERE id = NEW.target_enrollment_id
    AND branch_id = NEW.branch_id
    AND student_id = NEW.student_id;
  IF NOT FOUND OR v_target_session_id IS NOT DISTINCT FROM v_source_session_id THEN
    RAISE EXCEPTION 'Promotion target must be a different academic session for the same student' USING ERRCODE = '23514';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM class_teacher_assignment cta
    JOIN teacher_profile tp ON tp.id = cta.teacher_profile_id AND tp.branch_id = cta.branch_id
    JOIN user_account ua ON ua.id = tp.account_id AND ua.branch_id = tp.branch_id AND ua.status = 'ACTIVE'
    WHERE cta.branch_id = NEW.branch_id
      AND cta.academic_session_id = v_source_session_id
      AND cta.school_class_id = v_source_class_id
      AND cta.status = 'ACTIVE'
      AND ua.id = NEW.performed_by_account_id
      AND cta.effective_from <= (SELECT end_date FROM academic_term WHERE id = NEW.promotion_term_id)
      AND (cta.effective_to IS NULL OR cta.effective_to >= (SELECT start_date FROM academic_term WHERE id = NEW.promotion_term_id))
      AND ((v_source_arm_id IS NULL AND cta.class_arm_id IS NULL)
        OR (v_source_arm_id IS NOT NULL AND (cta.class_arm_id IS NULL OR cta.class_arm_id = v_source_arm_id)))
  ) THEN
    RAISE EXCEPTION 'Promotion must be performed by the assigned Class Teacher for the source class' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_student_promotion_provenance
BEFORE INSERT OR UPDATE OF branch_id, student_id, promotion_term_id, source_enrollment_id,
  source_placement_id, target_enrollment_id, performed_by_account_id
ON student_promotion_record
FOR EACH ROW EXECUTE FUNCTION enforce_student_promotion_provenance();

-- 11. Published result snapshots and audit logs are append-only. Corrected
-- publications create a new version; historical audit records are never edited.
CREATE OR REPLACE FUNCTION reject_immutable_row_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable; append a new record instead', TG_TABLE_NAME
    USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER trg_result_sheet_version_immutable
BEFORE UPDATE OR DELETE ON result_sheet_version
FOR EACH ROW EXECUTE FUNCTION reject_immutable_row_mutation();
CREATE TRIGGER trg_result_audit_log_immutable
BEFORE UPDATE OR DELETE ON result_audit_log
FOR EACH ROW EXECUTE FUNCTION reject_immutable_row_mutation();

-- Notes:
-- * Application services must still check authenticated permissions for each operation.
-- * A submission, review, result calculation and publication must use explicit transactions.
-- * Promotion target class/arm is the Class Teacher's selected destination; no progression
--   engine or pass/fail calculation is implemented by this migration.
-- * Database service roles must not be granted TRUNCATE on the immutable audit/version tables.
