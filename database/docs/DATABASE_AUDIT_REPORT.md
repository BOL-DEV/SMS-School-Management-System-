# BOLXOLVE School Management Platform — Database Architecture Audit Report

**Audit Date:** 13 December 2026  
**Audited Baseline:** Stage 8 Database Foundation (`bolxolve-school-management-db@0.1.0`) vs. Working Specification `v2.4` (including `v2.3` §48 Cumulative & Annual Results and `v2.4` Stage 10 Technical Architecture).  
**Overall Assessment:** **PASS WITH WARNINGS (Static Architecture & Live PostgreSQL 18.7 / Prisma 7.10.1 Validated)**

---

## 1. Executive Summary

The Stage 8 database package provides a strong relational foundation for a single-database, multi-tenant School Management SaaS platform (`53` Prisma models, `41` PostgreSQL enums, `54` custom composite foreign keys in `0002_integrity`, `13` workflow triggers in `0003_workflow_guards`, plus `0004_audit_hardening`). Its core tenant-scoping pattern—duplicating `branch_id` on branch-owned tables with `(branch_id, id)` unique indexes and composite foreign keys—is architecturally sound and has now been **live-validated against PostgreSQL `18.7` and Prisma `7.10.1` under Node.js `26.14.0`**.

However, this audit uncovered **critical security, workflow, SQL migration, and specification-alignment defects** in the Stage 8 draft artifacts:

1. **Duplicate index name collision blocking PostgreSQL migration (`0002_integrity`):** Lines 11 & 20 attempted to create `uq_branch_settings_branch_id` and `uq_student_portal_settings_branch_id`, colliding with identical names from `0001_init` (`42P07`). Fixed by renaming to `*_branch_id_id`.
2. **Cross-branch composite FK gaps:** `report_card_comment`, `report_card_generation_batch` (`template_version_id`), `generated_report_card` (`template_version_id`, `generation_batch_id`, `supersedes_id`), `assessment_structure` (`grading_scale_id`), `student_promotion_record` (`student_id`, `promotion_term_id`), and `result_audit_log` nullable links lacked composite `(branch_id, ...)` database constraints, allowing cross-branch references or session mismatches in SQL.
3. **Whole-class (`NULL`) vs. arm-specific overlap gaps:** Partial unique indexes on `result_sheet`, `class_teacher_assignment`, and `teaching_assignment` prevented duplicate `NULL` rows or duplicate identical arms, but did **not** prevent a whole-class (`class_arm_id IS NULL`) record from coexisting simultaneously with an arm-specific (`class_arm_id IS NOT NULL`) record.
4. **Workflow deadlock & score-mutability gaps:**
   - In `SUBJECT_TEACHER` + `DIRECT_PUBLISH` mode, when the assigned Class Teacher is also the Subject Teacher submitting a sheet, `trg_result_review_authority` blocked self-review (`CLASS_TEACHER_REVIEW`) while simultaneously blocking `BRANCH_APPROVAL` because `approval_mode_snapshot != 'REQUIRES_APPROVAL'`—causing a permanent workflow deadlock.
   - No trigger prevented `INSERT`/`UPDATE`/`DELETE` on `assessment_score` or `student_subject_result` after a `result_sheet` moved to `SUBMITTED`, `UNDER_*_REVIEW`, `APPROVED`, or `PUBLISHED`.
   - `enforce_teaching_request_reviewer` skipped validation when `reviewed_by_account_id IS NULL`, allowing `status = 'APPROVED'` without a reviewer.
5. **Missing unique guards & temporal checks:** Missing partial unique index for at most one `PUBLISHED` `generated_report_card` per `(student_enrollment_id, academic_term_id)` (Spec §35.7), missing partial unique index on `subscription_payment (provider, provider_transaction_id)`, missing `student_class_placement` date-range & non-overlap checks, and missing `academic_term` session-containment/overlap checks.
6. **Working Spec `v2.3`–`v2.4` schema lag & `npm audit` advisory:** Stage 8 was generated at `v1.9`. `AssessmentEntryStatus` lacked `MISSING`, `EXEMPTED`, and `NOT_APPLICABLE`; `student_subject_result.percentage` (`DECIMAL(5,2)`) truncated unrounded precision; `permissions.ts` lacked `platform.*`, `billing_profile.*`, `invoices.view`, `domains.view`, and §48/§51 keys; `CumulativeResultSnapshot` / `AnnualResult` / `InAppNotification` / `BranchSettings` cumulative toggles are still pending owner sign-off (`SO-01`–`SO-08`); and `npm audit` reports 3 high-severity dev-only advisories (`effect <=3.22.0` inside `prisma@7.10.1 -> @prisma/config`).

All spec-approved database fixes (items 1–4 plus `AssessmentEntryStatus`, `DECIMAL(10,4)` precision, `permissions.ts`, and expanded tests) have been implemented safely in a new versioned migration **[`0004_audit_hardening/migration.sql`](../prisma/migrations/0004_audit_hardening/migration.sql)** without modifying `0001_init`, `0002_integrity`, or `0003_workflow_guards`.

---

## 2. Source Files Reviewed

- Working Specification: [BOLXOLVE_School_Management_Platform_Working_Spec_v2.3.docx](../../../BOLXOLVE_School_Management_Platform_Working_Spec_v2.3.docx) (updated internally to `v2.4`)
- Schema & Config: `prisma/schema.prisma`, `prisma.config.ts`, `src/db/client.ts`, `package.json`, `tsconfig.json`, `.nvmrc`, `.env.example`, `docker-compose.yml`
- Migrations: `prisma/migrations/migration_lock.toml`, `0001_init/migration.sql`, `0002_integrity/migration.sql`, `0003_workflow_guards/migration.sql`
- Seed & Scripts: `prisma/seed/permissions.ts`, `scripts/verify-stage8.mjs`
- Tests: `tests/tenant-integrity.test.mjs`, `tests/smoke.sql`
- Documentation: `README.md`, `STAGE8_STATUS.md`, `docs/DECISIONS.md`, `docs/ENTITY_INVENTORY.md`, `docs/SECURITY_BASELINE.md`, `docs/TEST_PLAN.md`, `docs/STAGE8_GUIDELINE.md`

---

## 3. Architecture Overview

- **Tenancy:** Single shared PostgreSQL `18.7` database with explicit `organization_id` (org-owned) and `branch_id` (branch-owned) ownership columns and `(branch_id, id)` / `(organization_id, id)` composite unique keys.
- **ORM:** Prisma ORM `7.10.1` using `@prisma/adapter-pg` (`pg 8.23.1`) and `prisma.config.ts` (`DIRECT_URL` for migrations, `DATABASE_URL` for runtime).
- **Stack Alignment:** Matches locked modular monolith (`apps/web` Next.js + `apps/api` Express REST `/api/v1` + `database/` Prisma/PostgreSQL).

---

## 4. Model-by-Model Findings (53 Models)

Static parity check confirmed **100% column, enum, unique index, and regular index parity** between `prisma/schema.prisma` and `0001_init/migration.sql` across all 53 models and 41 enums. Key domain findings:

1. **Tenant & Access Control (8 models: `SchoolOrganization`, `Branch`, `UserAccount`, `Role`, `Permission`, `RolePermission`, `AccountRole`, `AuthSession`):**
   - `ck_user_account_scope` and `ck_role_scope` enforce strict null/non-null `organization_id` / `branch_id` shapes per `scope_type`.
   - `trg_account_role_scope` enforces matching scope and tenant ownership on `account_role` inserts/updates. *Warning:* If `user_account` or `role` scope columns are ever mutated directly after assignment, `trg_account_role_scope` does not re-fire (`account_role` only); service layer must forbid changing scope on existing accounts/roles with assignments.
   - `AuthSession` supports server-managed opaque session/refresh hashes (`refreshTokenHash` unique), `expiresAt`, and `revokedAt`.
2. **Academic & Promotion (10 models: `AcademicSession`, `AcademicTerm`, `SchoolClass`, `ClassArm`, `Student`, `StudentEnrollment`, `StudentClassPlacement`, `Subject`, `ClassSubject`, `StudentPromotionRecord`):**
   - `AcademicSession` enforces single `ACTIVE` session per branch (`uq_active_session_per_branch`).
   - `AcademicTerm` enforces single `isPromotionTerm = true` per session (`uq_promotion_term_per_session`), **but lacked** session date-containment and non-overlap guards (fixed in `0004`).
   - `StudentClassPlacement` enforces single open placement (`uq_current_placement_per_enrollment`), **but lacked** `effective_to >= effective_from` and historical interval non-overlap guards (fixed in `0004`).
   - `SchoolClass.code`, `Subject.code`, and `TeacherProfile.employeeNumber` uniqueness are case-sensitive (`VARCHAR`), unlike `slug`/`username`/`admissionNumber` which have `lower(...)` functional unique indexes.
3. **Teacher Management (4 models: `TeacherProfile`, `ClassTeacherAssignment`, `TeachingAssignment`, `TeachingAssignmentRequest`):**
   - `ClassTeacherAssignment` and `TeachingAssignment` properly remain separate models.
   - `ck_class_teacher_assignment_dates` and `ck_teaching_assignment_dates` used strict `>` (`effective_to > effective_from`), blocking same-day assignment ending; changed to `>=` in `0004` per Spec §38.9.
   - Both lacked whole-class (`NULL`) vs. arm-specific (`NOT NULL`) mutual-exclusion triggers (fixed in `0004`).
   - `TeachingAssignmentRequest` trigger #3 bypassed checks when `reviewed_by_account_id IS NULL` even if `status IN ('APPROVED', 'REJECTED')` (fixed in `0004`).
4. **Results & Assessment (11 models: `BranchSettings`, `GradingScale`, `GradingScaleBand`, `AssessmentStructure`, `AssessmentComponent`, `ResultSheet`, `StudentSubjectResult`, `AssessmentScore`, `ResultSheetSubmission`, `ResultReview`, `ResultSheetVersion`, `ResultAuditLog` — note 12 models counting `BranchSettings` + 11 result workflow models):**
   - `ResultSheetSubmission` preserves exact assignment provenance (`ck_result_submission_assignment_source` + `trg_result_submission_authority`).
   - **Defects found & fixed in `0004`:** Missing `AssessmentEntryStatus` values (`MISSING`, `EXEMPTED`, `NOT_APPLICABLE`), `percentage` truncated at `DECIMAL(5,2)` instead of `DECIMAL(10,4)`, missing `assessment_structure -> grading_scale` composite FK, whole-class vs. arm-specific `result_sheet` overlap, `SUBJECT_TEACHER + DIRECT_PUBLISH` self-review deadlock, mutable scores after submission/publication, lowering `max_score` below recorded scores, mutable `result_review`, and missing `uq_result_sheet_sub_active`.
   - **Pending schema additions (awaiting `SO-02`/`SO-03`):** `CumulativeResultSnapshot`, `AnnualResult`, `AnnualResultSubject`, and `BranchSettings` cumulative/annual toggles.
5. **Report Cards & Student Portal (7 models: `ReportCardTemplate`, `ReportCardTemplateVersion`, `ReportCardComment`, `ReportCardGenerationBatch`, `GeneratedReportCard`, `StudentPortalAccount`, `StudentPortalSettings`):**
   - **Critical defects found & fixed in `0004`:** Missing cross-branch composite FKs on `report_card_comment`, `report_card_generation_batch`, and `generated_report_card`; missing enrollment-vs-term `academic_session_id` match; missing partial unique index for one active `PUBLISHED` report card per `(student_enrollment_id, academic_term_id)`.
   - `StudentPortalAccount` enforces 1:1 linkage within the same branch (`fk_student_portal_branch_account`), though the service layer must also verify the account holds the `STUDENT` role.
6. **SaaS Operations (12 models: `OrganizationBillingProfile`, `SubscriptionPlan`, `SubscriptionPlanVersion`, `SubscriptionPlanPrice`, `PlanEntitlement`, `Subscription`, `BillingInvoice`, `SubscriptionPayment`, `PaymentWebhookEvent`, `SubscriptionEvent`, `OrganizationDomain`, `OrganizationUsageSnapshot`):**
   - Monetary amounts stored as `BigInt` minor units (`amountMinor`, `subtotalMinor`, `taxMinor`, `discountMinor`, `totalMinor`) with invariant `CHECK` constraints.
   - `uq_active_plan_subscription_per_org` enforces one current subscription per organization.
   - **Defects found & fixed in `0004`:** Missing unique index on `subscription_payment (provider, provider_transaction_id)` where non-null; missing immutability guard on `subscription_event` and delete guard on `billing_invoice`.

---

## 5. Tenant Isolation Findings

- **Strong baseline:** `branch_id` composite FKs in `0002_integrity` cover `academic_term`, `class_arm`, `student_enrollment`, `student_class_placement`, `class_subject`, `teacher_profile`, `class_teacher_assignment`, `teaching_assignment`, `teaching_assignment_request`, `grading_scale_band`, `assessment_structure` (`class_subject`, `academic_term`), `assessment_component`, `result_sheet` (`class_subject`, `academic_term`, `assessment_structure`), `student_subject_result`, `assessment_score`, `result_sheet_submission`, `result_review`, `result_sheet_version`, `result_audit_log` (`result_sheet`), `report_card_template_version`, `report_card_generation_batch` (`term`, `class`, `arm`), `generated_report_card` (`enrollment`, `term`), `student_portal_account`, and `organization_domain` (`(organization_id, branch_id)`).
- **Fixed in `0004`:** Closed all remaining non-actor cross-branch FK gaps (`assessment_structure.grading_scale_id`, `report_card_comment`, `report_card_generation_batch.template_version_id`, `generated_report_card.template_version_id/generation_batch_id/supersedes_id`, `student_promotion_record.student_id/promotion_term_id`, and `result_audit_log` optional references).
- **Actor FKs (`created_by_account_id`, `reviewed_by_account_id`, `published_by_account_id`):** Intentionally reference `user_account(id)` without `branch_id` because `ORGANIZATION`-scoped accounts (`branch_id IS NULL`) may legitimately perform branch oversight/approval actions (enforced in trigger #9 and service authorization).

---

## 6. PostgreSQL SQL Migration & Prisma Drift Findings

1. **PostgreSQL 63-byte identifier truncation (`0001_init`):** **16 index names** in `0001_init/migration.sql` exceed 63 bytes (up to 93 chars, e.g. `ix_class_teacher_assignment_branch_id_academic_session_id_school_class_id_class_arm_id_status`). PostgreSQL truncates these silently to 63 chars with `NOTICE` messages; none collide within `0001_init`, so leaving `0001_init` intact preserves history, though future migrations must keep identifiers `<= 63` chars (enforced in `0004`).
2. **Prisma Migrate Drift Risk (`0002_integrity`–`0004_audit_hardening`):** Because `0002_integrity` adds 18 `(branch_id, id)` unique indexes, partial unique indexes, `lower(...)` functional indexes, and 54 composite FKs not represented in `schema.prisma`, running `prisma migrate dev` naively will generate drift SQL attempting to drop them. **Mitigation:** Always generate new migrations with `prisma migrate dev --create-only` and review/prune drift before applying.
3. **Top-level `import pg` in `tests/tenant-integrity.test.mjs`:** Caused `npm run test:db` to crash with `ERR_MODULE_NOT_FOUND` instead of skipping when `TEST_DATABASE_URL` is unset and `node_modules` is absent. Fixed via dynamic import inside `tests/helpers/db-fixture.mjs`.

---

## 7. Security, Performance & Indexing Findings

- **Permission seed (`prisma/seed/permissions.ts`):** Expanded idempotently from `37` to `62` permission keys to cover `platform.*`, `billing_profile.*`, `invoices.view`, `domains.view`, `teaching-requests.submit`, `results.sync_roster`, `results.resolve_exception`, `results.annual.finalize`, `reports.activate-templates`, `reports.comments.manage`, `reports.revoke`, `portal.self_access`, and `notifications.*`.
- **Note on `subscription.*` vs `subscriptions.*`:** `permissions.ts` uses singular `subscription.view` / `subscription.manage` (matching Spec §51.1); Spec §37.20 prose used plural `subscriptions.*`—canonicalize on `subscription.*`.
- **Redundant Indexes:** `0001_init` creates plain B-tree unique indexes on `school_organization(slug)`, `branch(organization_id, slug)`, `user_account(username)`, and `organization_domain(hostname)` alongside `0002_integrity`'s `lower(...)` functional unique indexes while `CHECK` constraints already force lowercase. Kept for backward compatibility; minor write overhead only.
- **Query Plans:** Live `EXPLAIN ANALYZE` verification cannot run until PostgreSQL 18.7 is provisioned in Slice 1.

---

## 8. Runtime Validation & Behavioral Test Summary

- **`npm run verify:static`:** **PASSED** after all edits.
- **`prisma format --check`, `db:validate`, `db:generate`, `tsc --noEmit`:** **PASSED** under Node `v26.14.0` and Prisma `7.10.1`.
- **`npm run db:migrate:deploy` (`0001`–`0004`) & `db:migrate:status`:** **PASSED** against empty PostgreSQL `18.7` databases (`school_management` & `school_management_test`).
- **`npm run db:seed`:** **PASSED** (`Seeded 62 permission definitions.` across repeated idempotent runs).
- **`npm run test:db`:** **PASSED — 12/12 live PostgreSQL integration & security tests passing (`0 failed, 0 skipped`)**.
- **`npm run security:audit`:** **FAILED (`AUDIT_EXIT=1`)** — 3 high-severity advisories in CLI devDependency `effect <=3.22.0` (`GHSA-7589-6fvf-x4pw` via `@prisma/config`). See [DATABASE_VALIDATION_RESULTS.md](./DATABASE_VALIDATION_RESULTS.md).

---

## 9. Outstanding Risks & Final Recommendation

1. **Before production freeze:**
   - Monitor upstream Prisma `7.x` patch releases to resolve the `effect` ReDoS advisory (`GHSA-7589-6fvf-x4pw` in `@prisma/config`) without downgrading to EOL Prisma 6.
   - Confirm Product-Owner sign-offs (`SO-01`–`SO-08` in [DATABASE_DECISION_LOG.md](./DATABASE_DECISION_LOG.md)) and author **Migration `0005`** for `CumulativeResultSnapshot`, `AnnualResult`, `BranchSettings` cumulative/annual fields, and `InAppNotification`.
   - Execute backup/PITR restore drills and `EXPLAIN ANALYZE` query-plan checks with representative school volumes.
2. **Readiness Verdict:** **READY for Slice 1–4 application development** (`Auth`, `Organizations`, `Branches`, `Academics`, `Teachers`). Lock `SO-01`–`SO-08` and add **Migration `0005`** prior to Slice 5–8 implementation.
