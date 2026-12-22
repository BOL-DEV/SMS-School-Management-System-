CREATE OR REPLACE FUNCTION public.enforce_report_session_match()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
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

  IF TG_TABLE_NAME = 'generated_report_card' THEN
    IF NEW.report_scope = 'ANNUAL' THEN
      IF NEW.academic_session_id IS DISTINCT FROM v_enroll_session THEN
        RAISE EXCEPTION 'Annual report academic_session_id must match student_enrollment session'
          USING ERRCODE = '23514';
      END IF;
      RETURN NEW;
    END IF;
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
$function$;
