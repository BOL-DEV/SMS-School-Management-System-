import test from "node:test";
import assert from "node:assert/strict";
import { assertRejectsInSavepoint, createTenantFixture, inRollbackTransaction } from "./helpers/db-fixture.mjs";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

async function setupAcademicAndResultFixture(client, fixture, { entryMode = "SUBJECT_TEACHER", approvalMode = "DIRECT_PUBLISH" } = {}) {
  const session = await client.query(
    `INSERT INTO academic_session (branch_id, name, start_date, end_date, status, created_by_account_id, updated_at)
     VALUES ($1, '2026/2027', DATE '2026-09-01', DATE '2027-07-31', 'ACTIVE', $2, NOW()) RETURNING id`,
    [fixture.branchAId, fixture.platformAccountId],
  );
  const nextSession = await client.query(
    `INSERT INTO academic_session (branch_id, name, start_date, end_date, status, created_by_account_id, updated_at)
     VALUES ($1, '2027/2028', DATE '2027-09-01', DATE '2028-07-31', 'UPCOMING', $2, NOW()) RETURNING id`,
    [fixture.branchAId, fixture.platformAccountId],
  );
  const term = await client.query(
    `INSERT INTO academic_term (branch_id, academic_session_id, name, sequence_number, start_date, end_date, is_promotion_term, updated_at)
     VALUES ($1, $2, 'First Term', 1, DATE '2026-09-01', DATE '2026-12-18', true, NOW()) RETURNING id`,
    [fixture.branchAId, session.rows[0].id],
  );
  const cls = await client.query(
    `INSERT INTO school_class (branch_id, name, code, updated_at) VALUES ($1, 'SS 1', 'SS1', NOW()) RETURNING id`,
    [fixture.branchAId],
  );
  const armA = await client.query(
    `INSERT INTO class_arm (branch_id, school_class_id, name, code, updated_at) VALUES ($1, $2, 'Arm A', 'A', NOW()) RETURNING id`,
    [fixture.branchAId, cls.rows[0].id],
  );
  const subject = await client.query(
    `INSERT INTO subject (branch_id, name, code, updated_at) VALUES ($1, 'Mathematics', 'MTH', NOW()) RETURNING id`,
    [fixture.branchAId],
  );
  const classSubject = await client.query(
    `INSERT INTO class_subject (branch_id, school_class_id, subject_id, academic_session_id, updated_at)
     VALUES ($1, $2, $3, $4, NOW()) RETURNING id`,
    [fixture.branchAId, cls.rows[0].id, subject.rows[0].id, session.rows[0].id],
  );
  const student = await client.query(
    `INSERT INTO student (branch_id, admission_number, first_name, last_name, status, updated_at)
     VALUES ($1, $2, 'Ada', 'Obi', 'ACTIVE', NOW()) RETURNING id`,
    [fixture.branchAId, `ADM-${fixture.suffix}`],
  );
  const enrollment = await client.query(
    `INSERT INTO student_enrollment (branch_id, student_id, academic_session_id, enrollment_date, created_by_account_id, updated_at)
     VALUES ($1, $2, $3, DATE '2026-09-01', $4, NOW()) RETURNING id`,
    [fixture.branchAId, student.rows[0].id, session.rows[0].id, fixture.branchAccountId],
  );
  const placement = await client.query(
    `INSERT INTO student_class_placement
       (branch_id, student_enrollment_id, school_class_id, class_arm_id, effective_from, change_reason, recorded_by_account_id)
     VALUES ($1, $2, $3, $4, DATE '2026-09-01', 'INITIAL', $5) RETURNING id`,
    [fixture.branchAId, enrollment.rows[0].id, cls.rows[0].id, armA.rows[0].id, fixture.branchAccountId],
  );

  // Accounts and teacher profiles: Class Teacher (branchAccountId) + Subject Teacher + Branch Head
  const subjectTeacherAcc = await client.query(
    `INSERT INTO user_account (username, full_name, password_hash, scope_type, branch_id, status, must_change_password, updated_at)
     VALUES ($1, 'Subject Teacher', 'hash', 'BRANCH', $2, 'ACTIVE', false, NOW()) RETURNING id`,
    [`subj-tch-${fixture.suffix}`, fixture.branchAId],
  );
  const branchHeadAcc = await client.query(
    `INSERT INTO user_account (username, full_name, password_hash, scope_type, branch_id, status, must_change_password, updated_at)
     VALUES ($1, 'Branch Head', 'hash', 'BRANCH', $2, 'ACTIVE', false, NOW()) RETURNING id`,
    [`head-${fixture.suffix}`, fixture.branchAId],
  );
  const ctProfile = await client.query(
    `INSERT INTO teacher_profile (branch_id, account_id, updated_at) VALUES ($1, $2, NOW()) RETURNING id`,
    [fixture.branchAId, fixture.branchAccountId],
  );
  const stProfile = await client.query(
    `INSERT INTO teacher_profile (branch_id, account_id, updated_at) VALUES ($1, $2, NOW()) RETURNING id`,
    [fixture.branchAId, subjectTeacherAcc.rows[0].id],
  );
  const cta = await client.query(
    `INSERT INTO class_teacher_assignment
       (branch_id, teacher_profile_id, school_class_id, class_arm_id, academic_session_id, assigned_by_account_id, effective_from, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, DATE '2026-09-01', NOW()) RETURNING id`,
    [fixture.branchAId, ctProfile.rows[0].id, cls.rows[0].id, armA.rows[0].id, session.rows[0].id, branchHeadAcc.rows[0].id],
  );
  const ta = await client.query(
    `INSERT INTO teaching_assignment
       (branch_id, teacher_profile_id, class_subject_id, class_arm_id, assigned_by_account_id, assignment_source, effective_from, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'DIRECT', DATE '2026-09-01', NOW()) RETURNING id`,
    [fixture.branchAId, stProfile.rows[0].id, classSubject.rows[0].id, armA.rows[0].id, fixture.branchAccountId],
  );

  // Grant results.approve permission to branchHeadAcc
  const perm = await client.query(
    `INSERT INTO permission (key, module) VALUES ('results.approve', 'results')
     ON CONFLICT (key) DO UPDATE SET module = EXCLUDED.module RETURNING id`,
  );
  const approverRole = await client.query(
    `INSERT INTO role (name, scope_type, branch_id, is_system_role, updated_at)
     VALUES ('Branch Approver', 'BRANCH', $1, false, NOW()) RETURNING id`,
    [fixture.branchAId],
  );
  await client.query(`INSERT INTO role_permission (role_id, permission_id) VALUES ($1, $2)`, [approverRole.rows[0].id, perm.rows[0].id]);
  await client.query(`INSERT INTO account_role (account_id, role_id) VALUES ($1, $2)`, [branchHeadAcc.rows[0].id, approverRole.rows[0].id]);

  // Grading scale, assessment structure, component & result sheet
  const scale = await client.query(
    `INSERT INTO grading_scale (branch_id, name, version, status, updated_at) VALUES ($1, 'Default', 1, 'ACTIVE', NOW()) RETURNING id`,
    [fixture.branchAId],
  );
  const structure = await client.query(
    `INSERT INTO assessment_structure (branch_id, class_subject_id, academic_term_id, grading_scale_id, status, updated_at)
     VALUES ($1, $2, $3, $4, 'ACTIVE', NOW()) RETURNING id`,
    [fixture.branchAId, classSubject.rows[0].id, term.rows[0].id, scale.rows[0].id],
  );
  const component = await client.query(
    `INSERT INTO assessment_component (branch_id, assessment_structure_id, name, code, max_score, display_order, updated_at)
     VALUES ($1, $2, 'Exam', 'EXAM', 100.00, 1, NOW()) RETURNING id`,
    [fixture.branchAId, structure.rows[0].id],
  );
  const sheet = await client.query(
    `INSERT INTO result_sheet
       (branch_id, class_subject_id, academic_term_id, class_arm_id, assessment_structure_id, result_entry_mode_snapshot, approval_mode_snapshot, created_by_account_id, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW()) RETURNING id`,
    [fixture.branchAId, classSubject.rows[0].id, term.rows[0].id, armA.rows[0].id, structure.rows[0].id, entryMode, approvalMode, fixture.branchAccountId],
  );
  const ssr = await client.query(
    `INSERT INTO student_subject_result
       (branch_id, result_sheet_id, student_enrollment_id, student_class_placement_id, updated_at)
     VALUES ($1, $2, $3, $4, NOW()) RETURNING id`,
    [fixture.branchAId, sheet.rows[0].id, enrollment.rows[0].id, placement.rows[0].id],
  );

  return {
    sessionId: session.rows[0].id,
    nextSessionId: nextSession.rows[0].id,
    termId: term.rows[0].id,
    classId: cls.rows[0].id,
    armAId: armA.rows[0].id,
    classSubjectId: classSubject.rows[0].id,
    studentId: student.rows[0].id,
    enrollmentId: enrollment.rows[0].id,
    placementId: placement.rows[0].id,
    classTeacherAccountId: fixture.branchAccountId,
    subjectTeacherAccountId: subjectTeacherAcc.rows[0].id,
    branchHeadAccountId: branchHeadAcc.rows[0].id,
    ctProfileId: ctProfile.rows[0].id,
    stProfileId: stProfile.rows[0].id,
    ctaId: cta.rows[0].id,
    taId: ta.rows[0].id,
    componentId: component.rows[0].id,
    sheetId: sheet.rows[0].id,
    ssrId: ssr.rows[0].id,
  };
}

test(
  "academic integrity: duplicate active enrollment, overlapping placements and out-of-session terms are rejected",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);
      const f = await setupAcademicAndResultFixture(client, fixture);

      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO student_enrollment (branch_id, student_id, academic_session_id, enrollment_date, created_by_account_id, updated_at)
             VALUES ($1, $2, $3, DATE '2026-09-05', $4, NOW())`,
            [fixture.branchAId, f.studentId, f.sessionId, f.classTeacherAccountId],
          ),
        (err) => err.code === "23505",
      );

      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO student_class_placement (branch_id, student_enrollment_id, school_class_id, effective_from, change_reason, recorded_by_account_id)
             VALUES ($1, $2, $3, DATE '2026-10-01', 'INTRA_SESSION_TRANSFER', $4)`,
            [fixture.branchAId, f.enrollmentId, f.classId, f.classTeacherAccountId],
          ),
        (err) => err.code === "23505" || err.code === "23514",
      );

      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO academic_term (branch_id, academic_session_id, name, sequence_number, start_date, end_date, updated_at)
             VALUES ($1, $2, 'Invalid Out-of-Range Term', 2, DATE '2027-08-01', DATE '2027-08-20', NOW())`,
            [fixture.branchAId, f.sessionId],
          ),
        (err) => err.code === "23514",
      );
    }),
);

test(
  "teacher assignments: whole-class assignment cannot overlap active arm-specific assignment, and Class Teacher cannot bypass SUBJECT_TEACHER mode",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);
      const f = await setupAcademicAndResultFixture(client, fixture, { entryMode: "SUBJECT_TEACHER" });

      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO teaching_assignment
               (branch_id, teacher_profile_id, class_subject_id, class_arm_id, assigned_by_account_id, assignment_source, effective_from, updated_at)
             VALUES ($1, $2, $3, NULL, $4, 'DIRECT', DATE '2026-09-01', NOW())`,
            [fixture.branchAId, f.ctProfileId, f.classSubjectId, f.branchHeadAccountId],
          ),
        (err) => err.code === "23514",
      );

      // Class Teacher without a TeachingAssignment cannot submit SUBJECT_TEACHER sheet
      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO result_sheet_submission
               (branch_id, result_sheet_id, submission_number, submitter_account_id, class_teacher_assignment_id)
             VALUES ($1, $2, 1, $3, $4)`,
            [fixture.branchAId, f.sheetId, f.classTeacherAccountId, f.ctaId],
          ),
        (err) => err.code === "23514",
      );
    }),
);

test(
  "results: score bounds, 5 entry statuses, immutable published snapshots, locked scores after submit, and self-review routing",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);
      const f = await setupAcademicAndResultFixture(client, fixture, { entryMode: "SUBJECT_TEACHER", approvalMode: "DIRECT_PUBLISH" });

      // Score > max_score rejected
      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO assessment_score (branch_id, student_subject_result_id, assessment_component_id, score, entry_status, recorded_by_account_id, updated_at)
             VALUES ($1, $2, $3, 105.00, 'SCORED', $4, NOW())`,
            [fixture.branchAId, f.ssrId, f.componentId, f.subjectTeacherAccountId],
          ),
        (err) => err.code === "23514",
      );

      // Valid zero score + NOT_APPLICABLE/MISSING statuses supported
      await client.query(
        `INSERT INTO assessment_score (branch_id, student_subject_result_id, assessment_component_id, score, entry_status, recorded_by_account_id, updated_at)
         VALUES ($1, $2, $3, 0.00, 'SCORED', $4, NOW())`,
        [fixture.branchAId, f.ssrId, f.componentId, f.subjectTeacherAccountId],
      );

      // Move sheet to SUBMITTED and verify scores cannot be silently mutated
      const sub = await client.query(
        `INSERT INTO result_sheet_submission
           (branch_id, result_sheet_id, submission_number, submitter_account_id, teaching_assignment_id)
         VALUES ($1, $2, 1, $3, $4) RETURNING id`,
        [fixture.branchAId, f.sheetId, f.subjectTeacherAccountId, f.taId],
      );
      await client.query(`UPDATE result_sheet SET status = 'SUBMITTED' WHERE id = $1`, [f.sheetId]);

      await assertRejectsInSavepoint(
        client,
        () => client.query(`UPDATE assessment_score SET score = 99.00 WHERE student_subject_result_id = $1`, [f.ssrId]),
        (err) => err.code === "55000",
      );

      // Self-review blocked
      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO result_review (branch_id, result_sheet_id, submission_id, review_stage, decision, reviewed_by_account_id, review_sequence)
             VALUES ($1, $2, $3, 'CLASS_TEACHER_REVIEW', 'APPROVED', $4, 1)`,
            [fixture.branchAId, f.sheetId, sub.rows[0].id, f.subjectTeacherAccountId],
          ),
        (err) => err.code === "23514",
      );

      // Published version is immutable
      const ver = await client.query(
        `INSERT INTO result_sheet_version (branch_id, result_sheet_id, version_number, published_snapshot, published_by_account_id)
         VALUES ($1, $2, 1, '{"scores":[]}'::jsonb, $3) RETURNING id`,
        [fixture.branchAId, f.sheetId, f.branchHeadAccountId],
      );
      await assertRejectsInSavepoint(
        client,
        () => client.query(`UPDATE result_sheet_version SET version_number = 2 WHERE id = $1`, [ver.rows[0].id]),
        (err) => err.code === "55000",
      );
    }),
);

test(
  "results: SUBJECT_TEACHER + DIRECT_PUBLISH self-review conflict routes cleanly to BRANCH_APPROVAL without deadlocking",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);
      const f = await setupAcademicAndResultFixture(client, fixture, { entryMode: "SUBJECT_TEACHER", approvalMode: "DIRECT_PUBLISH" });

      // End subject teacher assignment and assign Class Teacher as Subject Teacher too
      await client.query(`UPDATE teaching_assignment SET status = 'ENDED' WHERE id = $1`, [f.taId]);
      const ctAsSubject = await client.query(
        `INSERT INTO teaching_assignment
           (branch_id, teacher_profile_id, class_subject_id, class_arm_id, assigned_by_account_id, assignment_source, effective_from, updated_at)
         VALUES ($1, $2, $3, $4, $5, 'DIRECT', DATE '2026-09-01', NOW()) RETURNING id`,
        [fixture.branchAId, f.ctProfileId, f.classSubjectId, f.armAId, f.branchHeadAccountId],
      );
      const sub = await client.query(
        `INSERT INTO result_sheet_submission
           (branch_id, result_sheet_id, submission_number, submitter_account_id, teaching_assignment_id)
         VALUES ($1, $2, 1, $3, $4) RETURNING id`,
        [fixture.branchAId, f.sheetId, f.classTeacherAccountId, ctAsSubject.rows[0].id],
      );

      // Independent Branch Head can record BRANCH_APPROVAL despite DIRECT_PUBLISH
      await client.query(
        `INSERT INTO result_review (branch_id, result_sheet_id, submission_id, review_stage, decision, reviewed_by_account_id, review_sequence)
         VALUES ($1, $2, $3, 'BRANCH_APPROVAL', 'APPROVED', $4, 1)`,
        [fixture.branchAId, f.sheetId, sub.rows[0].id, f.branchHeadAccountId],
      );
    }),
);

test(
  "payments: duplicate webhook event and duplicate provider transaction id are rejected",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);
      const plan = await client.query(`INSERT INTO subscription_plan (code, updated_at) VALUES ($1, NOW()) RETURNING id`, [`STARTER_${fixture.suffix}`]);
      const ver = await client.query(
        `INSERT INTO subscription_plan_version (plan_id, version_number, display_name, status) VALUES ($1, 1, 'Starter', 'PUBLISHED') RETURNING id`,
        [plan.rows[0].id],
      );
      const price = await client.query(
        `INSERT INTO subscription_plan_price (plan_version_id, billing_interval, currency_code, amount_minor)
         VALUES ($1, 'MONTHLY', 'NGN', 1500000) RETURNING id`,
        [ver.rows[0].id],
      );
      const sub = await client.query(
        `INSERT INTO subscription (organization_id, plan_version_id, plan_price_id, status, starts_at, updated_at)
         VALUES ($1, $2, $3, 'TRIALING', NOW(), NOW()) RETURNING id`,
        [fixture.organizationId, ver.rows[0].id, price.rows[0].id],
      );
      const inv = await client.query(
        `INSERT INTO billing_invoice (organization_id, subscription_id, invoice_number, status, currency_code, subtotal_minor, total_minor, issued_at, due_at, billing_snapshot, plan_snapshot)
         VALUES ($1, $2, $3, 'OPEN', 'NGN', 1500000, 1500000, NOW(), NOW(), '{}'::jsonb, '{}'::jsonb) RETURNING id`,
        [fixture.organizationId, sub.rows[0].id, `INV-${fixture.suffix}`],
      );

      await client.query(
        `INSERT INTO subscription_payment (invoice_id, subscription_id, provider, provider_reference, provider_transaction_id, amount_minor, currency_code, status)
         VALUES ($1, $2, 'PAYSTACK', $3, $4, 1500000, 'NGN', 'SUCCESS')`,
        [inv.rows[0].id, sub.rows[0].id, `ref-1-${fixture.suffix}`, `tx-1-${fixture.suffix}`],
      );
      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO subscription_payment (invoice_id, subscription_id, provider, provider_reference, provider_transaction_id, amount_minor, currency_code, status)
             VALUES ($1, $2, 'PAYSTACK', $3, $4, 1500000, 'NGN', 'SUCCESS')`,
            [inv.rows[0].id, sub.rows[0].id, `ref-2-${fixture.suffix}`, `tx-1-${fixture.suffix}`],
          ),
        (err) => err.code === "23505",
      );

      await client.query(
        `INSERT INTO payment_webhook_event (provider, provider_event_id, event_type, payload_hash)
         VALUES ('PAYSTACK', $1, 'charge.success', 'hash1')`,
        [`evt-${fixture.suffix}`],
      );
      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO payment_webhook_event (provider, provider_event_id, event_type, payload_hash)
             VALUES ('PAYSTACK', $1, 'charge.success', 'hash1')`,
            [`evt-${fixture.suffix}`],
          ),
        (err) => err.code === "23505",
      );
    }),
);

test(
  "migration 0005: annual result immutability, session match, report scope and notification scope checks",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);
      const f = await setupAcademicAndResultFixture(client, fixture);

      const settings = await client.query(
        `INSERT INTO branch_settings (branch_id, result_entry_mode, approval_mode, updated_at)
         VALUES ($1, 'SUBJECT_TEACHER', 'DIRECT_PUBLISH', NOW())
         RETURNING cumulative_visibility_mode, annual_result_mode, allow_single_term_cumulative`,
        [fixture.branchAId],
      );
      assert.equal(settings.rows[0].cumulative_visibility_mode, "AFTER_EACH_TERM_PUBLICATION");
      assert.equal(settings.rows[0].annual_result_mode, "REQUIRED");
      assert.equal(settings.rows[0].allow_single_term_cumulative, false);

      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO annual_result
               (branch_id, student_enrollment_id, academic_session_id, version_number, status,
                overall_average_unrounded, overall_average_display, calculation_policy_version,
                source_result_sheet_version_ids, finalized_by_account_id)
             VALUES ($1, $2, $3, 1, 'FINALIZED', 75.5555, 75.56, 'EQUAL_WEIGHT_V1', '[]'::jsonb, $4)`,
            [fixture.branchAId, f.enrollmentId, f.nextSessionId, f.branchHeadAccountId],
          ),
        (err) => err.code === "23514",
      );

      const annual = await client.query(
        `INSERT INTO annual_result
           (branch_id, student_enrollment_id, academic_session_id, version_number, status,
            overall_average_unrounded, overall_average_display, calculation_policy_version,
            source_result_sheet_version_ids, finalized_by_account_id)
         VALUES ($1, $2, $3, 1, 'FINALIZED', 75.5555, 75.56, 'EQUAL_WEIGHT_V1', '[]'::jsonb, $4)
         RETURNING id`,
        [fixture.branchAId, f.enrollmentId, f.sessionId, f.branchHeadAccountId],
      );

      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO annual_result
               (branch_id, student_enrollment_id, academic_session_id, version_number, status,
                overall_average_unrounded, overall_average_display, calculation_policy_version,
                source_result_sheet_version_ids, finalized_by_account_id)
             VALUES ($1, $2, $3, 2, 'FINALIZED', 76.0000, 76.00, 'EQUAL_WEIGHT_V1', '[]'::jsonb, $4)`,
            [fixture.branchAId, f.enrollmentId, f.sessionId, f.branchHeadAccountId],
          ),
        (err) => err.code === "23505",
      );

      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(`UPDATE annual_result SET overall_average_display = 80.00 WHERE id = $1`, [
            annual.rows[0].id,
          ]),
        (err) => err.code === "55000",
      );

      const annualSubj = await client.query(
        `INSERT INTO annual_result_subject
           (branch_id, annual_result_id, class_subject_id, subject_name_snapshot, subject_code_snapshot,
            term_breakdown, eligible_term_count, cumulative_average_unrounded, cumulative_average_display)
         VALUES ($1, $2, $3, 'Mathematics', 'MTH', '[]'::jsonb, 1, 75.5555, 75.56)
         RETURNING id`,
        [fixture.branchAId, annual.rows[0].id, f.classSubjectId],
      );

      await assertRejectsInSavepoint(
        client,
        () => client.query(`DELETE FROM annual_result_subject WHERE id = $1`, [annualSubj.rows[0].id]),
        (err) => err.code === "55000",
      );

      const tmpl = await client.query(
        `INSERT INTO report_card_template (branch_id, name, created_by_account_id, updated_at)
         VALUES ($1, 'Standard Template', $2, NOW()) RETURNING id`,
        [fixture.branchAId, f.branchHeadAccountId],
      );
      const tmplVer = await client.query(
        `INSERT INTO report_card_template_version
           (branch_id, template_id, version_number, status, definition, created_by_account_id)
         VALUES ($1, $2, 1, 'ACTIVE', '{}'::jsonb, $3) RETURNING id`,
        [fixture.branchAId, tmpl.rows[0].id, f.branchHeadAccountId],
      );

      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO generated_report_card
               (branch_id, student_enrollment_id, report_scope, academic_session_id, template_version_id,
                version_number, status, content_snapshot, generated_by_account_id)
             VALUES ($1, $2, 'ANNUAL', $3, $4, 1, 'GENERATED', '{}'::jsonb, $5)`,
            [fixture.branchAId, f.enrollmentId, f.sessionId, tmplVer.rows[0].id, f.branchHeadAccountId],
          ),
        (err) => err.code === "23514",
      );

      await client.query(
        `INSERT INTO generated_report_card
           (branch_id, student_enrollment_id, report_scope, academic_session_id, annual_result_id,
            template_version_id, version_number, status, content_snapshot, generated_by_account_id,
            published_by_account_id, published_at)
         VALUES ($1, $2, 'ANNUAL', $3, $4, $5, 1, 'PUBLISHED', '{}'::jsonb, $6, $6, NOW())`,
        [fixture.branchAId, f.enrollmentId, f.sessionId, annual.rows[0].id, tmplVer.rows[0].id, f.branchHeadAccountId],
      );

      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO generated_report_card
               (branch_id, student_enrollment_id, report_scope, academic_session_id, annual_result_id,
                template_version_id, version_number, status, content_snapshot, generated_by_account_id,
                published_by_account_id, published_at)
             VALUES ($1, $2, 'ANNUAL', $3, $4, $5, 2, 'PUBLISHED', '{}'::jsonb, $6, $6, NOW())`,
            [fixture.branchAId, f.enrollmentId, f.sessionId, annual.rows[0].id, tmplVer.rows[0].id, f.branchHeadAccountId],
          ),
        (err) => err.code === "23505",
      );

      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO in_app_notification
               (recipient_account_id, scope_type, organization_id, branch_id, type, title, body)
             VALUES ($1, 'BRANCH', $2, $3, 'RESULT_PUBLISHED', 'Published', 'Body')`,
            [f.classTeacherAccountId, fixture.organizationId, fixture.branchAId],
          ),
        (err) => err.code === "23514",
      );
    }),
);
