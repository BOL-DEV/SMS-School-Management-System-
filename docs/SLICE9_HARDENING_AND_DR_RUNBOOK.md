# BOLXOLVE School Management Platform — Slice 9 Hardening, E2E & DR Runbook

> **Verified Date:** 13 December 2026  
> **Runtime Baseline:** Node.js `v26.14.0`, PostgreSQL `18.7`, Next.js `16.5.1`, Express `5.3.0`, Prisma `7.10.1`.

---

## 1. Scale Indexing (`0007_scale_indexes`) & Least-Privilege Database Roles

- **Migration [`0007_scale_indexes`](../database/prisma/migrations/0007_scale_indexes/migration.sql)** adds 8 partial and covering indexes tailored to production workloads:
  1. `ix_auth_session_active_lookup` — Active cookie session lookups (`revoked_at IS NULL`).
  2. `ix_student_class_placement_active_roster` — Current class rosters & result-sheet sync (`effective_to IS NULL`).
  3. `ix_student_subject_result_sheet_status` — Subject score grid & exception filtering (`MISSING` / `ABSENT`).
  4. `ix_result_sheet_published_term_subject` — Progressive cumulative & report batch queries (`status = 'PUBLISHED'`).
  5. `ix_cum_snap_enroll_latest` — Latest progressive cumulative version lookup.
  6. `ix_annual_res_branch_enroll_status` — Annual result queries.
  7. `ix_gen_report_card_portal_published` — Student Portal published report cards (`status = 'PUBLISHED'`).
  8. `ix_term_enrollment_charge_org_period_status` — Consolidated multi-branch billing rollups.
- **Role Provisioning ([`provision-db-roles.sql`](../database/scripts/provision-db-roles.sql)):**
  - `bolxolve_migrator`: DDL + DML for CI/release migrations only.
  - `bolxolve_app_runtime`: DML only (`SELECT, INSERT, UPDATE, DELETE` + sequence usage) — verified via [`scale-roles-integrity.test.mjs`](../database/tests/scale-roles-integrity.test.mjs) to block `DROP TABLE`, `TRUNCATE`, and `CREATE TABLE`.
  - `bolxolve_readonly_reporting`: `SELECT`-only analytics access — verified to block `INSERT`.

---

## 2. API Security, Structured Logging & Runtime Web Proxy

- **Security Headers ([`app.ts`](../apps/api/src/app.ts)):** Explicit Helmet policy (`frameguard: deny`, `referrerPolicy: strict-origin-when-cross-origin`, `crossOriginResourcePolicy: same-site`, `contentSecurityPolicy`, `x-powered-by` disabled, `hsts` in production, `TRUST_PROXY` support).
- **Structured JSON Logging ([`request-logger.ts`](../apps/api/src/middleware/request-logger.ts)):** Logs `requestId`, `method`, sanitized `path`, `statusCode`, `durationMs`, `accountId`, `scopeType`, `organizationId`, and `branchId`. Sensitive query params (`signature`, `token`, `secret`, `password`, `csrf`, `code`) are scrubbed (`[REDACTED]`), and cookies/PII are excluded.
- **Sliding-Window Rate Limiters ([`rate-limit.ts`](../apps/api/src/security/rate-limit.ts)):** Periodic stale-bucket pruning plus dedicated rate limits on:
  - `/api/v1/auth/login` (`loginRateLimiter`)
  - `/api/v1/auth/change-password` (`passwordChangeRateLimiter`)
  - `/api/v1/reports/download/:cardId` (`reportDownloadRateLimiter`)
  - `/api/v1/saas/webhooks/:provider` (`webhookRateLimiter`)
- **Signed Report Download TTL ([`pdf-storage.ts`](../apps/api/src/modules/reports/pdf-storage.ts)):** Enforces `MAX_SIGNED_DOWNLOAD_TTL_SECONDS = 300` at both signing and verification.
- **Runtime Next.js API Proxy ([`apps/web/src/app/api/[...path]/route.ts`](../apps/web/src/app/api/[...path]/route.ts)):** Dynamically forwards cookies, CSRF headers, `x-forwarded-host`, and `Set-Cookie` headers to `process.env.API_INTERNAL_URL` without baking build-time rewrites into `.next`.

---

## 3. Verified Slice 9 Suite & Disaster Recovery Drill Results

| Check / Drill | Command | Result | Evidence |
| --- | --- | --- | --- |
| Static schema/SQL verification | `npm run db:verify` | **PASS** | `65` models / `65` tables / `51` enums / `205` relation pairs / `54` composite FKs |
| Typecheck & Production Build | `npm run typecheck && npm run build` | **PASS** | All 5 workspaces clean; Next.js `16.5.1` (`18` routes including `/api/[...path]`) |
| Calculator Unit Tests | `npm run test:unit` | **PASS** | `4/4` passed (`@bolxolve/utils`) |
| DB Integrity, Query Plans & Roles | `npm run test:db` | **PASS** | `18/18` passed on PostgreSQL `18.7` |
| API Security, RBAC & Billing | `npm run test:api` | **PASS** | `11/11` passed (`security-hardening.test.mjs`, `saas-billing.test.mjs`, Slices 3–7 suites) |
| Browser Playwright E2E (Chrome) | `npm run test:e2e` | **PASS** | `1/1` full cross-portal journey passed in `1.2m` (Light `#FAF8F3` + Dark `#08090B`, zero console/5xx errors) |
| DR Backup & Restore Drill | `npm run db:verify:dr` | **PASS** | `16982ms` round-trip (`785938 bytes` dump; `tables=65`, `migrations=7`, `triggers=38`, `permissions=62`) |
| Dependency Audit (`--omit=dev`) | `npm audit --omit=dev --audit-level=high` | **WARN (`exit 1`)** | 3 high transitive advisories solely in `prisma -> @prisma/config -> effect <=3.22.0` (`GHSA-7589-6fvf-x4pw`); `fix --force` would downgrade Prisma to EOL `6.12.0` and must NOT be run. Zero advisories in API/Web runtime code. |

---

## 4. Running Locally for Manual Testing

`npm run db:seed:demo` has been executed against local `school_management` so every role is ready to sign in immediately:

1. Start PostgreSQL (`127.0.0.1:54329` with `school_management` database).
2. In terminal 1, start the API server (`http://127.0.0.1:4000`):
   - `npm run dev:api`
3. In terminal 2, start the Next.js web app (`http://localhost:3000`):
   - `npm run dev:web`
4. Open `http://localhost:3000/login` and sign in with any demo account:

| Portal | Username | Password | Scope |
| --- | --- | --- | --- |
| Platform Super Admin | `platform.admin` | `BolxolveAdmin#2026` | `PLATFORM` |
| Organization Owner | `owner.greenfield` | `OwnerDemo#2026` | `ORGANIZATION` |
| Branch Head | `head.lekki` | `HeadDemo#2026` | `BRANCH` (`Lekki Campus`) |
| Class & Subject Teacher | `teacher.ada` | `TeacherDemo#2026` | `BRANCH` (`JSS 1`, `Mathematics`) |
| Student Portal | `student.zainab` | `StudentDemo#2026` | `BRANCH` (`Zainab Bello`) |
