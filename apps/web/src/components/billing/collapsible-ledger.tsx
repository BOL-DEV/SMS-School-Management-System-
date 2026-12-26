"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import {
  SecondaryButton,
  StatusBadge,
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import { formatMinorCurrency } from "@/lib/currency";

export interface BillingLedgerRowItem {
  id: string;
  entryType: string;
  amountMinor: number;
  currencyCode: string;
  description: string;
  sourceReference: string;
  branchName?: string | null;
  academicTermName?: string | null;
  studentName?: string | null;
  admissionNumber?: string | null;
  occurredAt: string;
  periodDisplayName?: string;
}

export interface BillingPeriodToggleOption {
  id: string;
  displayName: string;
  periodCode: string;
  currencyCode: string;
  status: string;
  outstandingBalanceMinor: number;
  chargesTotalMinor: number;
}

export function formatLedgerType(entryType: string): {
  label: string;
  tone: "info" | "success" | "warning" | "error" | "neutral";
} {
  switch (entryType) {
    case "ENROLLMENT_CHARGE":
      return { label: "Enrollment Charge", tone: "neutral" };
    case "ADDITIONAL_ENROLLMENT_CHARGE":
      return { label: "Additional Charge", tone: "info" };
    case "PAYMENT_RECEIVED":
      return { label: "Payment", tone: "success" };
    case "BILLING_CREDIT":
    case "CREDIT_APPLIED":
      return { label: "Credit", tone: "info" };
    case "PAYMENT_REVERSAL":
    case "REFUND":
      return { label: entryType === "REFUND" ? "Refund" : "Reversal", tone: "warning" };
    default:
      return { label: entryType.replace(/_/g, " "), tone: "neutral" };
  }
}

export function CollapsibleLedgerSection({
  entries,
  defaultExpanded = false,
  title = "Financial Ledger",
}: {
  entries: BillingLedgerRowItem[];
  defaultExpanded?: boolean;
  title?: string;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((le) => {
      const hay = [
        le.studentName ?? "",
        le.admissionNumber ?? "",
        le.branchName ?? "",
        le.academicTermName ?? "",
        le.periodDisplayName ?? "",
        le.description,
        le.entryType,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [entries, search]);

  const pager = usePagination(filtered, 10);

  if (entries.length === 0) return null;

  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/30">
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)] hover:text-[var(--brand-primary)] transition-colors"
        >
          {expanded ? (
            <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" />
          ) : (
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
          )}
          <span>
            {title} ({entries.length})
          </span>
          <span className="text-[11px] font-normal text-[var(--text-muted)]">
            {expanded ? "Click to collapse" : "Click to expand student-by-student charges & payments"}
          </span>
        </button>

        {expanded && (
          <div className="relative w-60">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student, adm #, branch..."
              className="w-full pl-8 pr-3 py-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
            />
          </div>
        )}
      </div>

      {expanded && (
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          {filtered.length === 0 ? (
            <div className="p-4 text-xs text-[var(--text-muted)]">
              No ledger entries match &ldquo;{search}&rdquo;.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="px-4 py-2">Date</th>
                      <th className="px-4 py-2">Type</th>
                      <th className="px-4 py-2">Student / Details</th>
                      <th className="px-4 py-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {pager.paginatedItems.map((le) => {
                      const typeMeta = formatLedgerType(le.entryType);
                      const branchTermLabel = [le.branchName, le.academicTermName]
                        .filter(Boolean)
                        .join(" · ");
                      return (
                        <tr key={le.id} className="hover:bg-[var(--bg-surface-container)]/40">
                          <td className="px-4 py-2.5 font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                            {le.occurredAt.slice(0, 10)}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <StatusBadge tone={typeMeta.tone}>{typeMeta.label}</StatusBadge>
                          </td>
                          <td className="px-4 py-2.5">
                            {le.studentName ? (
                              <div>
                                <p className="font-semibold text-[var(--text-primary)]">
                                  {le.studentName}
                                  {le.admissionNumber && (
                                    <span className="ml-1.5 font-mono-tabular text-[11px] font-normal text-[var(--text-muted)]">
                                      ({le.admissionNumber})
                                    </span>
                                  )}
                                </p>
                                <p className="text-[11px] text-[var(--text-muted)]">
                                  {branchTermLabel || le.description}
                                </p>
                              </div>
                            ) : (
                              <div>
                                <p className="font-medium text-[var(--text-primary)]">
                                  {le.description}
                                </p>
                                {branchTermLabel && (
                                  <p className="text-[11px] text-[var(--text-muted)]">
                                    {branchTermLabel}
                                  </p>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold whitespace-nowrap">
                            {formatMinorCurrency(le.amountMinor, le.currencyCode)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <TablePagination
                page={pager.page}
                pageSize={pager.pageSize}
                totalItems={pager.totalItems}
                totalPages={pager.totalPages}
                startItem={pager.startItem}
                endItem={pager.endItem}
                onPageChange={pager.setPage}
                onPageSizeChange={pager.setPageSize}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function BillingTermToggleBar({
  periods,
  selectedPeriodIds,
  onTogglePeriod,
  onSelectAll,
  onSelectUnpaid,
}: {
  periods: BillingPeriodToggleOption[];
  selectedPeriodIds: string[];
  onTogglePeriod: (periodId: string) => void;
  onSelectAll: () => void;
  onSelectUnpaid: () => void;
}) {
  if (periods.length === 0) return null;

  const hasUnpaid = periods.some((p) => p.outstandingBalanceMinor > 0);
  const allSelected = selectedPeriodIds.length === periods.length;

  return (
    <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-[var(--text-primary)]">
          Toggle Terms to Calculate Total Outstanding
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {hasUnpaid && (
            <SecondaryButton
              type="button"
              onClick={onSelectUnpaid}
              className="py-1 px-2.5 text-[11px]"
            >
              Unpaid Only
            </SecondaryButton>
          )}
          <SecondaryButton
            type="button"
            onClick={onSelectAll}
            className="py-1 px-2.5 text-[11px]"
          >
            {allSelected ? `All Selected (${periods.length})` : `Select All (${periods.length})`}
          </SecondaryButton>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {periods.map((p) => {
          const checked = selectedPeriodIds.includes(p.id);
          return (
            <label
              key={p.id}
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-[var(--radius-md)] border text-xs cursor-pointer transition-colors ${
                checked
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/12 text-[var(--text-primary)] font-semibold"
                  : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]"
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => onTogglePeriod(p.id)}
              />
              <span>{p.displayName}</span>
              <span
                className={`font-mono-tabular text-[11px] px-1.5 py-0.5 rounded ${
                  p.outstandingBalanceMinor > 0
                    ? "bg-amber-500/15 text-amber-400"
                    : "bg-emerald-500/15 text-emerald-400"
                }`}
              >
                {p.outstandingBalanceMinor > 0
                  ? formatMinorCurrency(p.outstandingBalanceMinor, p.currencyCode)
                  : "Settled"}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
