# Stage 8 — Schema decisions and MVP defaults

This file records the decisions encoded in the current database baseline. It distinguishes requirements already discussed with the product owner from implementation defaults that still deserve review before production use.

## Adopted product requirements

1. A School Organization can own multiple independently operated Branches.
2. Organization, branch and platform accounts have separate scope types.
3. Usernames are unique login identifiers; email is optional contact data and may be reused. No fabricated email addresses are generated.
4. Ordinary branch users operate within one branch account. A staff member in another branch receives a separate branch account.
5. Teachers can hold a Class Teacher assignment and multiple Subject Teacher assignments at the same time.
6. A Class Teacher is not automatically allowed to enter every subject's results in Subject Teacher mode.
7. Subject-teaching requests do not grant result-entry permission until approved and an active TeachingAssignment exists.
8. Each branch independently configures result-entry mode and result-approval mode.
9. Promotion is manual. A term can be marked as the Promotion Term; the assigned Class Teacher selects students and destination class/arm. The platform does not calculate pass/fail or choose a destination class.
10. Student enrollment and class-placement history are preserved rather than overwritten.
11. Published result snapshots and audit entries are immutable; corrections create new records/versions.
12. Subscriptions belong to the School Organization, not individual branches.

## MVP database defaults encoded in the schema

| Area | Current default | Why / review note |
|---|---|---|
| Student branch transfer | Create a new Student record in the receiving branch. No cross-branch transfer-link entity in MVP. | Keeps student PII and access branch-scoped. A formal transfer chain can be designed later. |
| Academic session | At most one `ACTIVE` session per branch. | Avoids ambiguous current-session context. |
| Promotion term | At most one term per session is marked `isPromotionTerm`. | A single clear promotion action window per session. |
| Class Teacher allocation | One active lead assignment for a class/arm/session scope. | Co-teaching is not part of this first schema baseline. |
| Subject Teacher allocation | One active primary assignment for a class-subject/arm scope. | Co-teaching is deferred; assignment history is retained. |
| Result review | A submitter cannot review their own submission. | Avoids self-approval. Class Teacher review and branch approval remain distinct stages. |
| Result submission provenance | `ResultSheetSubmission` stores the exact ClassTeacherAssignment or TeachingAssignment that authorized a submission. | Preserves who submitted and under what teaching responsibility. Exactly one assignment source is required. |
| Student statuses | `Student.status` describes the student record; `StudentEnrollment.status` describes participation in one session. | Avoids mixing permanent student state with session state. |
| Absent / excused | No numeric score is stored for ABSENT or EXCUSED. Branch policy defaults to `REQUIRE_RESOLUTION`; `ZERO` and `EXCLUDE` are explicit alternatives. | Prevents silent zero-score assumptions. |
| Assessment structure | One assessment structure per class subject and term, shared across arms. | Keeps assessment weights consistent for students in the same class subject. |
| Ranking | Class position/ranking excluded from MVP. | Avoids adding ranking rules and tie-handling before they are required. |
| Report template editor | Structured, section-based template definition. No free-form drag-and-drop page builder in MVP. | More predictable PDF output and easier validation. |
| Plan entitlements | Plan and price values are records, not hardcoded application constants. | Allows commercial changes without schema rewrites. |
| Payment provider | Provider code and provider reference fields; no generic payment-provider catalog table in MVP. | One initial provider can be integrated without premature abstraction. |
| Custom domains | Organization/branch hostnames live in `OrganizationDomain`; platform subdomain comes from the organization slug. | Keeps custom hostnames verified and globally unique. |
| Parent/guardian accounts | Deferred beyond the initial release. | Student portal is the first external academic portal. |

## Security and data-integrity rules

- Scope checks on UserAccount and Role enforce valid null/non-null combinations for platform, organization and branch scope.
- AccountRole trigger requires the account and role to have exactly matching scope identifiers.
- Branch-aware composite foreign keys prevent cross-branch parent references.
- Custom triggers ensure result-sheet, assessment, class, term, placement and teaching-assignment combinations are internally consistent.
- ResultSheetSubmission must reference exactly one assignment type matching the sheet's snapshotted entry mode.
- ResultReview cannot be written by the submission's author; Class Teacher review must be done by the assigned Class Teacher.
- StudentPromotionRecord requires a configured promotion term, source enrollment from that term's session, a different target session and the assigned Class Teacher as actor.
- ResultSheetVersion and ResultAuditLog reject updates and deletes.
- The application must still check authenticated permissions and execute multi-row workflows in transactions. Database triggers do not replace request authorization.

## Explicitly deferred decisions / review before production

1. Whether inter-branch student transfers need a shared identity or explicit transfer chain. Current MVP creates a new branch-owned record.
2. Whether schools need co-teaching / multiple simultaneous primary teachers for one class-subject-arm.
3. Whether Branch Head or another privileged administrator should have a promotion override. The current database trigger permits the assigned Class Teacher only; do not add an override without product-owner approval.
4. Branch approval permission assignments and final permission names must be aligned with the product's custom RBAC role configuration.
5. Whether result review should be mandatory for every Subject Teacher submission even if the branch approval mode is DIRECT_PUBLISH. Current workflow requires Class Teacher review in Subject Teacher mode; DIRECT_PUBLISH only removes the extra branch-approval stage.
6. Commercial amounts, trial duration, grace period, renewal, refund and cancellation policies remain configurable business decisions.
7. Custom-domain entitlement limits and branch-vs-organization domain routing policy.
8. Retention periods, export policy and legal record-retention requirements.
9. Production deployment provider, pooling strategy and backup retention schedule.

## Changes that must be treated as schema migrations

Any change to account scope, class/session relationships, student enrollment history, teacher assignment cardinality, result submission provenance, promotion provenance or subscription ownership affects database integrity. Such changes must be reviewed and introduced through a new versioned migration, not an ad-hoc production edit.

## Post-Stage 8 Specification Reconciliation (Working Spec v2.3–v2.4)

Stage 8 (`0001_init`, `0002_integrity`, `0003_workflow_guards`) was generated at Working Spec v1.9. Working Spec v2.3–v2.4 adds approved requirements and Stage 10 technical architecture that require a **Migration `0004_cumulative_annual_and_reconciliation`** at development bootstrap (do not mutate `0001`–`0003`):

1. **Standardized Cumulative & Annual Entry Statuses (Spec §48.6.1, §50.2):**
   - Expand `AssessmentEntryStatus` to `SCORED`, `ABSENT`, `MISSING`, `EXEMPTED`, `NOT_APPLICABLE` (migrating `EXCUSED` → `EXEMPTED`).
   - Add `subject_term_status` / unresolved-entry tracking on `StudentSubjectResult` so unresolved `ABSENT` or `MISSING` rows block finalization of affected subject cumulative and annual outputs while allowing provisional viewing.
2. **Branch Cumulative & Annual Configuration (Spec §49.4):**
   - Extend `BranchSettings` with `cumulativeVisibilityMode` (`AFTER_EACH_TERM_PUBLICATION` | `MANUAL_RELEASE` | `ANNUAL_ONLY`), `annualResultMode` (`REQUIRED` | `OPTIONAL`), and `allowSingleTermCumulative` (`BOOLEAN`, default `false`).
3. **Immutable Derived Result Outputs (Spec §48.10, §49.4, §50.1):**
   - Add append-only `CumulativeResultSnapshot` and `AnnualResult` / `AnnualResultSubject` models retaining exact source `ResultSheetVersion` IDs, `calculationPolicyVersion`, unrounded intermediate/final precision (`DECIMAL(10,4)`), 2dp display values, and immutability triggers matching `ResultSheetVersion`.
   - Extend `GeneratedReportCard` and `ReportCardGenerationBatch` with `reportScope` (`TERM` | `ANNUAL`) and a partial unique index for one active `PUBLISHED` annual report per `(studentEnrollmentId, academicSessionId)`.
4. **Precision & Grading Scale Boundary Rule (Spec §50.1):**
   - Retain full precision internally with zero intermediate rounding; display percentages rounded `HALF_UP` to 2 decimal places; evaluate `GradingScaleBand` using unrounded percentages via contiguous descending `minPercentage` matching (`0.00` to `100.00`) so decimal values cannot fall between gaps.
5. **Self-Review Routing & Reconciled Permission Keys (Spec §50.3, §51.1):**
   - When the same teacher holds both `ClassTeacherAssignment` and `TeachingAssignment` in `SUBJECT_TEACHER` mode, `trg_result_review_authority` blocks self-review; the service layer routes the submission directly to `UNDER_BRANCH_REVIEW` (`results.approve`) even if `approvalMode == DIRECT_PUBLISH`.
   - Align `prisma/seed/permissions.ts` during Slice 1 to add the missing `platform.*`, `billing_profile.*`, `invoices.view`, `domains.view`, `teaching-requests.submit`, `results.sync_roster`, `results.resolve_exception`, `results.annual.finalize`, `reports.activate-templates`, `reports.comments.manage`, `reports.revoke`, and `notifications.*` keys documented in Spec §51.1.
6. **In-App Notifications & Student Transfer Naming (Spec §49.3, §49.4, §52.2):**
   - Add `InAppNotification` (`in_app_notification`) table in PostgreSQL for user notification history (paired with async email dispatch in Stage 10's `Notifications` module).
   - Canonical `ResultSheetStatus` for reopened sheets is `REOPENED`.
   - Optional `previousAdmissionReference` (`VARCHAR(80)`) may be added to `Student` while keeping inter-branch transfers branch-owned in MVP.
