import test from "node:test";
import {
  assertRejectsInSavepoint,
  createTenantFixture,
  inRollbackTransaction,
} from "./helpers/db-fixture.mjs";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test(
  "billing 0006: composite FKs reject cross-organization branch/term/period references on TermEnrollmentCharge",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);

      const sessA = await client.query(
        `INSERT INTO academic_session (branch_id, name, start_date, end_date, status, created_by_account_id, updated_at)
         VALUES ($1, '2026/2027', DATE '2026-09-01', DATE '2027-07-31', 'ACTIVE', $2, NOW()) RETURNING id`,
        [fixture.branchAId, fixture.platformAccountId],
      );
      const termA = await client.query(
        `INSERT INTO academic_term (branch_id, academic_session_id, name, sequence_number, start_date, end_date, status, updated_at)
         VALUES ($1, $2, 'Term 1', 1, DATE '2026-09-01', DATE '2026-12-18', 'ACTIVE', NOW()) RETURNING id`,
        [fixture.branchAId, sessA.rows[0].id],
      );
      const stuA = await client.query(
        `INSERT INTO student (branch_id, admission_number, first_name, last_name, updated_at)
         VALUES ($1, $2, 'Ada', 'Okafor', NOW()) RETURNING id`,
        [fixture.branchAId, `ADM-${fixture.suffix}`],
      );
      const enrA = await client.query(
        `INSERT INTO student_enrollment (branch_id, student_id, academic_session_id, enrollment_date, created_by_account_id, updated_at)
         VALUES ($1, $2, $3, DATE '2026-09-02', $4, NOW()) RETURNING id`,
        [fixture.branchAId, stuA.rows[0].id, sessA.rows[0].id, fixture.branchAccountId],
      );
      const periodOrgB = await client.query(
        `INSERT INTO organization_billing_period (organization_id, period_code, display_name, updated_at)
         VALUES ($1, '2026-T1', 'Term 1', NOW()) RETURNING id`,
        [fixture.organizationBId],
      );

      // Cross-org billing period must be rejected by fk_tec_org_period
      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO term_enrollment_charge
               (organization_id, branch_id, organization_billing_period_id, academic_term_id, student_enrollment_id,
                standard_unit_minor, discount_minor, net_amount_minor, pricing_snapshot_json)
             VALUES ($1, $2, $3, $4, $5, 50000, 0, 50000, '{}'::jsonb)`,
            [
              fixture.organizationId,
              fixture.branchAId,
              periodOrgB.rows[0].id,
              termA.rows[0].id,
              enrA.rows[0].id,
            ],
          ),
        (err) => err.code === "23503",
      );
    }),
);

test(
  "billing 0006: triggers enforce charge immutability, unique idempotent charges, ledger immutability, document immutability, and platform-only credit issuer",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);

      const sessA = await client.query(
        `INSERT INTO academic_session (branch_id, name, start_date, end_date, status, created_by_account_id, updated_at)
         VALUES ($1, '2026/2027', DATE '2026-09-01', DATE '2027-07-31', 'ACTIVE', $2, NOW()) RETURNING id`,
        [fixture.branchAId, fixture.platformAccountId],
      );
      const termA = await client.query(
        `INSERT INTO academic_term (branch_id, academic_session_id, name, sequence_number, start_date, end_date, status, updated_at)
         VALUES ($1, $2, 'Term 1', 1, DATE '2026-09-01', DATE '2026-12-18', 'ACTIVE', NOW()) RETURNING id`,
        [fixture.branchAId, sessA.rows[0].id],
      );
      const stuA = await client.query(
        `INSERT INTO student (branch_id, admission_number, first_name, last_name, updated_at)
         VALUES ($1, $2, 'Chinedu', 'Eze', NOW()) RETURNING id`,
        [fixture.branchAId, `ADM-${fixture.suffix}-1`],
      );
      const enrA = await client.query(
        `INSERT INTO student_enrollment (branch_id, student_id, academic_session_id, enrollment_date, created_by_account_id, updated_at)
         VALUES ($1, $2, $3, DATE '2026-09-02', $4, NOW()) RETURNING id`,
        [fixture.branchAId, stuA.rows[0].id, sessA.rows[0].id, fixture.branchAccountId],
      );
      const periodA = await client.query(
        `INSERT INTO organization_billing_period (organization_id, period_code, display_name, updated_at)
         VALUES ($1, '2026-T1', 'Term 1', NOW()) RETURNING id`,
        [fixture.organizationId],
      );

      const chargeInsert = await client.query(
        `INSERT INTO term_enrollment_charge
           (organization_id, branch_id, organization_billing_period_id, academic_term_id, student_enrollment_id,
            standard_unit_minor, discount_minor, net_amount_minor, pricing_snapshot_json)
         VALUES ($1, $2, $3, $4, $5, 75000, 0, 75000, '{"unit":75000}'::jsonb)
         RETURNING id`,
        [
          fixture.organizationId,
          fixture.branchAId,
          periodA.rows[0].id,
          termA.rows[0].id,
          enrA.rows[0].id,
        ],
      );

      // Duplicate charge for same (student_enrollment_id, academic_term_id) rejected
      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO term_enrollment_charge
               (organization_id, branch_id, organization_billing_period_id, academic_term_id, student_enrollment_id,
                standard_unit_minor, discount_minor, net_amount_minor, pricing_snapshot_json)
             VALUES ($1, $2, $3, $4, $5, 75000, 0, 75000, '{}'::jsonb)`,
            [
              fixture.organizationId,
              fixture.branchAId,
              periodA.rows[0].id,
              termA.rows[0].id,
              enrA.rows[0].id,
            ],
          ),
        (err) => err.code === "23505",
      );

      // Mutating net_amount_minor on TermEnrollmentCharge rejected
      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(`UPDATE term_enrollment_charge SET net_amount_minor = 0 WHERE id = $1`, [
            chargeInsert.rows[0].id,
          ]),
        (err) => err.code === "23514",
      );

      // Deleting TermEnrollmentCharge rejected
      await assertRejectsInSavepoint(client, () =>
        client.query(`DELETE FROM term_enrollment_charge WHERE id = $1`, [
          chargeInsert.rows[0].id,
        ]),
      );

      // Branch/Org account cannot issue a billing_credit at DB trigger level
      await assertRejectsInSavepoint(
        client,
        () =>
          client.query(
            `INSERT INTO billing_credit
               (organization_id, organization_billing_period_id, term_enrollment_charge_id, amount_minor, reason, issued_by_account_id)
             VALUES ($1, $2, $3, 75000, 'Unauthorized credit attempt', $4)`,
            [
              fixture.organizationId,
              periodA.rows[0].id,
              chargeInsert.rows[0].id,
              fixture.branchAccountId,
            ],
          ),
        (err) => err.code === "23514",
      );

      // Platform account credit succeeds, then cannot be updated or deleted
      const credit = await client.query(
        `INSERT INTO billing_credit
           (organization_id, organization_billing_period_id, term_enrollment_charge_id, amount_minor, reason, issued_by_account_id)
         VALUES ($1, $2, $3, 75000, 'Verified early withdrawal', $4)
         RETURNING id`,
        [
          fixture.organizationId,
          periodA.rows[0].id,
          chargeInsert.rows[0].id,
          fixture.platformAccountId,
        ],
      );
      await assertRejectsInSavepoint(client, () =>
        client.query(`UPDATE billing_credit SET amount_minor = 100 WHERE id = $1`, [
          credit.rows[0].id,
        ]),
      );

      // Ledger entry append-only immutability
      const ledger = await client.query(
        `INSERT INTO billing_ledger_entry
           (organization_id, branch_id, organization_billing_period_id, academic_term_id, term_enrollment_charge_id,
            entry_type, amount_minor, description, source_reference, idempotency_key, actor_account_id)
         VALUES ($1, $2, $3, $4, $5, 'ENROLLMENT_CHARGE', 75000, 'Term charge', 'TEST', $6, $7)
         RETURNING id`,
        [
          fixture.organizationId,
          fixture.branchAId,
          periodA.rows[0].id,
          termA.rows[0].id,
          chargeInsert.rows[0].id,
          `idem-${fixture.suffix}`,
          fixture.platformAccountId,
        ],
      );
      await assertRejectsInSavepoint(client, () =>
        client.query(`DELETE FROM billing_ledger_entry WHERE id = $1`, [ledger.rows[0].id]),
      );

      // Issued invoice document immutability
      const doc = await client.query(
        `INSERT INTO term_billing_document
           (organization_id, organization_billing_period_id, document_type, document_number, student_count_snapshot,
            charges_total_minor, credits_total_minor, payments_total_minor, balance_due_minor, snapshot_json)
         VALUES ($1, $2, 'INVOICE', $3, 1, 75000, 0, 0, 75000, '{}'::jsonb)
         RETURNING id`,
        [fixture.organizationId, periodA.rows[0].id, `INV-${fixture.suffix}`],
      );
      await assertRejectsInSavepoint(client, () =>
        client.query(`UPDATE term_billing_document SET charges_total_minor = 0 WHERE id = $1`, [
          doc.rows[0].id,
        ]),
      );
    }),
);
