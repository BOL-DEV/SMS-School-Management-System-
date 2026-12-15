"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { Search, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  PageHeader,
  SectionCard,
  StatusBadge,
  TablePagination,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import type { PlatformAuditEventDto, PlatformOrganizationSummary } from "@/lib/platform-types";

export default function PlatformSecurityAuditPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [events, setEvents] = useState<PlatformAuditEventDto[]>([]);
  const [actionTypes, setActionTypes] = useState<string[]>([]);
  const [organizations, setOrganizations] = useState<PlatformOrganizationSummary[]>([]);

  const [actorQuery, setActorQuery] = useState("");
  const [organizationId, setOrganizationId] = useState("");
  const [actionType, setActionType] = useState("");
  const [severity, setSeverity] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAudit = useCallback(async () => {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("pageSize", String(pageSize));
    if (actorQuery.trim()) params.set("actor", actorQuery.trim());
    if (organizationId) params.set("organizationId", organizationId);
    if (actionType) params.set("actionType", actionType);
    if (severity) params.set("severity", severity);
    if (fromDate) params.set("from", fromDate);
    if (toDate) params.set("to", toDate);

    const [auditRes, orgsRes] = await Promise.all([
      apiFetch<{
        events: PlatformAuditEventDto[];
        actionTypes: string[];
        pagination: { page: number; pageSize: number; total: number; totalPages: number };
      }>(`/api/v1/platform/audit?${params.toString()}`),
      apiFetch<{ organizations: PlatformOrganizationSummary[] }>("/api/v1/organizations"),
    ]);

    setEvents(auditRes.events);
    setActionTypes(auditRes.actionTypes);
    setTotalItems(auditRes.pagination.total);
    setTotalPages(auditRes.pagination.totalPages);
    setOrganizations(orgsRes.organizations);
  }, [page, pageSize, actorQuery, organizationId, actionType, severity, fromDate, toDate]);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        if (res.account.mustChangePassword) {
          router.replace("/change-password");
          return;
        }
        if (res.account.scopeType !== "PLATFORM") {
          router.replace(routePathForAccount(res.account));
          return;
        }
        setAccount(res.account);
        await loadAudit();
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(err instanceof ApiClientError ? err.message : "Failed to load audit log");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadAudit, router]);

  const startItem = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(page * pageSize, totalItems);

  return (
    <AppShell activeNav="platform-audit" account={account}>
      <PageHeader
        title="Security & Audit"
        subtitle="Immutable platform-wide log of administrative actions, tenant lifecycle transitions, billing actions, configuration edits, and failed authentication events."
      />

      {error && (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-error)]/40 bg-[var(--status-error-bg)] px-4 py-3 text-xs font-medium text-[var(--status-error)]">
          {error}
        </div>
      )}

      <SectionCard
        title="Audit Filters"
        description="Narrow security and operational events across actors, organizations, severity levels, and dates."
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={actorQuery}
              onChange={(e) => {
                setActorQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Actor or summary..."
              className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
            />
          </div>
          <select
            value={organizationId}
            onChange={(e) => {
              setOrganizationId(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
          >
            <option value="">All Organizations</option>
            {organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <select
            value={actionType}
            onChange={(e) => {
              setActionType(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
          >
            <option value="">All Action Types</option>
            {actionTypes.map((at) => (
              <option key={at} value={at}>
                {at}
              </option>
            ))}
          </select>
          <select
            value={severity}
            onChange={(e) => {
              setSeverity(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
          >
            <option value="">All Severities</option>
            <option value="INFO">INFO</option>
            <option value="WARNING">WARNING</option>
            <option value="CRITICAL">CRITICAL</option>
          </select>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            aria-label="From date"
            className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
          />
          <input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            aria-label="To date"
            className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
          />
        </div>
      </SectionCard>

      <SectionCard title={`Security & Audit Records (${totalItems})`} noPadding>
        {loading ? (
          <div className="p-6 text-xs text-[var(--text-muted)]">Loading audit records...</div>
        ) : events.length === 0 ? (
          <EmptyState
            icon={<ShieldAlert className="w-5 h-5" />}
            title="No audit events match filters"
            description="Administrative, lifecycle, billing, and failed sign-in events appear here automatically."
          />
        ) : (
          <>
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3">Timestamp</th>
                  <th className="px-4 py-3">Severity &amp; Action</th>
                  <th className="px-4 py-3 hidden sm:table-cell">Actor</th>
                  <th className="px-4 py-3 hidden md:table-cell">Tenant Context</th>
                  <th className="px-5 py-3">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {events.map((ev) => (
                  <tr key={ev.id} className="hover:bg-[var(--bg-surface-container)]/40">
                    <td className="px-5 py-3 font-mono-tabular text-[var(--text-muted)]">
                      <div>{new Date(ev.createdAt).toLocaleString()}</div>
                      {ev.ipAddress && <div className="text-[10px]">IP: {ev.ipAddress}</div>}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge
                          tone={
                            ev.severity === "CRITICAL"
                              ? "error"
                              : ev.severity === "WARNING"
                                ? "warning"
                                : "neutral"
                          }
                        >
                          {ev.severity}
                        </StatusBadge>
                        <span className="font-mono-tabular font-semibold">{ev.actionType}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 hidden sm:table-cell">
                      <p className="font-medium">
                        {ev.actorAccount?.fullName ?? ev.actorUsername ?? "Anonymous"}
                      </p>
                      {ev.actorUsername && (
                        <p className="font-mono-tabular text-[var(--text-muted)]">
                          @{ev.actorUsername}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 hidden md:table-cell">
                      {ev.organization ? (
                        <div>
                          <Link
                            href={`/platform/organizations/${ev.organization.slug}`}
                            className="font-semibold hover:underline"
                          >
                            {ev.organization.name}
                          </Link>
                          {ev.branch && (
                            <p className="text-[11px] text-[var(--text-muted)]">{ev.branch.name}</p>
                          )}
                        </div>
                      ) : (
                        <span className="text-[var(--text-muted)]">Platform-wide</span>
                      )}
                    </td>
                    <td className="px-5 py-3">{ev.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TablePagination
              page={page}
              pageSize={pageSize}
              totalItems={totalItems}
              totalPages={totalPages}
              startItem={startItem}
              endItem={endItem}
              onPageChange={setPage}
              onPageSizeChange={(nextSize) => {
                setPageSize(nextSize);
                setPage(1);
              }}
            />
          </>
        )}
      </SectionCard>
    </AppShell>
  );
}
