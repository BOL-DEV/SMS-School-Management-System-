# BOLXOLVE Database Validation Results

**Validation Date:** 13 December 2026  
**Validated Toolchain (Isolated Portable Test Harness):**
- **Node.js:** `v26.14.0` (matches `.nvmrc` and `package.json` `engines.node`)
- **PostgreSQL:** `PostgreSQL 18.7 on x86_64-windows, compiled by msvc-19.44.35230, 64-bit`
- **Prisma CLI / Client / Adapter:** `7.10.1` (`@prisma/adapter-pg` + `pg 8.23.1`)

*(Note: The host machine's global PATH originally had Node `v25.1.0` and no Docker/PostgreSQL; validation was executed using official Node.js `26.14.0` and PostgreSQL `18.7-4` Windows x64 binaries in an isolated local test instance on port `54329`, matching `.env.example`.)*

---

## Validation Command Matrix

| # | Check / Command | Status | Exact Output / Evidence |
| --- | --- | --- | --- |
| 1 | `node -v` (portable Node `26.14.0`) | **PASSED** | `v26.14.0` |
| 2 | `npm install --no-audit --no-fund` | **PASSED** | Installed dependencies cleanly (`npm info ok`); `package-lock.json` generated. |
| 3 | `npm run verify:static` | **PASSED** | `Stage 8 static verification passed. Prisma models: 53; PostgreSQL tables: 53; enums: 41; named relation pairs: 149. Custom composite foreign keys: 54; unique indexes: 39; CHECK constraints: 21. Workflow triggers: 13; trigger functions: 11.` |
| 4 | `npm run db:format` & `npx prisma format --check` | **PASSED** | `All files are formatted correctly!` (`FORMAT_CHECK_EXIT=0`). |
| 5 | `npm run db:validate` | **PASSED** | `The schema at prisma\schema.prisma is valid 🚀` (`VALIDATE_EXIT=0`). |
| 6 | `npm run db:generate` | **PASSED** | `✔ Generated Prisma Client (7.10.1) to .\src\generated\prisma` (`GENERATE_EXIT=0`). |
| 7 | `npx tsc --noEmit` | **PASSED** | `TSC_EXIT=0`. |
| 8 | `npm run db:migrate:deploy` (`school_management` & `school_management_test`) | **PASSED** | Applied `0001_init`, `0002_integrity`, `0003_workflow_guards`, `0004_audit_hardening` cleanly to empty PostgreSQL `18.7` databases (`MIGRATE_DEV_EXIT=0`, `MIGRATE_TEST_EXIT=0`). |
| 9 | `npm run db:migrate:status` | **PASSED** | `Database schema is up to date!` (`STATUS_EXIT=0`). |
| 10 | `npm run db:seed` (executed twice) | **PASSED** | `Seeded 62 permission definitions.` on both runs (`SEED_EXIT=0` — idempotent). |
| 11 | `psql -f tests/smoke.sql` & catalog inspection | **PASSED** | `core_tables = 53`, `workflow_triggers = 55` (`trg_%` event rows), `assessment_entry_status = [SCORED, ABSENT, MISSING, EXEMPTED, NOT_APPLICABLE]`, `permissions = 62`, `enums = 41`, `fks = 212`, `checks = 22`. |
| 12 | `npm run test:db` (`node --test tests/*.test.mjs`) | **PASSED** | **12 passed, 0 failed, 0 skipped** (`TEST_DB_EXIT=0`, `2599ms`). |
| 13 | `npm run security:audit` (`npm audit --audit-level=high`) | **FAILED (`AUDIT_EXIT=1`)** | Reports **3 high severity vulnerabilities** in dev-only transitive dependency `effect <=3.22.0` (`GHSA-7589-6fvf-x4pw` ReDoS in `Schema.TemplateLiteral`, pulled by `prisma@7.10.1 -> @prisma/config -> effect`). `@prisma/client` runtime is unaffected; `npm audit fix --force` would downgrade to EOL `prisma@6.12.0` and must NOT be run. |

---

## Live SQL Execution Defects Caught & Fixed During Validation

Running real PostgreSQL `18.7` caught three critical issues that static inspection missed:

1. **Duplicate Index Name Collision (`0002_integrity` lines 11 & 20 — Error `42P07`):**
   - `0001_init` already created `uq_branch_settings_branch_id` (`branch_settings(branch_id)`) and `uq_student_portal_settings_branch_id` (`student_portal_settings(branch_id)`).
   - `0002_integrity` reused those exact names on `(branch_id, id)`, causing `prisma migrate deploy` to fail with `ERROR: relation "uq_branch_settings_branch_id" already exists`.
   - **Fixed:** Renamed the two indexes in `0002_integrity` to `uq_branch_settings_branch_id_id` and `uq_student_portal_settings_branch_id_id`.
2. **Trigger Column Dependency on Enum `ALTER TYPE` (`0004_audit_hardening` — Error `0A000`):**
   - PostgreSQL refused `ALTER TABLE assessment_score ALTER COLUMN entry_status TYPE ...` because `trg_assessment_score_component` (`0003_workflow_guards`) lists `entry_status` in `BEFORE INSERT OR UPDATE OF ...`.
   - **Fixed:** Dropped `trg_assessment_score_component` before the column type migration in `0004_audit_hardening` and recreated it immediately after.
3. **Test Harness `_prisma_migrations` Table Count (`tests/tenant-integrity.test.mjs` & `tests/smoke.sql`):**
   - Prisma Migrate creates `_prisma_migrations` in `public`, making total `BASE TABLE` count `54` instead of `53`.
   - **Fixed:** Excluded `table_name <> '_prisma_migrations'` in both `tenant-integrity.test.mjs` and `smoke.sql`.
