"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  AlertTriangle,
  CheckCircle2,
  GraduationCap,
  School,
  Search,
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
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import { apiFetch, routePathForAccount } from "@/lib/api-client";
import type { OrgOwnerOverviewDto } from "@/lib/org-types";

export default function OrganizationAcademicOverviewPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [overview, setOverview] = useState<OrgOwnerOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        if (res.account.scopeType === "ORGANIZATION" && res.account.organizationId) {
          const ov = await apiFetch<OrgOwnerOverviewDto>(
            `/api/v1/organizations/${res.account.organizationId}/owner-overview`,
          ).catch(() => null);
          if (active) setOverview(ov);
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

  const branches = overview?.branches ?? [];
  const filtered = branches.filter((b) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q || b.name.toLowerCase().includes(q) || b.code.toLowerCase().includes(q);
    const matchesStatus =
      statusFilter === "ALL" || b.resultProgress.statusLabel === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const pagination = usePagination(filtered, 10);

  if (loading) {
    return (
      <AppShell activeNav="org-academics" account={account}>
        <PageLoadingState label="Loading Academic Overview..." />
      </AppShell>
    );
  }

  if (account && account.scopeType !== "ORGANIZATION") {
    return (
      <AppShell activeNav="org-academics" account={account}>
        <SectionCard title="Organization Scope Required">
          <Link href={routePathForAccount(account)}>
            <PrimaryButton type="button">Go to Your Workspace</PrimaryButton>
          </Link>
        </SectionCard>
      </AppShell>
    );
  }

  return (
    <AppShell activeNav="org-academics" account={account}>
      <PageHeader
        breadcrumbs={[account?.organizationName ?? "Organization", "Academic Overview"]}
        title="Academic Overview"
        subtitle="Monitor academic sessions, active terms, and result progress across all branches."
        meta={
          <span className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-muted)]">
            Sessions &amp; terms are branch-specific
          </span>
        }
      />

      {/* Stitch 4 Summary Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Students Across Branches"
          value={overview?.metrics.totalStudents ?? 0}
          subtext={`${overview?.metrics.totalBranches ?? 0} branch(es)`}
          icon={<GraduationCap className="w-4 h-4" />}
        />
        <KpiCard
          label="Active Academic Sessions"
          value={`${overview?.metrics.activeSessionsCount ?? 0} / ${overview?.metrics.totalBranches ?? 0}`}
          subtext="Independent calendars"
          icon={<School className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Results Fully Published"
          value={overview?.metrics.publishedResultBranchesCount ?? 0}
          subtext="Branches at 100% published"
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Academic Attention"
          value={overview?.metrics.branchesNeedingAttention ?? 0}
          subtext="Awaiting review or setup"
          icon={<AlertTriangle className="w-4 h-4" />}
          tone={(overview?.metrics.branchesNeedingAttention ?? 0) > 0 ? "warning" : "default"}
        />
      </section>

      <SectionCard
        title="Branch Academic Overview"
        description="Each branch runs its own academic session, term schedule, and result workflow."
        noPadding
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search branch..."
                className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
            >
              <option value="ALL">Status: All</option>
              <option value="Published">Published</option>
              <option value="Awaiting Review">Awaiting Review</option>
              <option value="In Progress">In Progress</option>
              <option value="Not Started">Not Started</option>
              <option value="No Active Term">No Active Term</option>
            </select>
          </div>
        }
      >
        {filtered.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={<School className="w-5 h-5" />}
              title="No matching branches"
              description="No school branches matched the academic filter."
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-5 py-3">Branch</th>
                    <th className="px-4 py-3 text-right">Total Students</th>
                    <th className="px-4 py-3">Academic Session</th>
                    <th className="px-4 py-3">Current Term</th>
                    <th className="px-4 py-3">Result Progress</th>
                    <th className="px-4 py-3">Academic Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {pagination.paginatedItems.map((branch) => {
                    const statusLabel = branch.resultProgress.statusLabel;
                    const barColor =
                      statusLabel === "Published"
                        ? "bg-[var(--status-success)]"
                        : statusLabel === "Awaiting Review"
                          ? "bg-[var(--status-warning)]"
                          : "bg-[var(--brand-primary)]";
                    const badgeTone =
                      statusLabel === "Published"
                        ? "success"
                        : statusLabel === "Awaiting Review"
                          ? "warning"
                          : statusLabel === "In Progress"
                            ? "info"
                            : "neutral";

                    return (
                      <tr key={branch.id} className="hover:bg-[var(--bg-surface-container)]/50">
                        <td className="px-5 py-4">
                          <p className="font-semibold">{branch.name}</p>
                          <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                            {branch.code} · {branch.branchSettings?.resultEntryMode ?? "UNSET"} ·{" "}
                            {branch.branchSettings?.approvalMode ?? "UNSET"}
                          </p>
                        </td>
                        <td className="px-4 py-4 text-right font-mono-tabular font-semibold">
                          {branch.studentCount}
                        </td>
                        <td className="px-4 py-4 font-mono-tabular text-xs">
                          {branch.currentSession?.name ?? "—"}
                        </td>
                        <td className="px-4 py-4 text-xs">
                          {branch.currentTerm?.name ?? "No active term"}
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex items-center gap-2.5 min-w-[140px]">
                            <div className="flex-1 h-1.5 rounded-full bg-[var(--bg-surface-container-high)] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${barColor}`}
                                style={{ width: `${branch.resultProgress.progressPercent}%` }}
                              />
                            </div>
                            <span className="font-mono-tabular text-xs">
                              {branch.resultProgress.progressPercent}%
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--text-muted)] mt-0.5 font-mono-tabular">
                            {branch.resultProgress.publishedSheets}/
                            {branch.resultProgress.totalSheets} published
                          </p>
                        </td>
                        <td className="px-4 py-4">
                          <StatusBadge tone={badgeTone}>{statusLabel}</StatusBadge>
                        </td>
                        <td className="px-5 py-4 text-right">
                          <Link href={`/org/branches/${branch.slug}`}>
                            <SecondaryButton type="button" className="py-1.5 px-3 text-xs">
                              Branch Details
                            </SecondaryButton>
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePagination
              page={pagination.page}
              pageSize={pagination.pageSize}
              totalItems={pagination.totalItems}
              totalPages={pagination.totalPages}
              startItem={pagination.startItem}
              endItem={pagination.endItem}
              onPageChange={pagination.setPage}
              onPageSizeChange={pagination.setPageSize}
            />
          </>
        )}
      </SectionCard>
    </AppShell>
  );
}
