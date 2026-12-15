import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
let pgClientClass;

async function getClientClass() {
  if (!pgClientClass) {
    const mod = await import("pg");
    pgClientClass = mod.default.Client;
  }
  return pgClientClass;
}

export async function inRollbackTransaction(run) {
  assert.ok(testDatabaseUrl, "TEST_DATABASE_URL is required for database integration tests");
  const Client = await getClientClass();
  const client = new Client({ connectionString: testDatabaseUrl });
  await client.connect();
  await client.query("BEGIN");
  try {
    await run(client);
  } finally {
    try {
      await client.query("ROLLBACK");
    } finally {
      await client.end();
    }
  }
}

export async function assertRejectsInSavepoint(client, runQuery, predicate) {
  await client.query("SAVEPOINT sp_expect_reject");
  try {
    await assert.rejects(runQuery(), predicate);
  } finally {
    await client.query("ROLLBACK TO SAVEPOINT sp_expect_reject");
    await client.query("RELEASE SAVEPOINT sp_expect_reject");
  }
}

export async function createTenantFixture(client) {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const orgA = await client.query(
    `INSERT INTO school_organization (name, slug, status, country, timezone, updated_at)
     VALUES ($1, $2, 'ACTIVE', 'Nigeria', 'Africa/Lagos', NOW()) RETURNING id`,
    [`Test Org A ${suffix}`, `test-orga-${suffix}`],
  );
  const orgB = await client.query(
    `INSERT INTO school_organization (name, slug, status, country, timezone, updated_at)
     VALUES ($1, $2, 'ACTIVE', 'Nigeria', 'Africa/Lagos', NOW()) RETURNING id`,
    [`Test Org B ${suffix}`, `test-orgb-${suffix}`],
  );
  const organizationId = orgA.rows[0].id;
  const organizationBId = orgB.rows[0].id;

  const branches = [];
  for (const [bName, bOrg, bCode, bSlug] of [
    ["Branch A", organizationId, `A-${suffix}`, `branch-a-${suffix}`],
    ["Branch B", organizationId, `B-${suffix}`, `branch-b-${suffix}`],
    ["OrgB Branch", organizationBId, `OB-${suffix}`, `branch-ob-${suffix}`],
  ]) {
    branches.push(
      await client.query(
        `INSERT INTO branch (organization_id, name, code, slug, status, updated_at)
         VALUES ($1, $2, $3, $4, 'ACTIVE', NOW()) RETURNING id`,
        [bOrg, bName, bCode, bSlug],
      ),
    );
  }

  const platformAccount = await client.query(
    `INSERT INTO user_account
       (username, full_name, password_hash, scope_type, status, must_change_password, updated_at)
     VALUES ($1, 'Platform Test Actor', 'not-a-real-password-hash', 'PLATFORM', 'ACTIVE', false, NOW())
     RETURNING id`,
    [`platform-${suffix}`],
  );
  const branchAccount = await client.query(
    `INSERT INTO user_account
       (username, full_name, password_hash, scope_type, branch_id, status, must_change_password, updated_at)
     VALUES ($1, 'Branch Test Actor', 'not-a-real-password-hash', 'BRANCH', $2, 'ACTIVE', false, NOW())
     RETURNING id`,
    [`branch-${suffix}`, branches[0].rows[0].id],
  );

  return {
    organizationId,
    organizationBId,
    branchAId: branches[0].rows[0].id,
    branchBId: branches[1].rows[0].id,
    orgBBranchId: branches[2].rows[0].id,
    platformAccountId: platformAccount.rows[0].id,
    branchAccountId: branchAccount.rows[0].id,
    suffix,
  };
}
