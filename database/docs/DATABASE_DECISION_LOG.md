# BOLXOLVE Database Decision Log

**Date:** 13 December 2026  
**Baseline:** Stage 8 Package (`0001`–`0004`) aligned with Working Specification `v2.4`.

---

## 1. Confirmed Database Decisions (Locked in Schema & Migrations)

1. **Tenancy Model:** One shared PostgreSQL `18.7` database with explicit `organization_id` / `branch_id` ownership and composite `(branch_id, id)` / `(organization_id, id)` foreign keys (`0002_integrity`, `0004_audit_hardening`).
2. **Primary Keys & Timestamps:** UUID primary keys (`gen_random_uuid()`), `TIMESTAMPTZ(6)` for instants, `DATE` for calendar-only dates (`date_of_birth`, `effective_from`, `effective_to`).
3. **Authentication & Scope:** Globally unique lowercase `username`; optional non-unique `email`; `PLATFORM` / `ORGANIZATION` / `BRANCH` mutually exclusive scope enforced by `ck_user_account_scope`, `ck_role_scope`, and `trg_account_role_scope`. Server-managed opaque session hashes in `auth_session`.
4. **Academic History:** `StudentEnrollment` (unique per student + session) + `StudentClassPlacement` (non-overlapping date intervals, max 1 open `effective_to IS NULL`) preserve intra-session moves and promotions. One `ACTIVE` session per branch (`uq_active_session_per_branch`) and one `is_promotion_term = true` term per session (`uq_promotion_term_per_session`).
5. **Teacher Responsibilities:** `ClassTeacherAssignment` and `TeachingAssignment` are independent, session-bound, support `NULL` (whole class) vs. arm-specific scopes without overlap (`trg_class_teacher_arm_overlap`, `trg_teaching_assignment_arm_overlap`), and `TeachingAssignmentRequest` grants zero access until approved (`reviewed_by_account_id` required).
6. **Term Results & Provenance:** `ResultSheet` snapshots `result_entry_mode_snapshot` and `approval_mode_snapshot`; whole-class vs. arm-specific sheets cannot overlap (`trg_result_sheet_arm_overlap`). `ResultSheetSubmission` records exact authorizing assignment (`trg_result_submission_authority`). Scores cannot exceed `max_score` and are locked once submitted/published (`trg_assessment_score_sheet_editable`, `trg_student_result_sheet_editable`).
7. **Approved Entry Statuses & Precision (`v2.3`):** `AssessmentEntryStatus` supports `SCORED`, `ABSENT`, `MISSING`, `EXEMPTED`, `NOT_APPLICABLE` (`0004`). Genuine `0` is `SCORED`; non-scored statuses enforce `score IS NULL`. `student_subject_result.percentage` uses `DECIMAL(10,4)` to retain unrounded intermediate precision.
8. **Immutable Audit & Snapshots:** `result_sheet_version`, `result_audit_log`, `result_review`, and `subscription_event` reject `UPDATE`/`DELETE`; `result_sheet_submission` and `billing_invoice` reject `DELETE`.
9. **Billing & Payment Idempotency:** Minor currency units (`BIGINT` + `CHAR(3)` ISO currency), one current subscription per org (`uq_active_plan_subscription_per_org`), unique `(provider, provider_reference)`, unique `(provider, provider_transaction_id)` (`0004`), and unique `(provider, provider_event_id)` on `payment_webhook_event`.

---

## 2. Engineering Assumptions Encoded

1. **Co-teaching Deferred:** One active primary Class Teacher per class/arm/session and one active primary Subject Teacher per class-subject/arm scope in MVP (`uq_primary_class_teacher_scope`, `uq_primary_subject_teacher_scope`).
2. **Prisma Migrate Workflow:** Custom SQL constraints/triggers live in reviewed SQL migrations (`0002`–`0004`); engineers must use `prisma migrate dev --create-only` and prune Prisma drift diff rather than letting Prisma drop SQL constraints.
3. **Class Position / Ranking Excluded:** No ranking columns exist in MVP.

---

## 3. Owner Decisions Status & Remaining Approvals

### Confirmed by Product Owner (13 December 2026)

| ID | Decision | Confirmed Rule & Schema Impact |
| --- | --- | --- |
| **SO-01** | **Branch Head Promotion Override** | **Confirmed: Class Teacher-only in MVP.** Preserve `trg_student_promotion_provenance` (`0003`) as-is. |
| **SO-02** | **`ABSENT` / `MISSING` Resolution & Annual Finalization** | **Confirmed:** Teacher via reopen/correction workflow; Branch Head via `results.resolve_exception` and `results.annual.finalize`. Unblocks **Migration `0005`** (`CumulativeResultSnapshot`, `AnnualResult`, `AnnualResultSubject`, `GeneratedReportCard.report_scope`). |
| **SO-03** | **Cumulative Visibility & Annual Optionality** | **Confirmed:** `BranchSettings` defaults to `cumulative_visibility_mode = 'AFTER_EACH_TERM_PUBLICATION'` and `annual_result_mode = 'REQUIRED'` (both branch-configurable) in **Migration `0005`**. |
| **SO-04** | **Branch Head Request Intervention** | **Confirmed: Class Teacher-only in MVP.** Preserve `trg_teaching_request_reviewer` (`0003`) as-is. |
| **SO-05** | **Inter-Branch Student Transfer** | **Confirmed: Branch-owned in MVP.** No cross-branch `student_transfer` table; optional `previous_admission_reference VARCHAR(80)` on `student` in **Migration `0005`**. |
| **SO-07** | **In-App Notifications Table** | **Confirmed:** Add `in_app_notification` table in **Migration `0005`** alongside `bolxolve-school-platform/` monorepo setup. |

### Confirmed by Product Owner (Slice 8 Addendum, 13 December 2026)

| ID | Decision | Confirmed Rule & Schema Impact |
| --- | --- | --- |
| **SLICE8-01** | **Per-Student, Per-Term Pricing Model** | **Confirmed:** Standard platform unit price configured dynamically in `platform_pricing_rate` (NGN initial support, zero hardcoded prices). Private organization rates/discounts stored in `organization_pricing_agreement` (`CUSTOM_UNIT_RATE`, `FIXED_DISCOUNT`, `PERCENTAGE_DISCOUNT` integer bps). Historical charges remain untouched when pricing changes. |
| **SLICE8-02** | **Authoritative Enrollment-Based Counting & Multi-Branch Consolidation** | **Confirmed:** Uses existing `StudentEnrollment` + `AcademicTerm`. Active enrollments on active/completed branch terms consolidate into `organization_billing_period` (`YYYY-T{sequence}`), supporting independent branch calendars & term dates while billing the Organization Owner once per period with per-branch breakdown. |
| **SLICE8-03** | **Withdrawals & Manual Billing Credits** | **Confirmed:** Student withdrawals (`WITHDRAWN`) never auto-reverse prior charges. Platform Super Admins issue `billing_credit` rows with mandatory audit reason (`trg_billing_credit_platform_issuer`). |

### Remaining Decisions (Pending Product Owner Approval)

| ID | Unresolved Product Decision | Schema / Service Impact | Recommended Option |
| --- | --- | --- | --- |
| **SO-06** | **Report Card Incomplete-Subject Policy (§35.16):** Allow publishing a report card if a reportable subject has no `PUBLISHED` `ResultSheetVersion`? | Enforced in service preflight before `ReportCardGenerationBatch` creation (Slice 7 defaults to blocking incomplete subjects). | **Block publication** and display missing sheets unless marked `EXEMPTED`/`NOT_APPLICABLE`. |
| **SO-08A** | **Payment Gateway Selection:** Select live payment provider (Paystack, Flutterwave, Squad, Monnify, etc.) and webhook signing secrets. | `BillingPaymentProviderAdapter` interface + `payment_webhook_event` + `term_billing_payment` are already implemented and provider-agnostic. | Select gateway and implement a dedicated adapter module outside `billing.service.ts`; until then, verified offline/admin confirmation handles settlement. |
| **SO-08B** | **Automated Overdue Access Restrictions & Grace Policy:** Exact grace window length (e.g., 14 days after term end/due date) and whether overdue organizations face soft write-locks (blocking new enrollments/report publishing) while keeping historical records strictly intact. | `organization_billing_period` stores `due_at`, `grace_period_ends_at`, and `access_restricted_at` (`PATCH /api/v1/saas/platform/periods/:periodId/access`). No aggressive auto-suspension trigger runs silently. | Keep non-destructive grace window (e.g., 14 days + in-app warning banners) and require explicit Platform Admin or owner-approved policy before enforcing write restrictions. |
| **SO-08C** | **Cross-Period Excess Account Credit Settlement:** Allow automatic offset of available account credit into the next academic term vs. manual credit transfer/refund workflow. | Excess credit is tracked cleanly (`availableCreditMinor`) per period ledger (`BILLING_CREDIT` / `CREDIT_APPLIED`). | Support explicit Platform Admin "Apply Credit to Next Period" ledger transfer alongside refund tracking. |
