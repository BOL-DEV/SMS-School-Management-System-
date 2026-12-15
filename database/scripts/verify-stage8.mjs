import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const root = process.cwd();
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
const schema = read("prisma/schema.prisma");
const initial = read("prisma/migrations/0001_init/migration.sql");
const integrity = read("prisma/migrations/0002_integrity/migration.sql");
const guards = read("prisma/migrations/0003_workflow_guards/migration.sql");
const hardening = read("prisma/migrations/0004_audit_hardening/migration.sql");
const migration0005 = read("prisma/migrations/0005_cumulative_annual_notifications/migration.sql");
const migration0006 = read("prisma/migrations/0006_term_billing_ledger/migration.sql");
const migration0007 = read("prisma/migrations/0007_scale_indexes/migration.sql");
const packageJson = JSON.parse(read("package.json"));
for (const migration of [
  "prisma/migrations/0001_init/migration.sql",
  "prisma/migrations/0002_integrity/migration.sql",
  "prisma/migrations/0003_workflow_guards/migration.sql",
  "prisma/migrations/0004_audit_hardening/migration.sql",
  "prisma/migrations/0005_cumulative_annual_notifications/migration.sql",
  "prisma/migrations/0006_term_billing_ledger/migration.sql",
  "prisma/migrations/0007_scale_indexes/migration.sql",
  "prisma/migrations/migration_lock.toml",
]) {
  assert.ok(fs.existsSync(path.join(root, migration)), `Missing required migration artifact: ${migration}`);
}

const models = [...schema.matchAll(/^model\s+(\w+)\s+\{([\s\S]*?)^\}/gm)];
const enums = [...schema.matchAll(/^enum\s+(\w+)\s+\{/gm)];
const sqlTables = [
  ...initial.matchAll(/^CREATE TABLE\s+(\w+)\s+\(([\s\S]*?)^\);/gm),
  ...migration0005.matchAll(/^CREATE TABLE\s+(\w+)\s+\(([\s\S]*?)^\);/gm),
  ...migration0006.matchAll(/^CREATE TABLE\s+(\w+)\s+\(([\s\S]*?)^\);/gm),
];
const sqlEnums = [
  ...initial.matchAll(/^CREATE TYPE\s+(\w+)\s+AS ENUM/gm),
  ...migration0005.matchAll(/^CREATE TYPE\s+(\w+)\s+AS ENUM/gm),
  ...migration0006.matchAll(/^CREATE TYPE\s+(\w+)\s+AS ENUM/gm),
];
const mapName = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();

assert.equal(models.length, 65, `Expected 65 Prisma models, found ${models.length}`);
assert.equal(sqlTables.length, 65, `Expected 65 SQL tables, found ${sqlTables.length}`);
assert.equal(enums.length, sqlEnums.length, `Prisma enum (${enums.length}) and SQL enum (${sqlEnums.length}) counts differ`);
assert.match(schema, /^model\s+ResultSheetSubmission\s+\{/m, "ResultSheetSubmission provenance model is missing");
assert.match(schema, /^model\s+StudentPortalAccount\s+\{/m, "StudentPortalAccount canonical model is missing");
assert.match(schema, /^model\s+CumulativeResultSnapshot\s+\{/m, "CumulativeResultSnapshot model is missing");
assert.match(schema, /^model\s+AnnualResult\s+\{/m, "AnnualResult model is missing");
assert.match(schema, /^model\s+InAppNotification\s+\{/m, "InAppNotification model is missing");
assert.match(schema, /^model\s+PlatformPricingRate\s+\{/m, "PlatformPricingRate model is missing");
assert.match(schema, /^model\s+OrganizationPricingAgreement\s+\{/m, "OrganizationPricingAgreement model is missing");
assert.match(schema, /^model\s+TermEnrollmentCharge\s+\{/m, "TermEnrollmentCharge model is missing");
assert.match(schema, /^model\s+BillingLedgerEntry\s+\{/m, "BillingLedgerEntry model is missing");
assert.match(schema, /^model\s+TermBillingDocument\s+\{/m, "TermBillingDocument model is missing");
assert.equal(packageJson.engines.node, ">=26.14.0 <27", "Node engine must stay on the approved Node 26 LTS major line");
const namedRelationPairs = new Set([...schema.matchAll(/@relation\(\"([^\"]+)\"/g)].map((m) => m[1]));
assert.equal(namedRelationPairs.size, 205, `Expected 205 named Prisma relation pairs, found ${namedRelationPairs.size}`);

const tableNames = new Set(sqlTables.map((m) => m[1]));
const parsedColumns = new Map();
for (const match of sqlTables) {
  const cols = new Set();
  for (const line of match[2].split("\n")) {
    const column = line.match(/^\s{2}([a-z][a-z0-9_]*)\s+[A-Z]/);
    if (column) cols.add(column[1]);
  }
  parsedColumns.set(match[1], cols);
}

for (const [, modelName, body] of models) {
  assert.match(body, /^\s*id\s+String\s+@id/m, `${modelName} is missing a UUID primary key`);
  const mapped = body.match(/@@map\("([a-z0-9_]+)"\)/);
  const table = mapped?.[1] ?? mapName(modelName);
  assert.ok(tableNames.has(table), `${modelName} maps to missing SQL table ${table}`);
}

const fkPattern = /ALTER TABLE\s+(\w+)\s+ADD CONSTRAINT\s+(\w+)\s+FOREIGN KEY\s*\(([^)]+)\)\s+REFERENCES\s+(\w+)\s*\(([^)]+)\)/g;
const constraintNames = new Set();
let fkCount = 0;
for (const m of integrity.matchAll(fkPattern)) {
  const [, child, name, childCols, parent, parentCols] = m;
  assert.ok(tableNames.has(child), `FK ${name} has missing child table ${child}`);
  assert.ok(tableNames.has(parent), `FK ${name} has missing parent table ${parent}`);
  const ccols = childCols.split(",").map((x) => x.trim());
  const pcols = parentCols.split(",").map((x) => x.trim());
  assert.equal(ccols.length, pcols.length, `FK ${name} has different key arity`);
  for (const column of ccols) assert.ok(parsedColumns.get(child).has(column), `FK ${name} missing child column ${child}.${column}`);
  for (const column of pcols) assert.ok(parsedColumns.get(parent).has(column), `FK ${name} missing parent column ${parent}.${column}`);
  assert.ok(!constraintNames.has(name), `Duplicate custom constraint name ${name}`);
  constraintNames.add(name);
  fkCount += 1;
}

const uniqueIndexes = [...integrity.matchAll(/^CREATE UNIQUE INDEX\s+(\w+)/gm)].map((m) => m[1]);
const checkConstraints = [...integrity.matchAll(/ADD CONSTRAINT\s+(\w+)\s+CHECK\s*\(/g)].map((m) => m[1]);
assert.equal(uniqueIndexes.length, 39, `Expected 39 unique indexes, found ${uniqueIndexes.length}`);
assert.equal(checkConstraints.length, 21, `Expected 21 CHECK constraints, found ${checkConstraints.length}`);
const triggerNames = [...guards.matchAll(/^CREATE TRIGGER\s+(\w+)/gm)].map((m) => m[1]);
const functionNames = [...guards.matchAll(/^CREATE OR REPLACE FUNCTION\s+(\w+)/gm)].map((m) => m[1]);
assert.ok(fkCount >= 20, `Expected at least 20 custom composite FKs, found ${fkCount}`);
assert.ok(triggerNames.length >= 13, `Expected at least 13 workflow triggers, found ${triggerNames.length}`);
assert.equal(new Set(triggerNames).size, triggerNames.length, "Duplicate trigger names found");
assert.ok(functionNames.length >= 10, `Expected at least 10 trigger functions, found ${functionNames.length}`);
assert.match(guards, /trg_result_sheet_version_immutable/);
assert.match(guards, /trg_result_audit_log_immutable/);
assert.match(guards, /enforce_student_promotion_provenance/);
assert.match(guards, /enforce_result_submission_authority/);
assert.match(integrity, /uq_active_session_per_branch/);
assert.match(integrity, /uq_promotion_term_per_session/);
assert.match(integrity, /ck_user_account_scope/);
assert.match(hardening, /fk_report_comment_enroll_tenant/);
assert.match(hardening, /fk_gen_report_tmpl_ver_tenant/);
assert.match(hardening, /uq_gen_report_published_per_term/);
assert.match(hardening, /uq_sub_payment_provider_tx_id/);
assert.match(hardening, /trg_assessment_score_sheet_editable/);
assert.match(hardening, /trg_result_sheet_arm_overlap/);
assert.match(hardening, /NOT_APPLICABLE/);
assert.match(migration0005, /cumulative_visibility_mode/);
assert.match(migration0005, /annual_result_mode/);
assert.match(migration0005, /enforce_session_result_match/);
assert.match(migration0005, /guard_annual_result_mutation/);
assert.match(migration0005, /uq_gen_report_pub_term/);
assert.match(migration0005, /uq_gen_report_pub_annual/);
assert.match(migration0007, /ix_auth_session_active_lookup/);
assert.match(migration0007, /ix_result_sheet_published_term_subject/);
assert.match(migration0007, /ix_student_class_placement_active_roster/);
assert.match(migration0007, /ix_term_enrollment_charge_org_period_status/);

console.log("Stage 8 static verification passed.");
console.log(`Prisma models: ${models.length}; PostgreSQL tables: ${sqlTables.length}; enums: ${enums.length}; named relation pairs: ${namedRelationPairs.size}.`);
console.log(`Custom composite foreign keys: ${fkCount}; unique indexes: ${uniqueIndexes.length}; CHECK constraints: ${checkConstraints.length}.`);
console.log(`Workflow triggers: ${triggerNames.length}; trigger functions: ${functionNames.length}.`);
console.log("This is a static artifact check only; run Prisma CLI and PostgreSQL integration tests before freezing the schema.");
