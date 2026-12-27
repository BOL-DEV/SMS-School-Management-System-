"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { AlertTriangle, CreditCard, FileText, Receipt, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  ModalDialog,
  PageHeader,
  PageLoadingState,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import {
  BillingTermToggleBar,
  CollapsibleLedgerSection,
} from "@/components/billing/collapsible-ledger";
import { useToast } from "@/components/ui/toast";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import { formatMinorCurrency, parseDecimalToMinor } from "@/lib/currency";
import type { OrgBillingOverviewDto } from "@/lib/org-types";

export default function OrganizationBillingPage() {
  const router = useRouter();
  const feedback = useToast();

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [billing, setBilling] = useState<OrgBillingOverviewDto | null>(null);
  const [selectedPeriodIds, setSelectedPeriodIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payPeriodId, setPayPeriodId] = useState("");
  const [payAmountMajor, setPayAmountMajor] = useState("");
  const [payProvider, setPayProvider] = useState("MANUAL_BANK_TRANSFER");
  const [historyTab, setHistoryTab] = useState<"payments" | "invoices">("payments");

  const [selectedDocument, setSelectedDocument] = useState<
    OrgBillingOverviewDto["periods"][number]["documents"][number] | null
  >(null);
  const [simCheckoutTarget, setSimCheckoutTarget] = useState<{
    reference: string;
    amountMinor: number;
    currencyCode: string;
    label: string;
  } | null>(null);
  const [creditReqTarget, setCreditReqTarget] = useState<{
    chargeId: string;
    studentName: string;
    admissionNumber: string;
    academicTermName: string;
    netAmountMinor: number;
    currencyCode: string;
    scoredSubjectsCount: number;
  } | null>(null);
  const [creditReqReason, setCreditReqReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadBilling = useCallback(async () => {
    const billRes = await apiFetch<OrgBillingOverviewDto>("/api/v1/saas/org/billing").catch(
      () => null,
    );
    if (billRes) {
      setBilling(billRes);
      if (billRes.availablePaymentProviders.some((p) => p.providerCode === "SIMULATED_CHECKOUT")) {
        setPayProvider((prev) =>
          prev === "MANUAL_BANK_TRANSFER" ? "SIMULATED_CHECKOUT" : prev,
        );
      }
      setSelectedPeriodIds((prev) => {
        const validPrev = prev.filter((id) => billRes.periods.some((p) => p.id === id));
        if (validPrev.length > 0) return validPrev;
        const unpaid = billRes.periods
          .filter((p) => p.outstandingBalanceMinor > 0)
          .map((p) => p.id);
        if (unpaid.length > 0) return unpaid;
        return billRes.periods[0]?.id ? [billRes.periods[0].id] : [];
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        if (res.account.scopeType === "ORGANIZATION") {
          await loadBilling();
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, loadBilling]);

  const selectedPeriods = useMemo(() => {
    if (!billing) return [];
    const set = new Set(selectedPeriodIds);
    return billing.periods.filter((p) => set.has(p.id));
  }, [billing, selectedPeriodIds]);

  const singleSelectedPeriod = selectedPeriods.length === 1 ? selectedPeriods[0] : null;

  const billingSummary = useMemo(() => {
    const currencyCode =
      selectedPeriods[0]?.currencyCode ??
      billing?.periods[0]?.currencyCode ??
      billing?.applicablePricing?.currencyCode ??
      "NGN";
    let registeredStudentsCount = 0;
    let chargesTotalMinor = 0;
    let paymentsAndCreditsMinor = 0;
    let outstandingBalanceMinor = 0;
    let availableCreditMinor = 0;
    for (const p of selectedPeriods) {
      registeredStudentsCount += p.registeredStudentsCount;
      chargesTotalMinor += p.chargesTotalMinor;
      paymentsAndCreditsMinor += p.paymentsTotalMinor + p.creditsTotalMinor;
      outstandingBalanceMinor += p.outstandingBalanceMinor;
      availableCreditMinor += p.availableCreditMinor;
    }
    return {
      currencyCode,
      registeredStudentsCount,
      chargesTotalMinor,
      paymentsAndCreditsMinor,
      outstandingBalanceMinor,
      availableCreditMinor,
    };
  }, [selectedPeriods, billing]);

  const combinedBreakdown = useMemo(
    () =>
      selectedPeriods.flatMap((p) =>
        p.branchBreakdown.map((br) => ({
          ...br,
          periodId: p.id,
          periodDisplayName: p.displayName,
          currencyCode: p.currencyCode,
        })),
      ),
    [selectedPeriods],
  );

  const combinedPayments = useMemo(
    () =>
      selectedPeriods
        .flatMap((p) => p.payments.map((pay) => ({ ...pay, periodDisplayName: p.displayName })))
        .sort((a, b) => b.initiatedAt.localeCompare(a.initiatedAt)),
    [selectedPeriods],
  );

  const combinedDocuments = useMemo(
    () =>
      selectedPeriods
        .flatMap((p) => p.documents.map((doc) => ({ ...doc, periodDisplayName: p.displayName })))
        .sort((a, b) => b.issuedAt.localeCompare(a.issuedAt)),
    [selectedPeriods],
  );

  const combinedLedgerEntries = useMemo(
    () =>
      selectedPeriods
        .flatMap((p) =>
          (p.ledgerEntries ?? []).map((le) => ({ ...le, periodDisplayName: p.displayName })),
        )
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    [selectedPeriods],
  );

  const docsPagination = usePagination(combinedDocuments, 10);
  const paymentsPagination = usePagination(combinedPayments, 10);

  const togglePeriodSelection = (periodId: string) => {
    setSelectedPeriodIds((prev) =>
      prev.includes(periodId) ? prev.filter((id) => id !== periodId) : [...prev, periodId],
    );
  };

  const selectAllPeriods = () => {
    if (!billing) return;
    setSelectedPeriodIds(billing.periods.map((p) => p.id));
  };

  const selectUnpaidPeriods = () => {
    if (!billing) return;
    const unpaid = billing.periods
      .filter((p) => p.outstandingBalanceMinor > 0)
      .map((p) => p.id);
    setSelectedPeriodIds(
      unpaid.length > 0 ? unpaid : billing.periods[0]?.id ? [billing.periods[0].id] : [],
    );
  };

  const handleIssueInvoiceSnapshot = async (periodId: string) => {
    try {
      const res = await apiFetch<{ document: { documentNumber: string } }>(
        `/api/v1/saas/org/billing/periods/${periodId}/invoices`,
        {
          method: "POST",
          body: JSON.stringify({ documentType: "INVOICE" }),
        },
      );
      setHistoryTab("invoices");
      feedback.success(
        `Issued billing invoice ${res.document.documentNumber}. Future enrollments will appear as incremental statement updates without altering this invoice.`,
      );
      await loadBilling();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to issue invoice");
    }
  };

  const unpaidPeriodsForPayment = useMemo(() => {
    const selectedUnpaid = selectedPeriods.filter((p) => p.outstandingBalanceMinor > 0);
    if (selectedUnpaid.length > 0) return selectedUnpaid;
    return (billing?.periods ?? []).filter((p) => p.outstandingBalanceMinor > 0);
  }, [selectedPeriods, billing]);

  const totalUnpaidForPaymentMinor = useMemo(
    () => unpaidPeriodsForPayment.reduce((sum, p) => sum + p.outstandingBalanceMinor, 0),
    [unpaidPeriodsForPayment],
  );

  const withdrawnCharges = useMemo(
    () =>
      selectedPeriods.flatMap((p) =>
        (p.charges ?? [])
          .filter((ch) => ch.enrollmentStatus === "WITHDRAWN")
          .map((ch) => ({
            ...ch,
            periodId: p.id,
            periodDisplayName: p.displayName,
          })),
      ),
    [selectedPeriods],
  );

  const creditRequestByChargeId = useMemo(() => {
    const map = new Map<
      string,
      NonNullable<OrgBillingOverviewDto["creditRequests"]>[number]
    >();
    for (const cr of billing?.creditRequests ?? []) {
      if (!map.has(cr.termEnrollmentChargeId)) {
        map.set(cr.termEnrollmentChargeId, cr);
      }
    }
    return map;
  }, [billing]);

  const handleInitiatePayment = async (e: FormEvent) => {
    e.preventDefault();
    const isAllOutstanding = payPeriodId === "ALL_OUTSTANDING";
    const targetPeriodId = isAllOutstanding
      ? undefined
      : payPeriodId || selectedPeriods[0]?.id;
    if (!isAllOutstanding && !targetPeriodId) return;
    setSubmitting(true);
    try {
      const amountMinor = parseDecimalToMinor(payAmountMajor);
      if (isAllOutstanding) {
        const res = await apiFetch<{
          groupReference: string;
          initiation?: { instructions?: string };
        }>("/api/v1/saas/org/billing/payments/initiate", {
          method: "POST",
          body: JSON.stringify({
            ...(unpaidPeriodsForPayment.length > 0
              ? { periodIds: unpaidPeriodsForPayment.map((p) => p.id) }
              : {}),
            amountMinor,
            providerCode: payProvider,
          }),
        });
        setPayModalOpen(false);
        setPayAmountMajor("");
        setHistoryTab("payments");
        if (payProvider === "SIMULATED_CHECKOUT") {
          setSimCheckoutTarget({
            reference: res.groupReference,
            amountMinor: Number(amountMinor),
            currencyCode: billingSummary.currencyCode,
            label: `All Outstanding Terms (${unpaidPeriodsForPayment.length})`,
          });
        } else {
          feedback.success(
            res.initiation?.instructions ??
              `Combined payment reference ${res.groupReference} created (PENDING verification).`,
          );
        }
      } else {
        const res = await apiFetch<{
          payment: { paymentReference: string };
          initiation?: { instructions?: string };
        }>(`/api/v1/saas/org/billing/periods/${targetPeriodId}/payments/initiate`, {
          method: "POST",
          body: JSON.stringify({
            amountMinor,
            providerCode: payProvider,
          }),
        });
        const periodLabel =
          billing?.periods.find((p) => p.id === targetPeriodId)?.displayName ?? "Selected Term";
        setPayModalOpen(false);
        setPayAmountMajor("");
        setHistoryTab("payments");
        if (payProvider === "SIMULATED_CHECKOUT") {
          setSimCheckoutTarget({
            reference: res.payment.paymentReference,
            amountMinor: Number(amountMinor),
            currencyCode: billingSummary.currencyCode,
            label: periodLabel,
          });
        } else {
          feedback.success(
            res.initiation?.instructions ??
              `Payment reference ${res.payment.paymentReference} created (PENDING verification).`,
          );
        }
      }
      await loadBilling();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Payment initiation failed",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteSimulatedCheckout = async (outcome: "SUCCEEDED" | "FAILED") => {
    if (!simCheckoutTarget) return;
    setSubmitting(true);
    try {
      await apiFetch("/api/v1/saas/webhooks/SIMULATED_CHECKOUT", {
        method: "POST",
        body: JSON.stringify({
          eventId: `sim-evt-${Date.now()}`,
          paymentReference: simCheckoutTarget.reference,
          outcome,
          ...(outcome === "FAILED"
            ? { failureReason: "Simulated checkout declined by test user" }
            : {}),
        }),
      });
      setSimCheckoutTarget(null);
      if (outcome === "SUCCEEDED") {
        feedback.success(
          "Payment simulated & settled successfully! Receipts issued and access restrictions lifted.",
        );
      } else {
        feedback.error("Simulated payment marked as FAILED.");
      }
      await loadBilling();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Simulated webhook failed",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitCreditRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!creditReqTarget) return;
    setSubmitting(true);
    try {
      await apiFetch("/api/v1/saas/org/billing/credit-requests", {
        method: "POST",
        body: JSON.stringify({
          termEnrollmentChargeId: creditReqTarget.chargeId,
          reason: creditReqReason.trim(),
        }),
      });
      setCreditReqTarget(null);
      setCreditReqReason("");
      feedback.success(
        "Withdrawal credit review submitted to Platform Administration.",
      );
      await loadBilling();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to submit credit request",
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AppShell activeNav="org-billing" account={account}>
        <PageLoadingState label="Loading Organization Billing..." cards={0} />
      </AppShell>
    );
  }

  if (account && account.scopeType !== "ORGANIZATION") {
    return (
      <AppShell activeNav="org-billing" account={account}>
        <SectionCard title="Organization Scope Required">
          <Link href={routePathForAccount(account)}>
            <PrimaryButton type="button">Go to Your Workspace</PrimaryButton>
          </Link>
        </SectionCard>
      </AppShell>
    );
  }

  const canManageSubscription = Boolean(account?.permissions.includes("subscription.manage"));

  return (
    <AppShell activeNav="org-billing" account={account}>
      <PageHeader
        breadcrumbs={[account?.organizationName ?? "Organization", "Billing"]}
        title="Billing"
        subtitle="Manage your organization's per-student term billing, branch breakdown, and payments."
        meta={
          <span className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-muted)]">
            Consolidated organization billing
          </span>
        }
      />

      {billing?.lifecycleState && billing.lifecycleState.state !== "OK" && (
        <div
          className={`rounded-[var(--radius-lg)] border p-4 flex flex-wrap items-center justify-between gap-3 text-xs ${
            billing.lifecycleState.state === "RESTRICTED"
              ? "border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] text-[var(--status-danger)]"
              : "border-[var(--status-warning)]/40 bg-[var(--status-warning-bg)] text-[var(--status-warning)]"
          }`}
        >
          <div className="flex items-start gap-3">
            {billing.lifecycleState.state === "RESTRICTED" ? (
              <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1">
              <p className="font-semibold text-sm">
                {billing.lifecycleState.state === "RESTRICTED"
                  ? "Overdue Billing Restriction Active"
                  : "Term Billing Grace Period Active (Result Viewing Locked)"}
              </p>
              <p>
                {billing.lifecycleState.state === "RESTRICTED"
                  ? `Restricted period(s): ${billing.lifecycleState.restrictedPeriodNames.join(", ") || "Active balance"}. Result downloads, student portals, new student admissions, and term/session activations are blocked until settled.`
                  : `Grace period(s): ${billing.lifecycleState.gracePeriodNames.join(", ") || "Active balance"}. Score entry and student management stay open, while result publishing, PDF downloads, and student result viewing are paused across branches until settled.`}
              </p>
            </div>
          </div>
          {canManageSubscription && unpaidPeriodsForPayment.length > 0 && (
            <PrimaryButton
              type="button"
              onClick={() => {
                setPayPeriodId("ALL_OUTSTANDING");
                setPayAmountMajor((totalUnpaidForPaymentMinor / 100).toFixed(2));
                setPayModalOpen(true);
              }}
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Settle Balance Now</span>
            </PrimaryButton>
          )}
        </div>
      )}

      <SectionCard
        title={
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold">Live Term Billing Statement</h2>
            {singleSelectedPeriod ? (
              <StatusBadge status={singleSelectedPeriod.status}>
                {singleSelectedPeriod.status}
              </StatusBadge>
            ) : selectedPeriods.length > 1 ? (
              <StatusBadge tone="info">{selectedPeriods.length} Terms Selected</StatusBadge>
            ) : null}
          </div>
        }
        description={
          billing?.applicablePricing
            ? `Applicable price: ${formatMinorCurrency(
                billing.applicablePricing.unitPriceMinor,
                billing.applicablePricing.currencyCode,
              )} per active term student`
            : "Platform pricing has not been activated yet"
        }
        actions={
          billing && billing.periods.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              <SecondaryButton
                type="button"
                disabled={!singleSelectedPeriod}
                disabledReason="Toggle a single term to issue its invoice snapshot."
                onClick={() =>
                  singleSelectedPeriod && void handleIssueInvoiceSnapshot(singleSelectedPeriod.id)
                }
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Issue Invoice Snapshot</span>
              </SecondaryButton>
              {canManageSubscription && (
                <PrimaryButton
                  type="button"
                  disabled={selectedPeriods.length === 0}
                  disabledReason="Select at least one billing term first."
                  onClick={() => {
                    if (unpaidPeriodsForPayment.length > 0) {
                      setPayPeriodId("ALL_OUTSTANDING");
                      setPayAmountMajor((totalUnpaidForPaymentMinor / 100).toFixed(2));
                      setPayModalOpen(true);
                      return;
                    }
                    const fallbackTarget = selectedPeriods[0] ?? billing.periods[0];
                    if (fallbackTarget) {
                      setPayPeriodId(fallbackTarget.id);
                      setPayAmountMajor((fallbackTarget.outstandingBalanceMinor / 100).toFixed(2));
                      setPayModalOpen(true);
                    }
                  }}
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Initiate Payment</span>
                </PrimaryButton>
              )}
            </div>
          ) : undefined
        }
      >
        {!billing || billing.periods.length === 0 ? (
          <EmptyState
            icon={<Receipt className="w-5 h-5" />}
            title="No term billing charges yet"
            description="Term billing statements update live as students actively enroll in branch academic terms."
          />
        ) : (
          <div className="space-y-4">
            <BillingTermToggleBar
              periods={billing.periods}
              selectedPeriodIds={selectedPeriodIds}
              onTogglePeriod={togglePeriodSelection}
              onSelectAll={selectAllPeriods}
              onSelectUnpaid={selectUnpaidPeriods}
            />

            {selectedPeriods.length === 0 ? (
              <div className="p-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40 text-xs text-[var(--text-muted)]">
                Select one or more terms above to calculate charges, credits, and total outstanding
                balance.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)]">
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {selectedPeriods.length > 1
                        ? "Billed Student-Terms"
                        : "Registered Students"}
                    </p>
                    <p className="text-lg font-bold font-mono-tabular mt-0.5">
                      {billingSummary.registeredStudentsCount}
                    </p>
                  </div>
                  <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)]">
                    <p className="text-[11px] text-[var(--text-muted)]">Total Charges</p>
                    <p className="text-lg font-bold font-mono-tabular mt-0.5">
                      {formatMinorCurrency(
                        billingSummary.chargesTotalMinor,
                        billingSummary.currencyCode,
                      )}
                    </p>
                  </div>
                  <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)]">
                    <p className="text-[11px] text-[var(--text-muted)]">Payments &amp; Credits</p>
                    <p className="text-lg font-bold font-mono-tabular mt-0.5">
                      {formatMinorCurrency(
                        billingSummary.paymentsAndCreditsMinor,
                        billingSummary.currencyCode,
                      )}
                    </p>
                  </div>
                  <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--brand-primary)]/40">
                    <p className="text-[11px] text-[var(--text-muted)]">Outstanding Balance</p>
                    <p className="text-lg font-bold font-mono-tabular mt-0.5 text-[var(--brand-primary)]">
                      {formatMinorCurrency(
                        billingSummary.outstandingBalanceMinor,
                        billingSummary.currencyCode,
                      )}
                    </p>
                  </div>
                </div>

                {billingSummary.availableCreditMinor > 0 && (
                  <div className="p-3 rounded-[var(--radius-md)] bg-[var(--status-success-bg)] text-[var(--status-success)] text-xs font-medium">
                    Available Account Credit across selected term(s):{" "}
                    <span className="font-mono-tabular font-bold">
                      {formatMinorCurrency(
                        billingSummary.availableCreditMinor,
                        billingSummary.currencyCode,
                      )}
                    </span>
                  </div>
                )}

                <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-[var(--radius-md)]">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-2.5">Period</th>
                        <th className="px-4 py-2.5">Branch</th>
                        <th className="px-4 py-2.5">Academic Term</th>
                        <th className="px-4 py-2.5 text-right">Billed Students</th>
                        <th className="px-4 py-2.5 text-right">Active / Withdrawn</th>
                        <th className="px-4 py-2.5 text-right">Branch Charges</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {combinedBreakdown.map((br) => (
                        <tr key={`${br.periodId}-${br.branchId}-${br.academicTermId}`}>
                          <td className="px-4 py-2.5 font-mono-tabular text-[var(--text-muted)]">
                            {br.periodDisplayName}
                          </td>
                          <td className="px-4 py-2.5 font-semibold">
                            {br.branchName} ({br.branchCode})
                          </td>
                          <td className="px-4 py-2.5">{br.academicTermName}</td>
                          <td className="px-4 py-2.5 text-right font-mono-tabular">
                            {br.billedStudentCount}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-tabular text-[var(--text-muted)]">
                            {br.activeEnrollmentCount} / {br.withdrawnEnrollmentCount}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold">
                            {formatMinorCurrency(br.chargesTotalMinor, br.currencyCode)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    {combinedBreakdown.length > 1 && (
                      <tfoot className="bg-[var(--bg-surface-container)]/60 border-t border-[var(--border-subtle)] font-bold">
                        <tr>
                          <td colSpan={3} className="px-4 py-2.5 uppercase text-[10px] tracking-wider text-[var(--text-muted)]">
                            Total ({selectedPeriods.length} selected terms)
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-tabular">
                            {billingSummary.registeredStudentsCount}
                          </td>
                          <td className="px-4 py-2.5" />
                          <td className="px-4 py-2.5 text-right font-mono-tabular">
                            {formatMinorCurrency(
                              billingSummary.chargesTotalMinor,
                              billingSummary.currencyCode,
                            )}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>

                <CollapsibleLedgerSection entries={combinedLedgerEntries} />
              </>
            )}
          </div>
        )}
      </SectionCard>

      {selectedPeriods.length > 0 && (
        <SectionCard
          title="Payments & Invoices"
          description="Track payment references and view issued invoices for the selected term(s)."
          noPadding
          actions={
            <div
              role="tablist"
              aria-label="Billing records tabs"
              className="inline-flex p-0.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] gap-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={historyTab === "payments"}
                onClick={() => setHistoryTab("payments")}
                className={`px-3 py-1 rounded-[var(--radius-sm)] text-xs font-semibold transition-colors ${
                  historyTab === "payments"
                    ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Payment History ({combinedPayments.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={historyTab === "invoices"}
                onClick={() => setHistoryTab("invoices")}
                className={`px-3 py-1 rounded-[var(--radius-sm)] text-xs font-semibold transition-colors ${
                  historyTab === "invoices"
                    ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
                    : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                }`}
              >
                Issued Invoices ({combinedDocuments.length})
              </button>
            </div>
          }
        >
          {historyTab === "payments" ? (
            <>
              {combinedPayments.length === 0 ? (
                <div className="p-5 text-xs text-[var(--text-muted)]">
                  No payments initiated or recorded for the selected term(s) yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-2.5">Period</th>
                        <th className="px-4 py-2.5">Reference</th>
                        <th className="px-4 py-2.5">Provider</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-4 py-2.5">Initiated / Evidence</th>
                        <th className="px-4 py-2.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {paymentsPagination.paginatedItems.map((pay) => (
                        <tr key={pay.id}>
                          <td className="px-4 py-2.5 text-[var(--text-muted)]">
                            {pay.periodDisplayName}
                          </td>
                          <td className="px-4 py-2.5 font-mono-tabular font-semibold">
                            {pay.paymentReference}
                          </td>
                          <td className="px-4 py-2.5 font-mono-tabular text-[var(--text-muted)]">
                            {pay.providerCode}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <StatusBadge status={pay.status}>{pay.status}</StatusBadge>
                              {pay.status === "PENDING" &&
                                pay.providerCode === "SIMULATED_CHECKOUT" &&
                                canManageSubscription && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSimCheckoutTarget({
                                        reference: pay.paymentReference,
                                        amountMinor: pay.amountMinor,
                                        currencyCode: pay.currencyCode,
                                        label: pay.periodDisplayName,
                                      })
                                    }
                                    className="px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] text-[10px] font-semibold hover:opacity-90"
                                  >
                                    Complete Checkout
                                  </button>
                                )}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 font-mono-tabular text-[var(--text-muted)]">
                            {pay.verifiedEvidenceReference ?? pay.initiatedAt.slice(0, 10)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold">
                            {formatMinorCurrency(pay.amountMinor, pay.currencyCode)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <TablePagination
                page={paymentsPagination.page}
                pageSize={paymentsPagination.pageSize}
                totalItems={paymentsPagination.totalItems}
                totalPages={paymentsPagination.totalPages}
                startItem={paymentsPagination.startItem}
                endItem={paymentsPagination.endItem}
                onPageChange={paymentsPagination.setPage}
                onPageSizeChange={paymentsPagination.setPageSize}
              />
            </>
          ) : (
            <>
              {combinedDocuments.length === 0 ? (
                <div className="p-5 text-xs text-[var(--text-muted)]">
                  No invoices or receipts issued for the selected term(s) yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-2.5">Period</th>
                        <th className="px-4 py-2.5">Document #</th>
                        <th className="px-4 py-2.5">Type</th>
                        <th className="px-4 py-2.5 text-right">Students</th>
                        <th className="px-4 py-2.5 text-right">Charges</th>
                        <th className="px-4 py-2.5 text-right">Balance Due</th>
                        <th className="px-4 py-2.5 text-right">View</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {docsPagination.paginatedItems.map((doc) => (
                        <tr key={doc.id}>
                          <td className="px-4 py-2.5 text-[var(--text-muted)]">
                            {doc.periodDisplayName}
                          </td>
                          <td className="px-4 py-2.5 font-mono-tabular font-semibold">
                            {doc.documentNumber}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status="ACTIVE">{doc.documentType}</StatusBadge>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-tabular">
                            {doc.studentCountSnapshot}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-tabular">
                            {formatMinorCurrency(doc.chargesTotalMinor, doc.currencyCode)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold">
                            {formatMinorCurrency(doc.balanceDueMinor, doc.currencyCode)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <SecondaryButton
                              type="button"
                              onClick={() => setSelectedDocument(doc)}
                              className="py-1 px-2 text-[11px]"
                            >
                              Inspect
                            </SecondaryButton>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <TablePagination
                page={docsPagination.page}
                pageSize={docsPagination.pageSize}
                totalItems={docsPagination.totalItems}
                totalPages={docsPagination.totalPages}
                startItem={docsPagination.startItem}
                endItem={docsPagination.endItem}
                onPageChange={docsPagination.setPage}
                onPageSizeChange={docsPagination.setPageSize}
              />
            </>
          )}
        </SectionCard>
      )}

      {(withdrawnCharges.length > 0 || (billing?.creditRequests?.length ?? 0) > 0) && (
        <SectionCard
          title="Withdrawn Student Charges & Credit Review"
          description="Withdrawn enrollments retain their term charge by default; submit a withdrawal credit request when a student left early with little or no recorded academic activity."
        >
          <div className="space-y-4">
            {withdrawnCharges.length > 0 && (
              <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-[var(--radius-md)]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="px-4 py-2.5">Student</th>
                      <th className="px-4 py-2.5">Branch / Term</th>
                      <th className="px-4 py-2.5">Recorded Scores</th>
                      <th className="px-4 py-2.5">Charge Status</th>
                      <th className="px-4 py-2.5 text-right">Amount</th>
                      <th className="px-4 py-2.5 text-right">Credit Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {withdrawnCharges.map((ch) => {
                      const existingReq = creditRequestByChargeId.get(ch.id);
                      const scoredCount = ch.scoredSubjectsCount ?? 0;
                      return (
                        <tr key={ch.id}>
                          <td className="px-4 py-2.5">
                            <div className="font-semibold">{ch.studentName}</div>
                            <div className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                              {ch.admissionNumber}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-[var(--text-muted)]">
                            {ch.branchName} · {ch.academicTermName}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge tone={scoredCount === 0 ? "success" : "warning"}>
                              {scoredCount} subject(s) scored
                            </StatusBadge>
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={ch.status}>{ch.status}</StatusBadge>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold">
                            {formatMinorCurrency(ch.netAmountMinor, ch.currencyCode)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            {ch.status === "CREDITED" ? (
                              <StatusBadge tone="success">Credited</StatusBadge>
                            ) : existingReq ? (
                              <StatusBadge status={existingReq.status}>
                                {existingReq.status}
                              </StatusBadge>
                            ) : canManageSubscription ? (
                              <SecondaryButton
                                type="button"
                                onClick={() => {
                                  setCreditReqTarget({
                                    chargeId: ch.id,
                                    studentName: ch.studentName,
                                    admissionNumber: ch.admissionNumber,
                                    academicTermName: `${ch.branchName} · ${ch.academicTermName}`,
                                    netAmountMinor: ch.netAmountMinor,
                                    currencyCode: ch.currencyCode,
                                    scoredSubjectsCount: scoredCount,
                                  });
                                  setCreditReqReason("");
                                }}
                                className="py-1 px-2.5 text-[11px]"
                              >
                                Request Credit Review
                              </SecondaryButton>
                            ) : (
                              <span className="text-[var(--text-muted)]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {billing?.creditRequests && billing.creditRequests.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold">Submitted Credit Requests</p>
                <div className="space-y-2 text-xs">
                  {billing.creditRequests.map((cr) => (
                    <div
                      key={cr.id}
                      className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <div className="font-semibold">
                          {cr.studentName} ({cr.admissionNumber}) · {cr.branchName} ·{" "}
                          {cr.academicTermName}
                        </div>
                        <div className="text-[var(--text-muted)]">
                          {cr.reason} · Proof: {cr.scoredSubjectsCount} scored,{" "}
                          {cr.publishedSubjectsCount} published
                        </div>
                        {cr.decisionNote && (
                          <div className="text-[var(--text-muted)]">
                            Platform note: {cr.decisionNote}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-tabular font-semibold">
                          {formatMinorCurrency(cr.requestedAmountMinor, cr.currencyCode)}
                        </span>
                        <StatusBadge status={cr.status}>{cr.status}</StatusBadge>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </SectionCard>
      )}

      {/* Initiate Payment Modal */}
      <ModalDialog
        open={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        title="Initiate Billing Payment"
        subtitle="Creates a pending payment reference. Balances decrease only after verified settlement."
      >
        <form onSubmit={handleInitiatePayment} autoComplete="off" className="space-y-4">
          {(unpaidPeriodsForPayment.length > 0 || selectedPeriods.length > 1) && (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold">Billing Term</label>
              <select
                value={payPeriodId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setPayPeriodId(nextId);
                  if (nextId === "ALL_OUTSTANDING") {
                    setPayAmountMajor((totalUnpaidForPaymentMinor / 100).toFixed(2));
                    return;
                  }
                  const matched =
                    selectedPeriods.find((p) => p.id === nextId) ??
                    billing?.periods.find((p) => p.id === nextId);
                  if (matched) {
                    setPayAmountMajor((matched.outstandingBalanceMinor / 100).toFixed(2));
                  }
                }}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                {unpaidPeriodsForPayment.length > 0 && (
                  <option value="ALL_OUTSTANDING">
                    All Outstanding Terms ({unpaidPeriodsForPayment.length}) — Total:{" "}
                    {formatMinorCurrency(
                      totalUnpaidForPaymentMinor,
                      billingSummary.currencyCode,
                    )}
                  </option>
                )}
                {(selectedPeriods.length > 0 ? selectedPeriods : billing?.periods ?? []).map(
                  (p) => (
                    <option key={p.id} value={p.id}>
                      {p.displayName} — Outstanding:{" "}
                      {formatMinorCurrency(p.outstandingBalanceMinor, p.currencyCode)}
                    </option>
                  ),
                )}
              </select>
              {payPeriodId === "ALL_OUTSTANDING" && unpaidPeriodsForPayment.length > 1 && (
                <div className="p-2.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)]/60 border border-[var(--border-subtle)] space-y-1 text-[11px]">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Combined settlement breakdown ({unpaidPeriodsForPayment.length} terms):
                  </p>
                  {unpaidPeriodsForPayment.map((p) => (
                    <div key={p.id} className="flex justify-between text-[var(--text-muted)]">
                      <span>{p.displayName}</span>
                      <span className="font-mono-tabular">
                        {formatMinorCurrency(p.outstandingBalanceMinor, p.currencyCode)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="space-y-1">
            <label className="text-xs font-semibold">Payment Method</label>
            <select
              value={payProvider}
              onChange={(e) => setPayProvider(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              {billing?.availablePaymentProviders.map((prov) => (
                <option
                  key={prov.providerCode}
                  value={prov.providerCode}
                  disabled={!prov.onlineCheckoutSupported && prov.providerCode === "UNSELECTED"}
                >
                  {prov.displayName}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">
              Amount ({billingSummary.currencyCode})
            </label>
            <input
              type="text"
              required
              value={payAmountMajor}
              onChange={(e) => setPayAmountMajor(e.target.value)}
              placeholder="Enter payment amount"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setPayModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submitting || !payProvider || !payAmountMajor.trim()}
            >
              {submitting ? "Submitting..." : "Create Payment Reference"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Simulated Online Checkout Modal */}
      <ModalDialog
        open={Boolean(simCheckoutTarget)}
        onClose={() => setSimCheckoutTarget(null)}
        title="Simulated Online Payment Gateway"
        subtitle="Test sandbox checkout for instant settlement or decline simulation."
      >
        {simCheckoutTarget && (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Scope</span>
                <span className="font-semibold">{simCheckoutTarget.label}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Reference</span>
                <span className="font-mono-tabular font-semibold">
                  {simCheckoutTarget.reference}
                </span>
              </div>
              <div className="flex justify-between pt-1 border-t border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)]">Amount Due</span>
                <span className="font-mono-tabular font-bold text-sm text-[var(--brand-primary)]">
                  {formatMinorCurrency(
                    simCheckoutTarget.amountMinor,
                    simCheckoutTarget.currencyCode,
                  )}
                </span>
              </div>
            </div>
            <p className="text-[var(--text-muted)]">
              Clicking <strong>Simulate Payment Success</strong> dispatches the verified{" "}
              <code>SIMULATED_CHECKOUT</code> webhook, settles the invoice(s), issues receipts, and
              lifts any active grace or overdue restrictions.
            </p>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <SecondaryButton
                type="button"
                disabled={submitting}
                onClick={() => void handleCompleteSimulatedCheckout("FAILED")}
              >
                Simulate Payment Failure
              </SecondaryButton>
              <PrimaryButton
                type="button"
                disabled={submitting}
                onClick={() => void handleCompleteSimulatedCheckout("SUCCEEDED")}
              >
                {submitting ? "Processing..." : "Simulate Payment Success"}
              </PrimaryButton>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Withdrawal Credit Request Modal */}
      <ModalDialog
        open={Boolean(creditReqTarget)}
        onClose={() => setCreditReqTarget(null)}
        title="Request Withdrawal Credit Review"
        subtitle={
          creditReqTarget
            ? `${creditReqTarget.studentName} (${creditReqTarget.admissionNumber}) · ${creditReqTarget.academicTermName}`
            : undefined
        }
      >
        {creditReqTarget && (
          <form onSubmit={handleSubmitCreditRequest} className="space-y-4 text-xs">
            <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Charge Amount</span>
                <span className="font-mono-tabular font-semibold">
                  {formatMinorCurrency(
                    creditReqTarget.netAmountMinor,
                    creditReqTarget.currencyCode,
                  )}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Recorded Subject Scores</span>
                <span className="font-semibold">
                  {creditReqTarget.scoredSubjectsCount} subject(s)
                </span>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Withdrawal / Credit Justification</label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={creditReqReason}
                onChange={(e) => setCreditReqReason(e.target.value)}
                placeholder="Explain why this withdrawn student should receive a billing credit (e.g. transferred out in week 2 before assessments)."
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <SecondaryButton type="button" onClick={() => setCreditReqTarget(null)}>
                Cancel
              </SecondaryButton>
              <PrimaryButton
                type="submit"
                disabled={submitting || creditReqReason.trim().length < 5}
              >
                {submitting ? "Submitting..." : "Submit Request"}
              </PrimaryButton>
            </div>
          </form>
        )}
      </ModalDialog>

      {/* Immutable Document Viewer Modal */}
      <ModalDialog
        open={Boolean(selectedDocument)}
        onClose={() => setSelectedDocument(null)}
        title={
          selectedDocument
            ? `${selectedDocument.documentType} · ${selectedDocument.documentNumber}`
            : "Billing Document"
        }
        subtitle={
          selectedDocument ? `Issued: ${selectedDocument.issuedAt.slice(0, 10)}` : undefined
        }
        maxWidth="max-w-2xl"
      >
        {selectedDocument && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)]">
              <div>
                <p className="text-[var(--text-muted)]">Students Snapshot</p>
                <p className="font-mono-tabular font-bold text-sm">
                  {selectedDocument.studentCountSnapshot}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">Charges Snapshot</p>
                <p className="font-mono-tabular font-bold text-sm">
                  {formatMinorCurrency(
                    selectedDocument.chargesTotalMinor,
                    selectedDocument.currencyCode,
                  )}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">Payments Snapshot</p>
                <p className="font-mono-tabular font-bold text-sm">
                  {formatMinorCurrency(
                    selectedDocument.paymentsTotalMinor,
                    selectedDocument.currencyCode,
                  )}
                </p>
              </div>
              <div>
                <p className="text-[var(--text-muted)]">Balance Due</p>
                <p className="font-mono-tabular font-bold text-sm">
                  {formatMinorCurrency(
                    selectedDocument.balanceDueMinor,
                    selectedDocument.currencyCode,
                  )}
                </p>
              </div>
            </div>
            <pre className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] font-mono-tabular overflow-x-auto max-h-72">
              {JSON.stringify(selectedDocument.snapshotJson, null, 2)}
            </pre>
            <div className="flex justify-end gap-2">
              <SecondaryButton type="button" onClick={() => window.print()}>
                Print Statement
              </SecondaryButton>
              <PrimaryButton type="button" onClick={() => setSelectedDocument(null)}>
                Close
              </PrimaryButton>
            </div>
          </div>
        )}
      </ModalDialog>
    </AppShell>
  );
}
