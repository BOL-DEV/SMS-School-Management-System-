"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  PauseCircle,
  Plus,
  Search,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  InlineLoadingState,
  ModalDialog,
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
import { formatMinorCurrency } from "@/lib/currency";
import type {
  PlatformOrgBillingSummary,
  PlatformOrganizationSummary,
} from "@/lib/platform-types";

type SortKey = "newest" | "name" | "students" | "outstanding";

export default function PlatformOrganizationsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [organizations, setOrganizations] = useState<PlatformOrganizationSummary[]>([]);
  const [billingRows, setBillingRows] = useState<PlatformOrgBillingSummary[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "ACTIVE" | "SETUP" | "SUSPENDED" | "ARCHIVED"
  >("ALL");
  const [sortBy, setSortBy] = useState<SortKey>("newest");
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();
  const [createdResult, setCreatedResult] = useState<{
    name: string;
    slug: string;
    ownerUsername: string | null;
  } | null>(null);

  // Confirmation modal for suspend/activate
  const [confirmToggleOrg, setConfirmToggleOrg] =
    useState<PlatformOrganizationSummary | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("action") === "create") {
      router.replace("/platform/organizations/create");
      return;
    }
    const createdName = params.get("createdName");
    const createdSlug = params.get("createdSlug");
    if (createdName && createdSlug) {
      setCreatedResult({
        name: createdName,
        slug: createdSlug,
        ownerUsername: params.get("ownerUsername") || null,
      });
    }
  }, [router]);

  const loadData = useCallback(async () => {
    const [orgsRes, billingRes] = await Promise.all([
      apiFetch<{ organizations: PlatformOrganizationSummary[] }>("/api/v1/organizations"),
      apiFetch<{ organizations: PlatformOrgBillingSummary[] }>(
        "/api/v1/saas/platform/organizations-billing",
      ),
    ]);
    setOrganizations(orgsRes.organizations);
    setBillingRows(billingRes.organizations);
  }, []);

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
        await loadData();
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(err instanceof ApiClientError ? err.message : "Failed to load organizations");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadData, router, setError]);

  const handleConfirmToggleOrgStatus = async () => {
    if (!confirmToggleOrg) return;
    const org = confirmToggleOrg;
    setError(null);
    setNotice(null);
    const nextStatus = org.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    try {
      await apiFetch(`/api/v1/organizations/${org.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(`${org.name} lifecycle status updated to ${nextStatus}.`);
      setConfirmToggleOrg(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update status");
    }
  };

  const billingMap = new Map(billingRows.map((b) => [b.organizationId, b]));

  const filteredOrgs = organizations
    .filter((org) => {
      if (statusFilter !== "ALL" && org.status !== statusFilter) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return org.name.toLowerCase().includes(q) || org.slug.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "students") {
        const aCount = a.branches?.reduce((s, br) => s + br._count.students, 0) ?? 0;
        const bCount = b.branches?.reduce((s, br) => s + br._count.students, 0) ?? 0;
        return bCount - aCount;
      }
      if (sortBy === "outstanding") {
        const aBal = billingMap.get(a.id)?.outstandingBalanceMinor ?? 0;
        const bBal = billingMap.get(b.id)?.outstandingBalanceMinor ?? 0;
        return bBal - aBal;
      }
      return 0;
    });

  const orgsPagination = usePagination(filteredOrgs, 10);

  return (
    <AppShell activeNav="platform-orgs" account={account}>
      <PageHeader
        title="Organizations"
        subtitle="Manage multi-branch school organizations, set up owners, and control account access."
        actions={
          <Link href="/platform/organizations/create">
            <PrimaryButton type="button">
              <Plus className="w-3.5 h-3.5" />
              <span>Create Organization</span>
            </PrimaryButton>
          </Link>
        }
      />

      {createdResult && (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/40 bg-[var(--status-success-bg)] px-4 py-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
          <div className="font-medium text-[var(--status-success)]">
            {createdResult.ownerUsername
              ? `Created ${createdResult.name} (${createdResult.slug}) with owner username @${createdResult.ownerUsername}`
              : `Created ${createdResult.name} (${createdResult.slug})`}
          </div>
          <Link href={`/platform/organizations/${createdResult.slug}`}>
            <SecondaryButton type="button" className="py-1 px-3 text-xs">
              <span>Open Organization Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </SecondaryButton>
          </Link>
        </div>
      )}

      <SectionCard
        title={`Organization Directory (${filteredOrgs.length})`}
        description="Search, filter, sort, and open any organization workspace to inspect branches, billing, domains, and organization activity."
        noPadding
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortKey)}
              aria-label="Sort organizations"
              className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
            >
              <option value="newest">Newest First</option>
              <option value="name">Name (A–Z)</option>
              <option value="students">Most Students</option>
              <option value="outstanding">Highest Outstanding</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as "ALL" | "ACTIVE" | "SETUP" | "SUSPENDED" | "ARCHIVED",
                )
              }
              aria-label="Filter by status"
              className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="SETUP">SETUP</option>
              <option value="SUSPENDED">SUSPENDED</option>
              <option value="ARCHIVED">ARCHIVED</option>
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name or slug..."
                className="pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs w-52"
              />
            </div>
          </div>
        }
      >
        {loading ? (
          <InlineLoadingState label="Loading organizations..." />
        ) : filteredOrgs.length === 0 ? (
          <EmptyState
            icon={<Building2 className="w-5 h-5" />}
            title="No organizations match"
            description="Adjust your search filter or create a new school organization."
          />
        ) : (
          <>
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3">Organization</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right hidden sm:table-cell">Branches</th>
                  <th className="px-4 py-3 text-right hidden lg:table-cell">Teachers</th>
                  <th className="px-4 py-3 text-right">Students</th>
                  <th className="px-4 py-3 text-right hidden md:table-cell">Billing</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {orgsPagination.paginatedItems.map((org) => {
                  const billing = billingMap.get(org.id);
                  const teacherCount =
                    org.branches?.reduce((sum, b) => sum + b._count.teacherProfiles, 0) ?? 0;
                  const studentCount =
                    org.branches?.reduce((sum, b) => sum + b._count.students, 0) ?? 0;
                  const outstanding = billing?.outstandingBalanceMinor ?? 0;

                  return (
                    <tr key={org.id} className="hover:bg-[var(--bg-surface-container)]/40">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <div
                            className={`w-10 h-10 rounded-[var(--radius-md)] border border-[var(--border-subtle)] flex items-center justify-center overflow-hidden shrink-0 ${
                              org.logoUrl ? "bg-white p-1" : "bg-[var(--bg-surface-container)]"
                            }`}
                          >
                            {org.logoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={org.logoUrl}
                                alt={`${org.name} logo`}
                                className="w-full h-full object-contain"
                              />
                            ) : (
                              <Building2 className="w-4 h-4 text-[var(--text-muted)]" />
                            )}
                          </div>
                          <div>
                            <Link
                              href={`/platform/organizations/${org.slug}`}
                              className="font-semibold hover:underline"
                            >
                              {org.name}
                            </Link>
                            <div className="flex items-center gap-2 mt-0.5 text-xs text-[var(--text-muted)]">
                              <span className="font-mono-tabular">{org.slug}</span>
                              {billing?.hasPrivateAgreement && (
                                <StatusBadge tone="info">Private Rate</StatusBadge>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={org.status} dot>
                          {org.status}
                        </StatusBadge>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-tabular hidden sm:table-cell">
                        {org._count.branches}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-tabular hidden lg:table-cell">
                        {teacherCount}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-tabular">
                        {studentCount}
                      </td>
                      <td className="px-4 py-3.5 text-right hidden md:table-cell">
                        <div className="font-mono-tabular text-xs font-semibold">
                          {formatMinorCurrency(outstanding, "NGN")}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {outstanding > 0 ? "Balance due" : "Settled"}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <SecondaryButton
                            type="button"
                            onClick={() => setConfirmToggleOrg(org)}
                            className="py-1 px-2.5 text-[11px]"
                          >
                            {org.status === "SUSPENDED" ? (
                              <>
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Activate</span>
                              </>
                            ) : (
                              <>
                                <PauseCircle className="w-3 h-3" />
                                <span>Suspend</span>
                              </>
                            )}
                          </SecondaryButton>
                          <Link href={`/platform/organizations/${org.slug}`}>
                            <PrimaryButton type="button" className="py-1 px-2.5 text-[11px]">
                              <span>Open</span>
                              <ArrowRight className="w-3 h-3" />
                            </PrimaryButton>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <TablePagination
              page={orgsPagination.page}
              pageSize={orgsPagination.pageSize}
              totalItems={orgsPagination.totalItems}
              totalPages={orgsPagination.totalPages}
              startItem={orgsPagination.startItem}
              endItem={orgsPagination.endItem}
              onPageChange={orgsPagination.setPage}
              onPageSizeChange={orgsPagination.setPageSize}
            />
          </>
        )}
      </SectionCard>

      {/* Confirm Suspend / Activate Organization */}
      <ModalDialog
        open={Boolean(confirmToggleOrg)}
        onClose={() => setConfirmToggleOrg(null)}
        title={
          confirmToggleOrg?.status === "SUSPENDED"
            ? "Activate Organization Access"
            : "Suspend Organization Access"
        }
        subtitle={
          confirmToggleOrg
            ? `${confirmToggleOrg.name} (${confirmToggleOrg.slug})`
            : undefined
        }
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            {confirmToggleOrg?.status === "SUSPENDED"
              ? "Restoring ACTIVE status allows the Organization Owner and active Branches to sign in again."
              : "Suspending immediately revokes all active sessions and locks sign-ins for the Organization Owner and every branch account under this organization while preserving all records."}
          </p>
          <div className="flex justify-end gap-2">
            <SecondaryButton type="button" onClick={() => setConfirmToggleOrg(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="button" onClick={() => void handleConfirmToggleOrgStatus()}>
              Confirm {confirmToggleOrg?.status === "SUSPENDED" ? "Activation" : "Suspension"}
            </PrimaryButton>
          </div>
        </div>
      </ModalDialog>
    </AppShell>
  );
}
