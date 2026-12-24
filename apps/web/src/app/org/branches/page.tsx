"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  PauseCircle,
  Plus,
  Search,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  KpiCard,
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
import type { OrgBranchSummaryDto, OrgOwnerOverviewDto } from "@/lib/org-types";

export default function OrganizationBranchesPage() {
  const router = useRouter();
  const feedback = useToast();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [overview, setOverview] = useState<OrgOwnerOverviewDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "SUSPENDED">(
    "ALL",
  );
  const [sortBy, setSortBy] = useState<"students-desc" | "name-asc" | "created-desc">(
    "students-desc",
  );
  const [toggleTarget, setToggleTarget] = useState<OrgBranchSummaryDto | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async (orgId: string) => {
    const res = await apiFetch<OrgOwnerOverviewDto>(
      `/api/v1/organizations/${orgId}/owner-overview`,
    );
    setOverview(res);
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        if (res.account.scopeType === "ORGANIZATION" && res.account.organizationId) {
          await loadData(res.account.organizationId).catch(() => {});
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, loadData]);

  const handleToggleBranchStatus = async () => {
    if (!toggleTarget || !account?.organizationId) return;
    setSubmitting(true);
    const nextStatus = toggleTarget.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    try {
      await apiFetch(`/api/v1/branches/${toggleTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      feedback.success(
        `${toggleTarget.name} is now ${nextStatus === "ACTIVE" ? "Active" : "Suspended"}.`,
      );
      setToggleTarget(null);
      await loadData(account.organizationId);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to update branch");
    } finally {
      setSubmitting(false);
    }
  };

  const branches = overview?.branches ?? [];
  const filtered = branches
    .filter((b) => {
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        b.name.toLowerCase().includes(q) ||
        b.code.toLowerCase().includes(q) ||
        (b.address ?? "").toLowerCase().includes(q);
      const matchesStatus =
        statusFilter === "ALL"
          ? true
          : statusFilter === "ACTIVE"
            ? b.status === "ACTIVE"
            : b.status !== "ACTIVE";
      return matchesSearch && matchesStatus;
    })
    .sort((a, b) => {
      if (sortBy === "students-desc") return b.studentCount - a.studentCount;
      if (sortBy === "name-asc") return a.name.localeCompare(b.name);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });

  const pagination = usePagination(filtered, 10);

  if (loading) {
    return (
      <AppShell activeNav="org-branches" account={account}>
        <PageLoadingState label="Loading Branches..." />
      </AppShell>
    );
  }

  if (account && account.scopeType !== "ORGANIZATION") {
    return (
      <AppShell activeNav="org-branches" account={account}>
        <SectionCard title="Organization Scope Required">
          <Link href={routePathForAccount(account)}>
            <PrimaryButton type="button">Go to Your Workspace</PrimaryButton>
          </Link>
        </SectionCard>
      </AppShell>
    );
  }

  const canCreate = Boolean(account?.permissions.includes("branches.create"));
  const canUpdate = Boolean(account?.permissions.includes("branches.update"));

  return (
    <AppShell activeNav="org-branches" account={account}>
      <PageHeader
        breadcrumbs={[account?.organizationName ?? "Organization", "Branches"]}
        title="Branches"
        subtitle="Manage and monitor all school branches under your organization."
        actions={
          canCreate ? (
            <Link href="/org/branches/create">
              <PrimaryButton type="button">
                <Plus className="w-3.5 h-3.5" />
                <span>Create Branch</span>
              </PrimaryButton>
            </Link>
          ) : undefined
        }
      />

      {/* Stitch 4 Summary Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Branches"
          value={overview?.metrics.totalBranches ?? branches.length}
          icon={<Building2 className="w-4 h-4" />}
        />
        <KpiCard
          label="Active Branches"
          value={overview?.metrics.activeBranches ?? 0}
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Suspended Branches"
          value={overview?.metrics.suspendedBranches ?? 0}
          icon={<PauseCircle className="w-4 h-4" />}
        />
        <KpiCard
          label="Needs Attention"
          value={overview?.metrics.branchesNeedingAttention ?? 0}
          icon={<AlertTriangle className="w-4 h-4" />}
          tone={(overview?.metrics.branchesNeedingAttention ?? 0) > 0 ? "warning" : "default"}
        />
      </section>

      <SectionCard
        title={`Branch Directory (${filtered.length})`}
        description="Independent branches with isolated academics, staff, and student records."
        noPadding
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search branches by name or location..."
                className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "SUSPENDED")
              }
              className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
            >
              <option value="ALL">Status: All</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as "students-desc" | "name-asc" | "created-desc")
              }
              className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
            >
              <option value="students-desc">Sort: Most Students</option>
              <option value="name-asc">Sort: Name (A–Z)</option>
              <option value="created-desc">Sort: Newest First</option>
            </select>
            {(search || statusFilter !== "ALL") && (
              <SecondaryButton
                type="button"
                onClick={() => {
                  setSearch("");
                  setStatusFilter("ALL");
                }}
                className="py-1.5 px-2.5 text-xs"
              >
                Reset
              </SecondaryButton>
            )}
          </div>
        }
      >
        {filtered.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={<Building2 className="w-5 h-5" />}
              title="No branches match your filters"
              description="Try adjusting your search query or create a new branch."
              action={
                canCreate ? (
                  <Link href="/org/branches/create">
                    <PrimaryButton type="button">Create Branch</PrimaryButton>
                  </Link>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-5 py-3">Branch</th>
                    <th className="px-4 py-3">Branch Head</th>
                    <th className="px-4 py-3 text-right">Students</th>
                    <th className="px-4 py-3 text-right">Staff</th>
                    <th className="px-4 py-3">Academic Session &amp; Term</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {pagination.paginatedItems.map((branch) => (
                    <tr key={branch.id} className="hover:bg-[var(--bg-surface-container)]/50">
                      <td className="px-5 py-4">
                        <p className="font-semibold">{branch.name}</p>
                        <p className="text-xs text-[var(--text-muted)]">
                          <span className="font-mono-tabular">{branch.code}</span>
                          {branch.address ? ` · ${branch.address}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-4 text-xs">
                        {branch.branchHead ? (
                          <div>
                            <p className="font-medium">{branch.branchHead.fullName}</p>
                            <p className="font-mono-tabular text-[var(--text-muted)]">
                              @{branch.branchHead.username}
                              {branch.branchHead.roleName ? ` · ${branch.branchHead.roleName}` : ""}
                            </p>
                          </div>
                        ) : (
                          <span className="text-[var(--text-muted)]">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-4 text-right font-mono-tabular">
                        {branch.studentCount}
                      </td>
                      <td className="px-4 py-4 text-right font-mono-tabular">
                        {branch.staffCount}
                      </td>
                      <td className="px-4 py-4 font-mono-tabular text-xs text-[var(--text-muted)]">
                        {branch.currentSession
                          ? `${branch.currentSession.name} · ${branch.currentTerm?.name ?? "No Active Term"}`
                          : "Not configured"}
                      </td>
                      <td className="px-4 py-4">
                        <StatusBadge status={branch.status} dot>
                          {branch.status}
                        </StatusBadge>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <Link href={`/org/branches/${branch.slug}`}>
                            <SecondaryButton type="button" className="py-1.5 px-2.5 text-xs">
                              View Details
                            </SecondaryButton>
                          </Link>
                          {canUpdate && (
                            <>
                              <Link href={`/org/branches/${branch.slug}/edit`}>
                                <SecondaryButton type="button" className="py-1.5 px-2.5 text-xs">
                                  Edit
                                </SecondaryButton>
                              </Link>
                              <SecondaryButton
                                type="button"
                                onClick={() => setToggleTarget(branch)}
                                className="py-1.5 px-2.5 text-xs"
                              >
                                {branch.status === "ACTIVE" ? "Suspend" : "Activate"}
                              </SecondaryButton>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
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

      <ModalDialog
        open={Boolean(toggleTarget)}
        onClose={() => setToggleTarget(null)}
        title={
          toggleTarget?.status === "ACTIVE"
            ? `Suspend ${toggleTarget.name}?`
            : `Activate ${toggleTarget?.name}?`
        }
        subtitle={toggleTarget ? `Branch code: ${toggleTarget.code}` : undefined}
      >
        {toggleTarget && (
          <div className="space-y-4 text-xs">
            <p className="text-[var(--text-muted)] leading-relaxed">
              {toggleTarget.status === "ACTIVE"
                ? `Suspending ${toggleTarget.name} revokes active branch staff and student portal sessions. All academic records, students, and published results remain safely preserved.`
                : `Activating ${toggleTarget.name} restores workspace sign-in access for authorized branch staff and students.`}
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <SecondaryButton type="button" onClick={() => setToggleTarget(null)}>
                Cancel
              </SecondaryButton>
              {toggleTarget.status === "ACTIVE" ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleToggleBranchStatus()}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[var(--radius-md)] bg-[var(--status-error)] text-white text-xs font-semibold hover:brightness-95 disabled:opacity-50"
                >
                  {submitting ? "Updating..." : "Confirm Suspend"}
                </button>
              ) : (
                <PrimaryButton
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleToggleBranchStatus()}
                >
                  {submitting ? "Updating..." : "Confirm Activate"}
                </PrimaryButton>
              )}
            </div>
          </div>
        )}
      </ModalDialog>
    </AppShell>
  );
}
