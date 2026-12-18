"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { CreditCard, FileText, Receipt } from "lucide-react";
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
import { useToast } from "@/components/ui/toast";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import { formatMinorCurrency, parseDecimalToMinor } from "@/lib/currency";
import type { OrgBillingOverviewDto } from "@/lib/org-types";

export default function OrganizationBillingPage() {
  const router = useRouter();
  const feedback = useToast();

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [billing, setBilling] = useState<OrgBillingOverviewDto | null>(null);
  const [selectedPeriodId, setSelectedPeriodId] = useState<string>("");
  const [loading, setLoading] = useState(true);

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [payAmountMajor, setPayAmountMajor] = useState("");
  const [payProvider, setPayProvider] = useState("MANUAL_BANK_TRANSFER");
  const [historyTab, setHistoryTab] = useState<"payments" | "invoices">("payments");

  const [selectedDocument, setSelectedDocument] = useState<
    OrgBillingOverviewDto["periods"][number]["documents"][number] | null
  >(null);
  const [submitting, setSubmitting] = useState(false);

  const loadBilling = useCallback(async () => {
    const billRes = await apiFetch<OrgBillingOverviewDto>("/api/v1/saas/org/billing").catch(
      () => null,
    );
    if (billRes) {
      setBilling(billRes);
      setSelectedPeriodId((prev) => prev || billRes.periods[0]?.id || "");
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

  const activePeriod =
    billing?.periods.find((p) => p.id === selectedPeriodId) ?? billing?.periods[0] ?? null;

  const docsPagination = usePagination(activePeriod?.documents ?? [], 10);
  const paymentsPagination = usePagination(activePeriod?.payments ?? [], 10);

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
        `Issued immutable billing invoice snapshot ${res.document.documentNumber}. Future enrollments generate incremental statement updates without rewriting this invoice.`,
      );
      await loadBilling();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to issue invoice");
    }
  };

  const handleInitiatePayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!activePeriod) return;
    setSubmitting(true);
    try {
      const amountMinor = parseDecimalToMinor(payAmountMajor);
      const res = await apiFetch<{
        payment: { paymentReference: string };
        initiation?: { instructions?: string };
      }>(`/api/v1/saas/org/billing/periods/${activePeriod.id}/payments/initiate`, {
        method: "POST",
        body: JSON.stringify({
          amountMinor,
          providerCode: payProvider,
        }),
      });
      setPayModalOpen(false);
      setPayAmountMajor("");
      setHistoryTab("payments");
      feedback.success(
        res.initiation?.instructions ??
          `Payment reference ${res.payment.paymentReference} created (PENDING verification).`,
      );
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

      <SectionCard
        title={
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold">Live Term Billing Statement</h2>
            {activePeriod && (
              <StatusBadge status={activePeriod.status}>{activePeriod.status}</StatusBadge>
            )}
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
                <select
                  value={activePeriod?.id ?? ""}
                  onChange={(e) => setSelectedPeriodId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular"
                >
                  {billing.periods.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.displayName} ({p.periodCode})
                    </option>
                  ))}
                </select>
                {activePeriod && (
                  <>
                    <SecondaryButton
                      type="button"
                      onClick={() => void handleIssueInvoiceSnapshot(activePeriod.id)}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Issue Invoice Snapshot</span>
                    </SecondaryButton>
                    {canManageSubscription && (
                      <PrimaryButton
                        type="button"
                        onClick={() => {
                          setPayAmountMajor(
                            (activePeriod.outstandingBalanceMinor / 100).toFixed(2),
                          );
                          setPayModalOpen(true);
                        }}
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>Initiate Payment</span>
                      </PrimaryButton>
                    )}
                  </>
                )}
              </div>
            ) : undefined
          }
        >
          {!activePeriod ? (
            <EmptyState
              icon={<Receipt className="w-5 h-5" />}
              title="No term billing charges yet"
              description="Term billing statements update live as students actively enroll in branch academic terms."
            />
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)]">
                  <p className="text-[11px] text-[var(--text-muted)]">Registered Students</p>
                  <p className="text-lg font-bold font-mono-tabular mt-0.5">
                    {activePeriod.registeredStudentsCount}
                  </p>
                </div>
                <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)]">
                  <p className="text-[11px] text-[var(--text-muted)]">Total Term Charges</p>
                  <p className="text-lg font-bold font-mono-tabular mt-0.5">
                    {formatMinorCurrency(
                      activePeriod.chargesTotalMinor,
                      activePeriod.currencyCode,
                    )}
                  </p>
                </div>
                <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)]">
                  <p className="text-[11px] text-[var(--text-muted)]">Payments &amp; Credits</p>
                  <p className="text-lg font-bold font-mono-tabular mt-0.5">
                    {formatMinorCurrency(
                      activePeriod.paymentsTotalMinor + activePeriod.creditsTotalMinor,
                      activePeriod.currencyCode,
                    )}
                  </p>
                </div>
                <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)]">
                  <p className="text-[11px] text-[var(--text-muted)]">Outstanding Balance</p>
                  <p className="text-lg font-bold font-mono-tabular mt-0.5">
                    {formatMinorCurrency(
                      activePeriod.outstandingBalanceMinor,
                      activePeriod.currencyCode,
                    )}
                  </p>
                </div>
              </div>

              {activePeriod.availableCreditMinor > 0 && (
                <div className="p-3 rounded-[var(--radius-md)] bg-[var(--status-success-bg)] text-[var(--status-success)] text-xs font-medium">
                  Available Account Credit on this period:{" "}
                  <span className="font-mono-tabular font-bold">
                    {formatMinorCurrency(
                      activePeriod.availableCreditMinor,
                      activePeriod.currencyCode,
                    )}
                  </span>
                </div>
              )}

              <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-[var(--radius-md)]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="px-4 py-2.5">Branch</th>
                      <th className="px-4 py-2.5">Academic Term</th>
                      <th className="px-4 py-2.5 text-right">Billed Students</th>
                      <th className="px-4 py-2.5 text-right">Active / Withdrawn</th>
                      <th className="px-4 py-2.5 text-right">Branch Charges</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {activePeriod.branchBreakdown.map((br) => (
                      <tr key={`${br.branchId}-${br.academicTermId}`}>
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
                          {formatMinorCurrency(br.chargesTotalMinor, activePeriod.currencyCode)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </SectionCard>

      {activePeriod && (
        <SectionCard
          title="Payments & Invoices"
          description="Track payment references and inspect historically immutable issued invoices for this term."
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
                Payment History ({activePeriod.payments.length})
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
                Issued Invoices ({activePeriod.documents.length})
              </button>
            </div>
          }
        >
          {historyTab === "payments" ? (
            <>
              {activePeriod.payments.length === 0 ? (
                <div className="p-5 text-xs text-[var(--text-muted)]">
                  No payments initiated or recorded for this billing period yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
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
                          <td className="px-4 py-2.5 font-mono-tabular font-semibold">
                            {pay.paymentReference}
                          </td>
                          <td className="px-4 py-2.5 font-mono-tabular text-[var(--text-muted)]">
                            {pay.providerCode}
                          </td>
                          <td className="px-4 py-2.5">
                            <StatusBadge status={pay.status}>{pay.status}</StatusBadge>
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
              {activePeriod.documents.length === 0 ? (
                <div className="p-5 text-xs text-[var(--text-muted)]">
                  No invoice snapshots or receipts issued for this period yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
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

      {/* Initiate Payment Modal */}
      <ModalDialog
        open={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        title="Initiate Billing Payment"
        subtitle="Creates a pending payment reference. Balances decrease only after verified settlement."
      >
        <form onSubmit={handleInitiatePayment} autoComplete="off" className="space-y-4">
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
              Amount ({activePeriod?.currencyCode ?? "NGN"})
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
