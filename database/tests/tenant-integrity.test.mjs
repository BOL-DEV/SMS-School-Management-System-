import test from "node:test";
import assert from "node:assert/strict";
import { createTenantFixture, inRollbackTransaction } from "./helpers/db-fixture.mjs";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test(
  "migrations create the expected core tables and workflow triggers",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const tables = await client.query(
        `SELECT COUNT(*)::int AS count
         FROM information_schema.tables
         WHERE table_schema = current_schema()
           AND table_type = 'BASE TABLE'
           AND table_name <> '_prisma_migrations'`,
      );
      assert.equal(tables.rows[0].count, 67);

      const triggers = await client.query(
        `SELECT COUNT(*)::int AS count
         FROM information_schema.triggers
         WHERE trigger_schema = current_schema() AND trigger_name LIKE 'trg_%'`,
      );
      assert.ok(triggers.rows[0].count >= 28);
    }),
);

test(
  "account scope CHECK rejects a platform account linked to a branch",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);
      await assert.rejects(
        client.query(
          `INSERT INTO user_account
             (username, full_name, password_hash, scope_type, branch_id, status, must_change_password, updated_at)
           VALUES ($1, 'Invalid Scope Actor', 'not-a-real-password-hash', 'PLATFORM', $2, 'ACTIVE', false, NOW())`,
          [`invalid-scope-${fixture.suffix}`, fixture.branchAId],
        ),
        (error) => error.code === "23514",
      );
    }),
);

test(
  "role-scope trigger rejects a platform account receiving a branch role",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);
      const role = await client.query(
        `INSERT INTO role (name, scope_type, branch_id, is_system_role, updated_at)
         VALUES ('Branch Principal', 'BRANCH', $1, false, NOW()) RETURNING id`,
        [fixture.branchAId],
      );
      await assert.rejects(
        client.query(
          `INSERT INTO account_role (account_id, role_id) VALUES ($1, $2)`,
          [fixture.platformAccountId, role.rows[0].id],
        ),
        (error) => error.code === "23514",
      );
    }),
);

test(
  "composite tenant FK rejects enrolling a branch-A student in a branch-B session",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);
      const session = await client.query(
        `INSERT INTO academic_session
           (branch_id, name, start_date, end_date, status, created_by_account_id, updated_at)
         VALUES ($1, '2026/2027 Test', DATE '2026-09-01', DATE '2027-07-31', 'DRAFT', $2, NOW())
         RETURNING id`,
        [fixture.branchBId, fixture.platformAccountId],
      );
      const student = await client.query(
        `INSERT INTO student
           (branch_id, admission_number, first_name, last_name, status, updated_at)
         VALUES ($1, $2, 'Test', 'Student', 'ACTIVE', NOW()) RETURNING id`,
        [fixture.branchAId, `ADM-${fixture.suffix}`],
      );
      await assert.rejects(
        client.query(
          `INSERT INTO student_enrollment
             (branch_id, student_id, academic_session_id, enrollment_date, created_by_account_id, updated_at)
           VALUES ($1, $2, $3, DATE '2026-09-01', $4, NOW())`,
          [fixture.branchAId, student.rows[0].id, session.rows[0].id, fixture.platformAccountId],
        ),
        (error) => error.code === "23503",
      );
    }),
);

test(
  "partial unique index allows only one ACTIVE academic session per branch",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);
      const insertSession = (name) =>
        client.query(
          `INSERT INTO academic_session
             (branch_id, name, start_date, end_date, status, created_by_account_id, updated_at)
           VALUES ($1, $2, DATE '2026-09-01', DATE '2027-07-31', 'ACTIVE', $3, NOW())`,
          [fixture.branchAId, name, fixture.platformAccountId],
        );
      await insertSession("Active Session One");
      await assert.rejects(insertSession("Active Session Two"), (error) => error.code === "23505");
    }),
);

test(
  "organization-to-branch FK rejects mapping Org A domain to Org B branch",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);
      await assert.rejects(
        client.query(
          `INSERT INTO organization_domain (organization_id, branch_id, hostname, updated_at)
           VALUES ($1, $2, $3, NOW())`,
          [fixture.organizationId, fixture.orgBBranchId, `cross-${fixture.suffix}.example.com`],
        ),
        (error) => error.code === "23503",
      );
    }),
);

test(
  "cross-branch composite FK rejects report card using another branch template version",
  { skip: !testDatabaseUrl },
  async () =>
    inRollbackTransaction(async (client) => {
      const fixture = await createTenantFixture(client);
      const tmplB = await client.query(
        `INSERT INTO report_card_template (branch_id, name, created_by_account_id, updated_at)
         VALUES ($1, 'Template B', $2, NOW()) RETURNING id`,
        [fixture.branchBId, fixture.platformAccountId],
      );
      const tmplVerB = await client.query(
        `INSERT INTO report_card_template_version (branch_id, template_id, version_number, definition, status, created_by_account_id)
         VALUES ($1, $2, 1, '{"sections":[]}'::jsonb, 'ACTIVE', $3) RETURNING id`,
        [fixture.branchBId, tmplB.rows[0].id, fixture.platformAccountId],
      );
      const sessA = await client.query(
        `INSERT INTO academic_session (branch_id, name, start_date, end_date, status, created_by_account_id, updated_at)
         VALUES ($1, '2026/2027', DATE '2026-09-01', DATE '2027-07-31', 'ACTIVE', $2, NOW()) RETURNING id`,
        [fixture.branchAId, fixture.platformAccountId],
      );
      const termA = await client.query(
        `INSERT INTO academic_term (branch_id, academic_session_id, name, sequence_number, start_date, end_date, updated_at)
         VALUES ($1, $2, 'First Term', 1, DATE '2026-09-01', DATE '2026-12-15', NOW()) RETURNING id`,
        [fixture.branchAId, sessA.rows[0].id],
      );
      const clsA = await client.query(
        `INSERT INTO school_class (branch_id, name, code, updated_at)
         VALUES ($1, 'JSS 1', 'JSS1', NOW()) RETURNING id`,
        [fixture.branchAId],
      );
      await assert.rejects(
        client.query(
          `INSERT INTO report_card_generation_batch
             (branch_id, academic_term_id, school_class_id, template_version_id, started_by_account_id)
           VALUES ($1, $2, $3, $4, $5)`,
          [fixture.branchAId, termA.rows[0].id, clsA.rows[0].id, tmplVerB.rows[0].id, fixture.branchAccountId],
        ),
        (error) => error.code === "23503",
      );
    }),
);
