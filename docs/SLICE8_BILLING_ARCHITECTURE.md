# BOLXOLVE Slice 8 — Per-Student Term Pricing, Consolidated Billing & Ledger Architecture

## 1. Domain & Financial Architecture
- **Pricing Model:** Per-student, per-academic-term pricing stored as integer minor units (`BIGINT`) with ISO-4217 currency (`NGN` default). Zero floating-point arithmetic and zero hardcoded rates in application logic.
- **Standard Rate (`platform_pricing_rate`):** Configured by Platform Super Admins (`PLATFORM_PLANS_MANAGE`). Updates supersede previous `ACTIVE` rates without altering prior `TermEnrollmentCharge` rows.
- **Private Organization Pricing (`organization_pricing_agreement`):** Supports `CUSTOM_UNIT_RATE`, `FIXED_DISCOUNT`, and `PERCENTAGE_DISCOUNT` (`discount_bps` using half-up integer division) with effective windows, creator/modifier/ender audit fields, and `internal_notes` hidden from school tenants.
- **Consolidated Multi-Branch Periods (`organization_billing_period`):** Branches operate independent `AcademicSession` and `AcademicTerm` calendars/dates; active branch term enrollments consolidate into `(organization_id, period_code)` (`{startYear}-T{sequenceNumber}`) so Organization Owners receive a single consolidated obligation alongside branch-by-branch breakdowns.
- **Authoritative Billable Counting:** Driven atomically from `StudentEnrollment` + `AcademicTerm` activation (`registerStudent`, `enrollExistingStudent`, `promoteStudentsManual`, and `setTermStatus(..., "ACTIVE")`). Students without result entries still count; students without enrollment for an active term or remaining in `DRAFT` terms are excluded.
- **Immutable Ledger & Documents:**
  - `term_enrollment_charge`: `UNIQUE (student_enrollment_id, academic_term_id)` prevents duplicate billing; `trg_term_enrollment_charge_integrity` forbids updating amounts or deleting rows.
  - `billing_ledger_entry`: Append-only (`trg_billing_ledger_entry_immutable`) with `UNIQUE (idempotency_key)`.
  - `billing_credit`: Platform-only manual credit (`trg_billing_credit_platform_issuer`) with mandatory reason; withdrawals (`POST /api/v1/students/enrollments/:enrollmentId/withdraw`) never auto-reverse charges.
  - `term_billing_document`: Frozen historical `INVOICE`, `RECEIPT`, and `STATEMENT_SNAPSHOT` documents (`trg_term_billing_document_immutable`) unaffected by later student additions.

## 2. Replaceable Payment Gateway Adapter
- Defined in `apps/api/src/modules/saas/payment-gateway.adapter.ts` via `BillingPaymentProviderAdapter` and adapter registry (`registerPaymentProviderAdapter` / `getPaymentProviderAdapter`).
- Built-in default adapters (`MANUAL_BANK_TRANSFER`, `UNSELECTED`) generate verifiable pending payment references without faking online gateway confirmation (`onlineCheckoutSupported: false`).
- Payment confirmation (`POST /api/v1/saas/platform/payments/:paymentId/confirm`) and gateway webhooks (`POST /api/v1/saas/webhooks/:provider`) are strictly idempotent via `idempotency_key`, `(provider, provider_event_id)`, and `payment-confirm:{paymentId}` ledger keys.

## 3. Deferred Gateway & Outstanding Product Decisions
1. **Online Payment Provider Selection:** Paystack / Flutterwave / Squad / Monnify integration awaits owner choice and live merchant credentials.
2. **Grace Period & Non-Destructive Access Enforcement:** Due/grace windows (`due_at`, `grace_period_ends_at`, `access_restricted_at`) are supported without automatic aggressive suspension or record deletion; exact overdue lock rules require owner sign-off.
