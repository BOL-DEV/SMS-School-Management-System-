"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  AlertTriangle,
  Building2,
  CreditCard,
  Plus,
  Settings,
  UserPlus,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  KpiCard,
  PageHeader,
  PageLoadingState,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { apiFetch, routePathForAccount } from "@/lib/api-client";
import { formatMinorCurrency } from "@/lib/currency";
import type { OrgBillingOverviewDto, OrgOwnerOverviewDto } from "@/lib/org-types";

export default function OrganizationOverviewPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [overview, setOverview] = useState<OrgOwnerOverviewDto | null>(null);
  const [billing, setBilling] = useState<OrgBillingOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        if (res.account.scopeType === "ORGANIZATION" && res.account.organizationId) {
          const [ovRes, billRes] = await Promise.all([
            apiFetch<OrgOwnerOverviewDto>(
              `/api/v1/organizations/${res.account.organizationId}/owner-overview`,
            ).catch(() => null),
            res.account.permissions.some((p) =>
              ["subscription.view", "invoices.view", "billing_profile.view"].includes(p),
            )
              ? apiFetch<OrgBillingOverviewDto>("/api/v1/saas/org/billing").catch(() => null)
              : Promise.resolve(null),
          ]);
          if (!active) return;
          if (!ovRes) {
            setError("Unable to load organization overview right now.");
          } else {
            setOverview(ovRes);
          }
          setBilling(billRes);
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router]);

  if (loading) {
    return (
      <AppShell activeNav="org" account={account}>
        <PageLoadingState label="Loading Organization Overview..." />
      </AppShell>
    );
  }

  if (account && account.scopeType !== "ORGANIZATION") {
    return (
      <AppShell activeNav="org" account={account}>
        <SectionCard title="Organization Scope Required">
          <p className="text-sm text-[var(--text-muted)] mb-4">
            Your account is scoped to <strong>{account.scopeType}</strong>.
          </p>
          <Link href={routePathForAccount(account)}>
            <PrimaryButton type="button">Go to Your Workspace</PrimaryButton>
          </Link>
        </SectionCard>
      </AppShell>
    );
  }

  const metrics = overview?.metrics;
  const branches = overview?.branches ?? [];
  const activePeriod = billing?.periods[0] ?? null;

  const canCreateBranch = Boolean(account?.permissions.includes("branches.create"));
  const canManageStaff = Boolean(account?.permissions.includes("accounts.create"));
  const canViewBilling = Boolean(
    account?.permissions.some((p) =>
      ["subscription.view", "invoices.view", "billing_profile.view"].includes(p),
    ),
  );
  const canManageSettings = Boolean(
    account?.permissions.some((p) => ["organization.update", "domains.manage"].includes(p)),
  );

  const combinedAttention = [
    ...(overview?.attentionItems ?? []),
    ...(activePeriod && activePeriod.outstandingBalanceMinor > 0
      ? [
          {
            id: `billing-${activePeriod.id}`,
            title: `Outstanding term billing balance — ${activePeriod.displayName}`,
            subtitle: `${activePeriod.registeredStudentsCount} registered student(s) across branches · Balance due: ${formatMinorCurrency(
              activePeriod.outstandingBalanceMinor,
              activePeriod.currencyCode,
            )}`,
            badge: activePeriod.status,
            tone: "warning" as const,
            href: "/org/billing",
            actionLabel: "Open Billing",
          },
        ]
      : []),
  ];

  return (
    <AppShell activeNav="org" account={account}>
      <PageHeader
        breadcrumbs={[account?.organizationName ?? "Organization", "Overview"]}
        title={`Welcome back, ${account?.fullName ?? "Organization Owner"}`}
        subtitle="Here's what's happening across your organization and school branches."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/org/branches">
              <SecondaryButton type="button">View All Branches</SecondaryButton>
            </Link>
            {canManageSettings && (
              <Link href="/org/settings">
                <SecondaryButton type="button">
                  <Settings className="w-3.5 h-3.5" />
                  <span>Manage Organization</span>
                </SecondaryButton>
              </Link>
            )}
            {canManageStaff && (
              <Link href="/org/staff?create=1">
                <SecondaryButton type="button">
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Create Admin</span>
                </SecondaryButton>
              </Link>
            )}
            {canCreateBranch && (
              <Link href="/org/branches/create">
                <PrimaryButton type="button">
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Branch</span>
                </PrimaryButton>
              </Link>
            )}
          </div>
        }
      />

      {error && (
        <div className="p-3 rounded-[var(--radius-md)] border border-[var(--status-danger)]/40 bg-[var(--status-danger-bg)] text-xs text-[var(--status-danger)] font-medium">
          {error}
        </div>
      )}

      {/* Stitch 4-Card KPI Row */}
      <section aria-label="Organization KPIs" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Students"
          value={metrics?.totalStudents ?? 0}
          subtext={`Across ${metrics?.totalBranches ?? 0} branch(es)`}
          icon={<Users className="w-4 h-4" />}
        />
        <KpiCard
          label="Total Branches"
          value={metrics?.totalBranches ?? 0}
          subtext={`${metrics?.activeBranches ?? 0} active · independent calendars`}
          icon={<Building2 className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Total Staff"
          value={metrics?.totalStaff ?? 0}
          subtext="Organization admins, branch admins & teachers"
          icon={<Users className="w-4 h-4" />}
        />
        <KpiCard
          label="Branches Needing Attention"
          value={metrics?.branchesNeedingAttention ?? 0}
          subtext={
            (metrics?.branchesNeedingAttention ?? 0) > 0
              ? "Pending setup, approval, or inactive"
              : "All branches operating normally"
          }
          icon={<AlertTriangle className="w-4 h-4" />}
          tone={(metrics?.branchesNeedingAttention ?? 0) > 0 ? "warning" : "success"}
        />
      </section>

      {/* Attention Required */}
      <SectionCard
        title={
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold">Attention required</h2>
            {combinedAttention.length > 0 && (
              <StatusBadge tone="warning">{combinedAttention.length} items</StatusBadge>
            )}
          </div>
        }
        description="Operational items across branches, academics, and organization billing"
        noPadding
      >
        {combinedAttention.length === 0 ? (
          <div className="px-5 py-6 text-xs text-[var(--text-muted)]">
            All branches have active academic calendars, configured policies, and settled term billing.
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {combinedAttention.map((item) => (
              <li
                key={item.id}
                className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold">{item.title}</p>
                    <StatusBadge tone={item.tone}>{item.badge}</StatusBadge>
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">{item.subtitle}</p>
                </div>
                <Link href={item.href} className="shrink-0">
                  <SecondaryButton type="button">{item.actionLabel}</SecondaryButton>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {/* Branch Overview Table (Full Width Stitch Section) */}
      <SectionCard
        title="Branch overview"
        description="Each branch manages its academic session and term calendar independently"
        noPadding
        actions={
          <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
            {metrics?.activeBranches ?? 0} active branches
          </span>
        }
      >
        {branches.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Building2 className="w-5 h-5" />}
              title="No school branches yet"
              description="Create your first branch to initialize classes, academics, and staff."
              action={
                canCreateBranch ? (
                  <Link href="/org/branches/create">
                    <PrimaryButton type="button">Create First Branch</PrimaryButton>
                  </Link>
                ) : undefined
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3">Branch</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Students</th>
                  <th className="px-5 py-3 text-right">Staff</th>
                  <th className="px-5 py-3">Academic Session &amp; Term</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {branches.map((branch) => (
                  <tr key={branch.id} className="hover:bg-[var(--bg-surface-container)]/50">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold">{branch.name}</p>
                      <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                        {branch.code}
                        {branch.address ? ` · ${branch.address}` : ""}
                      </p>
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge
                        tone={
                          branch.status !== "ACTIVE"
                            ? "error"
                            : branch.needsAttention
                              ? "warning"
                              : "success"
                        }
                        dot
                      >
                        {branch.status !== "ACTIVE"
                          ? branch.status
                          : branch.needsAttention
                            ? "Needs Attention"
                            : "Active"}
                      </StatusBadge>
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono-tabular">
                      {branch.studentCount}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono-tabular">
                      {branch.staffCount}
                    </td>
                    <td className="px-5 py-3.5 font-mono-tabular text-xs text-[var(--text-muted)]">
                      {branch.currentSession
                        ? `${branch.currentSession.name} · ${branch.currentTerm?.name ?? "No Active Term"}`
                        : "Not configured"}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <Link href={`/org/branches/${branch.slug}`}>
                        <SecondaryButton type="button" className="py-1.5 px-3 text-xs">
                          Branch Details
                        </SecondaryButton>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>

      {/* Bottom Stitch Grid: Organization Activity (2 cols) + Billing Summary (1 col) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <SectionCard
          title="Organization activity"
          description="Recent audited operations across your organization and branches"
          className="lg:col-span-2"
          noPadding
          actions={
            <span className="text-xs text-[var(--text-muted)]">
              {overview?.recentActivity.length ?? 0} recent events
            </span>
          }
        >
          {!overview || overview.recentActivity.length === 0 ? (
            <div className="px-5 py-6 text-xs text-[var(--text-muted)]">
              No organization or branch activity recorded yet.
            </div>
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {overview.recentActivity.map((ev) => (
                <li
                  key={ev.id}
                  className="px-5 py-3.5 flex items-start justify-between gap-4"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium">{ev.context}</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {ev.branchName} · {ev.actorName}
                    </p>
                  </div>
                  <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] shrink-0">
                    {new Date(ev.occurredAt).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        {canViewBilling && (
          <SectionCard
            title="Current term billing"
            description="Per-student, per-term organization billing"
            actions={<CreditCard className="w-4 h-4 text-[var(--text-muted)]" />}
          >
            <div className="space-y-4 text-xs">
              <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-muted)]">Billing Period</span>
                  <span className="font-semibold">
                    {activePeriod?.displayName ?? "No active period"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-muted)]">Applicable Unit Rate</span>
                  <span className="font-mono-tabular font-semibold">
                    {billing?.applicablePricing
                      ? `${formatMinorCurrency(
                          billing.applicablePricing.unitPriceMinor,
                          billing.applicablePricing.currencyCode,
                        )} / student`
                      : "Pending setup"}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-muted)]">Registered Students</span>
                  <span className="font-mono-tabular font-semibold">
                    {activePeriod?.registeredStudentsCount ?? 0}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--text-muted)]">Term Charges</span>
                  <span className="font-mono-tabular font-semibold">
                    {activePeriod
                      ? formatMinorCurrency(
                          activePeriod.chargesTotalMinor,
                          activePeriod.currencyCode,
                        )
                      : "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
                  <span className="font-semibold">Outstanding Balance</span>
                  <span className="font-mono-tabular font-bold text-sm">
                    {activePeriod
                      ? formatMinorCurrency(
                          activePeriod.outstandingBalanceMinor,
                          activePeriod.currencyCode,
                        )
                      : "—"}
                  </span>
                </div>
              </div>
              <Link href="/org/billing" className="block">
                <PrimaryButton type="button" className="w-full">
                  Manage Billing &amp; Invoices
                </PrimaryButton>
              </Link>
            </div>
          </SectionCard>
        )}
      </div>
    </AppShell>
  );
}
