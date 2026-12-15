"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CreditCard,
  GraduationCap,
  Plus,
  Tag,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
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
import { formatMinorCurrency } from "@/lib/currency";
import type { PlatformOverviewDto } from "@/lib/platform-types";

export default function PlatformOverviewPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [overview, setOverview] = useState<PlatformOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    const res = await apiFetch<PlatformOverviewDto>("/api/v1/platform/overview");
    setOverview(res);
  }, []);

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
        await loadOverview();
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(err instanceof ApiClientError ? err.message : "Failed to load platform overview");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadOverview, router]);

  const recentOrgsPagination = usePagination(overview?.recentOrganizations ?? [], 10);
  const m = overview?.metrics;

  return (
    <AppShell activeNav="platform" account={account}>
      <PageHeader
        title="Platform Overview"
        subtitle="Real-time operational health, tenant populations, commercial receivables, and recent administrative activity across BOLXOLVE."
        actions={
          <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
            <Link href="/platform/billing">
              <SecondaryButton type="button">
                <CreditCard className="w-3.5 h-3.5" />
                <span>Billing &amp; Revenue</span>
              </SecondaryButton>
            </Link>
            <Link href="/platform/organizations?action=create">
              <PrimaryButton type="button">
                <Plus className="w-3.5 h-3.5" />
                <span>Create Organization</span>
              </PrimaryButton>
            </Link>
          </div>
        }
      />

      {error && (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-error)]/40 bg-[var(--status-error-bg)] px-4 py-3 text-xs font-medium text-[var(--status-error)]">
          {error}
        </div>
      )}

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link href="/platform/organizations" className="block">
          <KpiCard
            label="Organizations"
            value={m?.totalOrganizations ?? 0}
            subtext={`${m?.activeOrganizations ?? 0} active · ${m?.suspendedOrganizations ?? 0} suspended`}
            icon={<Building2 className="w-4 h-4" />}
          />
        </Link>
        <Link href="/platform/organizations" className="block">
          <KpiCard
            label="Students & Teachers"
            value={m?.totalStudents ?? 0}
            subtext={`${m?.totalBranches ?? 0} branches · ${m?.totalTeachers ?? 0} teachers`}
            icon={<GraduationCap className="w-4 h-4" />}
            tone="info"
          />
        </Link>
        <Link href="/platform/billing" className="block">
          <KpiCard
            label="Collected Revenue"
            value={formatMinorCurrency(m?.totalPaymentsMinor ?? 0, "NGN")}
            subtext={
              m?.activeStandardRateMinor !== null && m?.activeStandardRateMinor !== undefined
                ? `Standard rate: ${formatMinorCurrency(m.activeStandardRateMinor, "NGN")} / student`
                : "Standard rate not yet configured"
            }
            icon={<Tag className="w-4 h-4" />}
            tone="success"
          />
        </Link>
        <Link href="/platform/billing" className="block">
          <KpiCard
            label="Outstanding Receivables"
            value={formatMinorCurrency(m?.outstandingBalanceMinor ?? 0, "NGN")}
            subtext={`Total billed: ${formatMinorCurrency(m?.totalChargesMinor ?? 0, "NGN")}`}
            icon={<CreditCard className="w-4 h-4" />}
            tone={(m?.outstandingBalanceMinor ?? 0) > 0 ? "warning" : "success"}
          />
        </Link>
      </section>

      {/* Full-width table prevents desktop horizontal scrollbars */}
      <SectionCard
        title={`Recent Organization Registrations (${overview?.recentOrganizations.length ?? 0})`}
        description="Latest onboarded school groups with live campus counts, teachers, registered students, and outstanding balances."
        noPadding
        actions={
          <Link href="/platform/organizations">
            <SecondaryButton type="button" className="py-1 px-2.5 text-xs">
              <span>View All Organizations</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </SecondaryButton>
          </Link>
        }
      >
        {loading ? (
          <div className="p-6 text-xs text-[var(--text-muted)]">Loading platform overview...</div>
        ) : recentOrgsPagination.totalItems === 0 ? (
          <EmptyState
            icon={<Building2 className="w-5 h-5" />}
            title="No organizations registered yet"
            description="Launch the 4-stage onboarding wizard to create your first school organization."
          />
        ) : (
          <>
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3">Organization</th>
                  <th className="px-4 py-3 hidden md:table-cell">Owner</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right hidden sm:table-cell">Branches</th>
                  <th className="px-4 py-3 text-right hidden lg:table-cell">Teachers</th>
                  <th className="px-4 py-3 text-right">Students</th>
                  <th className="px-4 py-3 text-right hidden sm:table-cell">Outstanding</th>
                  <th className="px-5 py-3 text-right">Workspace</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {recentOrgsPagination.paginatedItems.map((org) => (
                  <tr key={org.id} className="hover:bg-[var(--bg-surface-container)]/40">
                    <td className="px-5 py-3.5">
                      <Link
                        href={`/platform/organizations/${org.slug}`}
                        className="font-semibold hover:underline"
                      >
                        {org.name}
                      </Link>
                      <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                        {org.slug}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs hidden md:table-cell">
                      {org.ownerFullName ? (
                        <div>
                          <p className="font-medium">{org.ownerFullName}</p>
                          <p className="font-mono-tabular text-[var(--text-muted)]">
                            @{org.ownerUsername}
                          </p>
                        </div>
                      ) : (
                        <span className="text-[var(--text-muted)]">Unassigned</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={org.status} dot>
                        {org.status}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono-tabular hidden sm:table-cell">
                      {org.branchCount}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono-tabular hidden lg:table-cell">
                      {org.teacherCount}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono-tabular">
                      {org.studentCount}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono-tabular font-semibold hidden sm:table-cell">
                      {formatMinorCurrency(org.outstandingBalanceMinor, "NGN")}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Link href={`/platform/organizations/${org.slug}`}>
                        <SecondaryButton type="button" className="py-1 px-2.5 text-[11px]">
                          <span>Manage</span>
                          <ArrowRight className="w-3 h-3" />
                        </SecondaryButton>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <TablePagination
              page={recentOrgsPagination.page}
              pageSize={recentOrgsPagination.pageSize}
              totalItems={recentOrgsPagination.totalItems}
              totalPages={recentOrgsPagination.totalPages}
              startItem={recentOrgsPagination.startItem}
              endItem={recentOrgsPagination.endItem}
              onPageChange={recentOrgsPagination.setPage}
              onPageSizeChange={recentOrgsPagination.setPageSize}
            />
          </>
        )}
      </SectionCard>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <SectionCard
          title={`Organizations Requiring Attention (${overview?.attentionOrganizations.length ?? 0})`}
          description="Suspended tenants, incomplete onboarding setups, or unpaid term balances."
          className="lg:col-span-6"
          noPadding
        >
          {!overview || overview.attentionOrganizations.length === 0 ? (
            <div className="p-6 text-xs text-[var(--text-muted)]">
              All active organizations are settled and in healthy standing.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {overview.attentionOrganizations.map((org) => (
                <div
                  key={org.id}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-3.5 h-3.5 text-[var(--status-warning)] shrink-0" />
                      <Link
                        href={`/platform/organizations/${org.slug}`}
                        className="font-semibold text-sm hover:underline"
                      >
                        {org.name}
                      </Link>
                      <StatusBadge status={org.status}>{org.status}</StatusBadge>
                    </div>
                    <p className="text-[var(--text-muted)]">
                      {org.reasons.join(" · ")}
                      {org.outstandingBalanceMinor > 0
                        ? ` (${formatMinorCurrency(org.outstandingBalanceMinor, "NGN")})`
                        : ""}
                    </p>
                  </div>
                  <Link href={`/platform/organizations/${org.slug}`}>
                    <SecondaryButton type="button" className="py-1 px-2.5 text-[11px]">
                      Review
                    </SecondaryButton>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </SectionCard>

        <SectionCard
          title="Recent Platform Activity"
          description="Latest audited administrative, lifecycle, billing, and security events."
          className="lg:col-span-6"
          noPadding
          actions={
            <Link href="/platform/audit">
              <SecondaryButton type="button" className="py-1 px-2.5 text-xs">
                <span>Full Audit Log</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </SecondaryButton>
            </Link>
          }
        >
          {!overview || overview.recentActivity.length === 0 ? (
            <div className="p-6 text-xs text-[var(--text-muted)]">
              No administrative or security events recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {overview.recentActivity.map((ev) => (
                <div key={ev.id} className="px-5 py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <StatusBadge
                        tone={
                          ev.severity === "CRITICAL"
                            ? "error"
                            : ev.severity === "WARNING"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {ev.actionType}
                      </StatusBadge>
                      {ev.organization && (
                        <Link
                          href={`/platform/organizations/${ev.organization.slug}`}
                          className="font-semibold hover:underline"
                        >
                          {ev.organization.name}
                        </Link>
                      )}
                    </div>
                    <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                      {new Date(ev.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="text-[var(--text-muted)]">{ev.summary}</p>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      </div>
    </AppShell>
  );
}
