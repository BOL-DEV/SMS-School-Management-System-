"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { ArrowRight, BadgePercent, CreditCard, FileText, Search, Tag } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  InlineLoadingState,
  KpiCard,
  PageHeader,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";
import { formatMinorCurrency, parseDecimalToMinor } from "@/lib/currency";
import type {
  PlatformOrgBillingSummary,
  PlatformPricingOverviewDto,
  PlatformRevenueDetailsDto,
} from "@/lib/platform-types";

type BillingTab = "organizations" | "payments" | "documents";

export default function PlatformBillingRevenuePage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [pricingOverview, setPricingOverview] = useState<PlatformPricingOverviewDto | null>(null);
  const [billingRows, setBillingRows] = useState<PlatformOrgBillingSummary[]>([]);
  const [revenueDetails, setRevenueDetails] = useState<PlatformRevenueDetailsDto | null>(null);

  const [activeTab, setActiveTab] = useState<BillingTab>("organizations");
  const [search, setSearch] = useState("");
  const [unpaidOnly, setUnpaidOnly] = useState(false);

  // Filters for Payments & Documents
  const [filterOrgId, setFilterOrgId] = useState("");
  const [filterStatus, setFilterStatus] = useState("ALL");
  const [filterTerm, setFilterTerm] = useState("");
  const [filterFrom, setFilterFrom] = useState("");
  const [filterTo, setFilterTo] = useState("");

  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  // Single-mode NGN standard pricing form
  const [stdAmountMajor, setStdAmountMajor] = useState("");
  const [stdNotes, setStdNotes] = useState("");

  const loadBilling = useCallback(async () => {
    const params = new URLSearchParams();
    if (filterOrgId) params.set("organizationId", filterOrgId);
    if (filterStatus !== "ALL") params.set("paymentStatus", filterStatus);
    if (filterTerm.trim()) params.set("term", filterTerm.trim());
    if (filterFrom) params.set("from", filterFrom);
    if (filterTo) params.set("to", filterTo);

    const [pricingRes, orgBillingRes, revRes] = await Promise.all([
      apiFetch<PlatformPricingOverviewDto>("/api/v1/saas/platform/pricing"),
      apiFetch<{ organizations: PlatformOrgBillingSummary[] }>(
        "/api/v1/saas/platform/organizations-billing",
      ),
      apiFetch<PlatformRevenueDetailsDto>(
        `/api/v1/saas/platform/revenue-details?${params.toString()}`,
      ),
    ]);
    setPricingOverview(pricingRes);
    setBillingRows(orgBillingRes.organizations);
    setRevenueDetails(revRes);
  }, [filterOrgId, filterStatus, filterTerm, filterFrom, filterTo]);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        if (res.account.scopeType !== "PLATFORM") {
          router.replace(routePathForAccount(res.account));
          return;
        }
        setAccount(res.account);
        await loadBilling();
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(err instanceof ApiClientError ? err.message : "Failed to load billing & revenue");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadBilling, router]);

  const handleSaveStandardRate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const unitAmountMinor = parseDecimalToMinor(stdAmountMajor);
      await apiFetch("/api/v1/saas/platform/pricing/standard", {
        method: "POST",
        body: JSON.stringify({
          currencyCode: "NGN",
          unitAmountMinor,
          notes: stdNotes || undefined,
        }),
      });
      setStdAmountMajor("");
      setStdNotes("");
      setNotice(
        `Standard per-student term rate updated to ${formatMinorCurrency(unitAmountMinor, "NGN")}.`,
      );
      await loadBilling();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update standard rate");
    }
  };

  const activeStandardRate = pricingOverview?.standardRates.find((r) => r.status === "ACTIVE");
  const activeAgreements =
    pricingOverview?.agreements.filter((a) => a.status === "ACTIVE") ?? [];
  const totalChargesMinor = billingRows.reduce((sum, r) => sum + r.totalChargesMinor, 0);
  const totalOutstandingMinor = billingRows.reduce(
    (sum, r) => sum + r.outstandingBalanceMinor,
    0,
  );
  const totalPaymentsMinor = billingRows.reduce((sum, r) => sum + r.totalPaymentsMinor, 0);

  const filteredBillingRows = billingRows.filter((row) => {
    if (unpaidOnly && row.outstandingBalanceMinor <= 0) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return row.name.toLowerCase().includes(q) || row.slug.toLowerCase().includes(q);
  });

  const billingPagination = usePagination(filteredBillingRows, 10);
  const paymentsPagination = usePagination(revenueDetails?.payments ?? [], 10);
  const documentsPagination = usePagination(revenueDetails?.documents ?? [], 10);

  return (
    <AppShell activeNav="platform-billing" account={account}>
      <PageHeader
        title="Billing & Revenue"
        subtitle="Platform-wide revenue totals, consolidated organization balances, recent payments, issued invoices/receipts, and standard term rate."
      />

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Revenue Billed"
          value={formatMinorCurrency(totalChargesMinor, "NGN")}
          subtext={`Active standard rate: ${
            activeStandardRate
              ? formatMinorCurrency(activeStandardRate.unitAmountMinor, "NGN")
              : "Unconfigured"
          }`}
          icon={<Tag className="w-4 h-4" />}
        />
        <KpiCard
          label="Payments Received"
          value={formatMinorCurrency(totalPaymentsMinor, "NGN")}
          subtext="Verified settlement receipts"
          icon={<CreditCard className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Outstanding Balances"
          value={formatMinorCurrency(totalOutstandingMinor, "NGN")}
          subtext={`${billingRows.filter((r) => r.outstandingBalanceMinor > 0).length} organization(s) unpaid`}
          icon={<FileText className="w-4 h-4" />}
          tone={totalOutstandingMinor > 0 ? "warning" : "success"}
        />
        <KpiCard
          label="Private Rate Contracts"
          value={activeAgreements.length}
          subtext="Organization-specific pricing overrides"
          icon={<BadgePercent className="w-4 h-4" />}
          tone="info"
        />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <SectionCard
          title="Configure Standard Term Price"
          description="Applies to future enrollments without altering historical charges."
          actions={
            activeStandardRate ? (
              <StatusBadge status="ACTIVE">ACTIVE</StatusBadge>
            ) : (
              <StatusBadge tone="warning">UNSET</StatusBadge>
            )
          }
          className="lg:col-span-4"
        >
          <div className="space-y-4">
            <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 space-y-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Current Active Standard Price
              </div>
              <div className="text-2xl font-bold font-mono-tabular text-[var(--brand-primary)]">
                {activeStandardRate
                  ? formatMinorCurrency(
                      activeStandardRate.unitAmountMinor,
                      activeStandardRate.currencyCode,
                    )
                  : "Unconfigured"}
                <span className="text-xs font-normal text-[var(--text-muted)] ml-1.5">
                  / student · term
                </span>
              </div>
              {activeStandardRate && (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Effective {activeStandardRate.effectiveFrom.slice(0, 10)}
                  {activeStandardRate.notes ? ` · ${activeStandardRate.notes}` : ""}
                </p>
              )}
            </div>

            <form onSubmit={handleSaveStandardRate} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">New Price Per Student / Term (₦)</label>
                <input
                  type="text"
                  required
                  value={stdAmountMajor}
                  onChange={(e) => setStdAmountMajor(e.target.value)}
                  placeholder={
                    activeStandardRate
                      ? `Current: ${(activeStandardRate.unitAmountMinor / 100).toFixed(2)}`
                      : "Enter unit amount"
                  }
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Audit Notes (Optional)</label>
                <input
                  type="text"
                  value={stdNotes}
                  onChange={(e) => setStdNotes(e.target.value)}
                  placeholder="Pricing effective notice or justification"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              <PrimaryButton type="submit" disabled={!stdAmountMajor.trim()} className="w-full">
                Publish Standard Rate
              </PrimaryButton>
            </form>
          </div>
        </SectionCard>

        <div className="lg:col-span-8 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: "organizations", label: `Organizations (${filteredBillingRows.length})` },
                  { id: "payments", label: `Payments (${revenueDetails?.payments.length ?? 0})` },
                  {
                    id: "documents",
                    label: `Invoices & Receipts (${revenueDetails?.documents.length ?? 0})`,
                  },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-1.5 rounded-[var(--radius-md)] text-xs font-semibold transition-colors ${
                    activeTab === tab.id
                      ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
                      : "bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {activeTab === "organizations" && (
            <SectionCard
              title={`Consolidated Organization Billing (${filteredBillingRows.length})`}
              description="Open any organization to verify bank transfers, issue credits, or set a private rate."
              noPadding
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 text-xs">
                    <input
                      type="checkbox"
                      checked={unpaidOnly}
                      onChange={(e) => setUnpaidOnly(e.target.checked)}
                    />
                    <span>Unpaid only</span>
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search organization..."
                      className="pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs w-48"
                    />
                  </div>
                </div>
              }
            >
              {loading ? (
                <InlineLoadingState label="Loading billing records..." />
              ) : filteredBillingRows.length === 0 ? (
                <EmptyState
                  icon={<CreditCard className="w-5 h-5" />}
                  title="No matching billing records"
                  description="Consolidated billing accounts appear as organizations enroll students in active terms."
                />
              ) : (
                <>
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Organization</th>
                        <th className="px-3 py-3 text-right hidden sm:table-cell">Charges</th>
                        <th className="px-3 py-3 text-right hidden md:table-cell">Payments</th>
                        <th className="px-3 py-3 text-right">Outstanding</th>
                        <th className="px-5 py-3 text-right">Manage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {billingPagination.paginatedItems.map((row) => (
                        <tr
                          key={row.organizationId}
                          className="hover:bg-[var(--bg-surface-container)]/40"
                        >
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2">
                              <Link
                                href={`/platform/organizations/${row.slug}`}
                                className="font-semibold hover:underline"
                              >
                                {row.name}
                              </Link>
                              {row.hasPrivateAgreement && (
                                <StatusBadge tone="info">Private Rate</StatusBadge>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-3.5 text-right font-mono-tabular hidden sm:table-cell">
                            {formatMinorCurrency(row.totalChargesMinor)}
                          </td>
                          <td className="px-3 py-3.5 text-right font-mono-tabular hidden md:table-cell">
                            {formatMinorCurrency(row.totalPaymentsMinor)}
                          </td>
                          <td className="px-3 py-3.5 text-right font-mono-tabular font-bold">
                            {formatMinorCurrency(row.outstandingBalanceMinor)}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <Link href={`/platform/organizations/${row.slug}?tab=billing`}>
                              <SecondaryButton type="button" className="py-1 px-2.5 text-[11px]">
                                <span>Manage Billing</span>
                                <ArrowRight className="w-3 h-3" />
                              </SecondaryButton>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <TablePagination
                    page={billingPagination.page}
                    pageSize={billingPagination.pageSize}
                    totalItems={billingPagination.totalItems}
                    totalPages={billingPagination.totalPages}
                    startItem={billingPagination.startItem}
                    endItem={billingPagination.endItem}
                    onPageChange={billingPagination.setPage}
                    onPageSizeChange={billingPagination.setPageSize}
                  />
                </>
              )}
            </SectionCard>
          )}

          {activeTab !== "organizations" && (
            <SectionCard
              title="Filter Payments & Billing Documents"
              description="Filter across organization, academic term, payment status, and date range."
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-2.5 text-xs">
                <select
                  value={filterOrgId}
                  onChange={(e) => setFilterOrgId(e.target.value)}
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                >
                  <option value="">All Organizations</option>
                  {billingRows.map((o) => (
                    <option key={o.organizationId} value={o.organizationId}>
                      {o.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={filterTerm}
                  onChange={(e) => setFilterTerm(e.target.value)}
                  placeholder="Academic term..."
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                />
                {activeTab === "payments" && (
                  <select
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  >
                    <option value="ALL">All Payment Statuses</option>
                    <option value="PENDING">PENDING</option>
                    <option value="SUCCESS">SUCCESS</option>
                    <option value="FAILED">FAILED</option>
                  </select>
                )}
                <input
                  type="date"
                  value={filterFrom}
                  onChange={(e) => setFilterFrom(e.target.value)}
                  aria-label="Start date"
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                />
                <input
                  type="date"
                  value={filterTo}
                  onChange={(e) => setFilterTo(e.target.value)}
                  aria-label="End date"
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                />
              </div>
            </SectionCard>
          )}

          {activeTab === "payments" && (
            <SectionCard title="Platform Payment Records" noPadding>
              {paymentsPagination.totalItems === 0 ? (
                <EmptyState
                  icon={<CreditCard className="w-5 h-5" />}
                  title="No payments match current filters"
                  description="Initiated and verified payments across organizations appear here."
                />
              ) : (
                <>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-3">Reference</th>
                        <th className="px-4 py-3">Organization / Term</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-4 py-3 text-right">Workspace</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {paymentsPagination.paginatedItems.map((p) => (
                        <tr key={p.id}>
                          <td className="px-4 py-3">
                            <p className="font-mono-tabular font-semibold">{p.paymentReference}</p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {p.initiatedAt.slice(0, 10)} · {p.providerCode}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold">{p.organization.name}</p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {p.billingPeriod.displayName}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={p.status}>{p.status}</StatusBadge>
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular font-semibold">
                            {formatMinorCurrency(p.amountMinor, p.currencyCode)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Link
                              href={`/platform/organizations/${p.organization.slug}?tab=billing`}
                            >
                              <SecondaryButton type="button" className="py-1 px-2 text-[11px]">
                                Open
                              </SecondaryButton>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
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
              )}
            </SectionCard>
          )}

          {activeTab === "documents" && (
            <SectionCard title="Issued Invoices & Verified Receipts" noPadding>
              {documentsPagination.totalItems === 0 ? (
                <EmptyState
                  icon={<FileText className="w-5 h-5" />}
                  title="No billing documents match filters"
                  description="Issued invoices and payment receipts appear here."
                />
              ) : (
                <>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-3">Document #</th>
                        <th className="px-4 py-3">Organization / Term</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3 text-right">Balance Due</th>
                        <th className="px-4 py-3 text-right">Open</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {documentsPagination.paginatedItems.map((d) => (
                        <tr key={d.id}>
                          <td className="px-4 py-3">
                            <p className="font-mono-tabular font-semibold">{d.documentNumber}</p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {d.issuedAt.slice(0, 10)} · {d.studentCountSnapshot} student(s)
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-semibold">{d.organization.name}</p>
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {d.billingPeriod.displayName}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status="ACTIVE">{d.documentType}</StatusBadge>
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular font-semibold">
                            {formatMinorCurrency(d.balanceDueMinor, d.currencyCode)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Link
                              href={`/platform/organizations/${d.organization.slug}?tab=billing`}
                            >
                              <SecondaryButton type="button" className="py-1 px-2 text-[11px]">
                                Billing
                              </SecondaryButton>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <TablePagination
                    page={documentsPagination.page}
                    pageSize={documentsPagination.pageSize}
                    totalItems={documentsPagination.totalItems}
                    totalPages={documentsPagination.totalPages}
                    startItem={documentsPagination.startItem}
                    endItem={documentsPagination.endItem}
                    onPageChange={documentsPagination.setPage}
                    onPageSizeChange={documentsPagination.setPageSize}
                  />
                </>
              )}
            </SectionCard>
          )}
        </div>
      </div>
    </AppShell>
  );
}
