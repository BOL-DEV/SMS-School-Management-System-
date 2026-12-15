import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { assertRejectsInSavepoint, inRollbackTransaction } from "./helpers/db-fixture.mjs";

const EXPECTED_SCALE_INDEXES = [
  "ix_auth_session_active_lookup",
  "ix_student_class_placement_active_roster",
  "ix_student_subject_result_sheet_status",
  "ix_result_sheet_published_term_subject",
  "ix_cum_snap_enroll_latest",
  "ix_annual_res_branch_enroll_status",
  "ix_gen_report_card_portal_published",
  "ix_term_enrollment_charge_org_period_status",
];

test("Slice 9: Migration 0007 scale covering and partial indexes exist in PostgreSQL catalog", async () => {
  await inRollbackTransaction(async (client) => {
    const res = await client.query(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname = ANY($1::text[])`,
      [EXPECTED_SCALE_INDEXES],
    );
    const found = new Set(res.rows.map((r) => r.indexname));
    for (const idx of EXPECTED_SCALE_INDEXES) {
      assert.ok(found.has(idx), `Missing scale index ${idx} in public schema`);
    }
  });
});

test("Slice 9: EXPLAIN query plans execute cleanly across high-volume academic and billing queries", async () => {
  await inRollbackTransaction(async (client) => {
    const queries = [
      `SELECT id, account_id FROM auth_session WHERE refresh_token_hash = 'bench-hash' AND revoked_at IS NULL AND expires_at > NOW()`,
      `SELECT student_enrollment_id FROM student_class_placement WHERE branch_id = gen_random_uuid() AND school_class_id = gen_random_uuid() AND effective_to IS NULL`,
      `SELECT id FROM result_sheet WHERE branch_id = gen_random_uuid() AND academic_term_id = gen_random_uuid() AND status = 'PUBLISHED'`,
      `SELECT student_enrollment_id, subject_term_status FROM student_subject_result WHERE result_sheet_id = gen_random_uuid() AND subject_term_status = 'SCORED'`,
      `SELECT branch_id, COALESCE(SUM(net_amount_minor), 0) FROM term_enrollment_charge WHERE organization_id = gen_random_uuid() AND organization_billing_period_id = gen_random_uuid() AND status = 'ACTIVE' GROUP BY branch_id`,
    ];

    for (const sql of queries) {
      const res = await client.query(`EXPLAIN (FORMAT JSON) ${sql}`);
      assert.ok(Array.isArray(res.rows) && res.rows.length === 1);
      const planJson = res.rows[0]["QUERY PLAN"];
      assert.ok(Array.isArray(planJson) && planJson[0]?.Plan?.["Node Type"]);
    }
  });
});

test("Slice 9: least-privilege database roles block DDL/TRUNCATE from app_runtime and writes from readonly_reporting", async () => {
  await inRollbackTransaction(async (client) => {
    const privCheck = await client.query(
      `SELECT rolsuper, rolcreaterole FROM pg_roles WHERE rolname = current_user`,
    );
    const canProvisionRoles =
      privCheck.rows[0]?.rolsuper === true || privCheck.rows[0]?.rolcreaterole === true;

    if (!canProvisionRoles) {
      return;
    }

    const sqlPath = path.resolve(process.cwd(), "scripts/provision-db-roles.sql");
    const provisionSql = fs.readFileSync(sqlPath, "utf8");
    await client.query(provisionSql);

    // 1. Verify app_runtime can SELECT but cannot DROP / TRUNCATE / CREATE
    await client.query("SET LOCAL ROLE bolxolve_app_runtime");
    await client.query("SELECT count(*)::int AS cnt FROM permission");
    await assertRejectsInSavepoint(
      client,
      () => client.query("DROP TABLE permission"),
      /must be owner|permission denied/i,
    );
    await assertRejectsInSavepoint(
      client,
      () => client.query("TRUNCATE TABLE permission"),
      /permission denied/i,
    );
    await assertRejectsInSavepoint(
      client,
      () => client.query("CREATE TABLE public.unauthorized_ddl_probe (id INT)"),
      /permission denied/i,
    );
    await client.query("RESET ROLE");

    // 2. Verify readonly_reporting cannot INSERT
    await client.query("SET LOCAL ROLE bolxolve_readonly_reporting");
    await client.query("SELECT count(*)::int AS cnt FROM permission");
    await assertRejectsInSavepoint(
      client,
      () =>
        client.query(
          `INSERT INTO permission (id, key, description, module) VALUES (gen_random_uuid(), 'probe.write', 'probe', 'probe')`,
        ),
      /permission denied/i,
    );
    await client.query("RESET ROLE");
  });
});
