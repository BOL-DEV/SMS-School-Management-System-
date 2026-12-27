-- Allow authorized branch/organization/platform administrators to perform
-- carry-over catch-up promotions for students left unpromoted inside COMPLETED sessions,
-- while preserving strict Class Teacher provenance for active-session promotions.

CREATE OR REPLACE FUNCTION public.enforce_student_promotion_provenance()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  v_term_session_id UUID;
  v_source_session_id UUID;
  v_source_session_status TEXT;
  v_target_session_id UUID;
  v_source_class_id UUID;
  v_source_arm_id UUID;
  v_branch_org_id UUID;
  v_term_is_promotion BOOLEAN;
BEGIN
  SELECT academic_session_id, is_promotion_term
    INTO v_term_session_id, v_term_is_promotion
  FROM academic_term
  WHERE id = NEW.promotion_term_id AND branch_id = NEW.branch_id;
  IF NOT FOUND OR v_term_is_promotion IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'Student promotion must reference a configured Promotion Term in the same branch' USING ERRCODE = '23514';
  END IF;

  SELECT se.academic_session_id, s.status::text, p.school_class_id, p.class_arm_id
    INTO v_source_session_id, v_source_session_status, v_source_class_id, v_source_arm_id
  FROM student_enrollment se
  JOIN academic_session s ON s.id = se.academic_session_id AND s.branch_id = se.branch_id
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

  SELECT organization_id INTO v_branch_org_id
  FROM branch
  WHERE id = NEW.branch_id;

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
  ) AND NOT (
    v_source_session_status = 'COMPLETED'
    AND EXISTS (
      SELECT 1
      FROM user_account ua
      JOIN account_role ar ON ar.account_id = ua.id
      JOIN role_permission rp ON rp.role_id = ar.role_id
      JOIN permission perm ON perm.id = rp.permission_id
      WHERE ua.id = NEW.performed_by_account_id
        AND ua.status = 'ACTIVE'
        AND perm.key IN ('students.promote', 'students.enroll', 'academics.manage', 'platform.organizations.manage')
        AND (
          (ua.scope_type = 'BRANCH'::account_scope AND ua.branch_id = NEW.branch_id)
          OR (ua.scope_type = 'ORGANIZATION'::account_scope AND ua.organization_id = v_branch_org_id)
          OR ua.scope_type = 'PLATFORM'::account_scope
        )
    )
  ) THEN
    RAISE EXCEPTION 'Promotion must be performed by the assigned Class Teacher for the source class (or an authorized administrator for completed sessions)' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

