"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto, UploadImageAssetDto } from "@bolxolve/contracts";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  PauseCircle,
  Plus,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { readImageFileForUpload } from "@/lib/image-upload";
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

function toSlugSuggestion(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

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
  const [submitting, setSubmitting] = useState(false);
  const { setError, setNotice } = useFeedback();
  const [createdResult, setCreatedResult] = useState<{
    id: string;
    name: string;
    slug: string;
    ownerUsername: string | null;
  } | null>(null);

  // 4-Stage Create Organization Guided Wizard
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  // Stage 1: Organization Details
  const logoFileRef = useRef<HTMLInputElement | null>(null);
  const [orgName, setOrgName] = useState("");
  const [orgSlug, setOrgSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [orgAddress, setOrgAddress] = useState("");
  const [orgLogoDraft, setOrgLogoDraft] = useState<{
    previewUrl: string;
    payload: UploadImageAssetDto;
  } | null>(null);
  // Stage 2: Organization Owner
  const [ownerFullName, setOwnerFullName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [ownerTempPassword, setOwnerTempPassword] = useState("");
  // Stage 3: Initial Configuration
  const [initialStatus, setInitialStatus] = useState<"ACTIVE" | "SETUP">("ACTIVE");

  // Confirmation modal for suspend/activate
  const [confirmToggleOrg, setConfirmToggleOrg] =
    useState<PlatformOrganizationSummary | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (new URLSearchParams(window.location.search).get("action") === "create") {
      setWizardOpen(true);
      setWizardStep(1);
    }
  }, []);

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
  }, [loadData, router]);

  const resetWizard = () => {
    setWizardStep(1);
    setOrgName("");
    setOrgSlug("");
    setSlugTouched(false);
    setContactEmail("");
    setContactPhone("");
    setOrgAddress("");
    setOrgLogoDraft(null);
    setOwnerFullName("");
    setOwnerEmail("");
    setOwnerPhone("");
    setOwnerTempPassword("");
    setInitialStatus("ACTIVE");
  };

  const handleNextStep = () => {
    setError(null);
    if (wizardStep === 1) {
      if (orgName.trim().length < 2 || orgSlug.trim().length < 2) {
        setError("Organization name and lowercase portal slug are required.");
        return;
      }
      setWizardStep(2);
      return;
    }
    if (wizardStep === 2) {
      if (ownerFullName.trim().length < 2 || ownerTempPassword.length < 8) {
        setError("Initial Organization Owner full name and password (min 8 chars) are required.");
        return;
      }
      setWizardStep(3);
      return;
    }
    if (wizardStep === 3) {
      setWizardStep(4);
    }
  };

  const handleOnboardOrg = async (e: FormEvent) => {
    e.preventDefault();
    if (wizardStep !== 4) {
      handleNextStep();
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    setCreatedResult(null);

    try {
      const res = await apiFetch<{
        organization: { id: string; name: string; slug: string };
        ownerAccount: { username: string } | null;
      }>("/api/v1/organizations", {
        method: "POST",
        body: JSON.stringify({
          name: orgName,
          slug: orgSlug,
          country: "NG",
          timezone: "Africa/Lagos",
          status: initialStatus,
          ...(contactEmail ? { billingContactEmail: contactEmail } : {}),
          ...(contactPhone ? { billingContactPhone: contactPhone } : {}),
          ...(orgAddress ? { billingAddress: orgAddress } : {}),
          ownerAccount: {
            fullName: ownerFullName,
            ...(ownerEmail ? { email: ownerEmail } : {}),
            ...(ownerPhone ? { phoneNumber: ownerPhone } : {}),
            password: ownerTempPassword,
          },
        }),
      });

      if (orgLogoDraft) {
        await apiFetch(`/api/v1/organizations/${res.organization.id}/logo`, {
          method: "POST",
          body: JSON.stringify(orgLogoDraft.payload),
        });
      }

      setCreatedResult({
        id: res.organization.id,
        name: res.organization.name,
        slug: res.organization.slug,
        ownerUsername: res.ownerAccount?.username ?? null,
      });
      resetWizard();
      setWizardOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create organization");
    } finally {
      setSubmitting(false);
    }
  };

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
        subtitle="Manage multi-branch school tenants, onboard organization owners atomically, and oversee lifecycle access."
        actions={
          <PrimaryButton
            type="button"
            onClick={() => {
              resetWizard();
              setWizardOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create Organization</span>
          </PrimaryButton>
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
                          <div className="w-8 h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)] flex items-center justify-center overflow-hidden shrink-0">
                            {org.logoUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={org.logoUrl}
                                alt={`${org.name} logo`}
                                className="w-full h-full object-cover"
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

      {/* 4-Stage Guided Create Organization Wizard */}
      <ModalDialog
        open={wizardOpen}
        onClose={() => setWizardOpen(false)}
        title="Create School Organization"
        subtitle={`Stage ${wizardStep} of 4 — Atomic tenant & owner provisioning`}
      >
        <form onSubmit={handleOnboardOrg} className="space-y-4">
          <div className="grid grid-cols-4 gap-1.5 text-[11px] font-semibold">
            {[
              { step: 1, label: "1. Organization" },
              { step: 2, label: "2. Owner" },
              { step: 3, label: "3. Config" },
              { step: 4, label: "4. Review" },
            ].map((s) => (
              <div
                key={s.step}
                className={`px-2 py-1.5 rounded-[var(--radius-sm)] text-center border ${
                  wizardStep === s.step
                    ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] border-transparent"
                    : wizardStep > s.step
                      ? "bg-[var(--status-success-bg)] text-[var(--status-success)] border-transparent"
                      : "bg-[var(--bg-surface-container)] text-[var(--text-muted)] border-[var(--border-subtle)]"
                }`}
              >
                {s.label}
              </div>
            ))}
          </div>

          {wizardStep === 1 && (
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold">Organization / School Name</label>
                <input
                  type="text"
                  required
                  value={orgName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOrgName(val);
                    if (!slugTouched) setOrgSlug(toSlugSuggestion(val));
                  }}
                  placeholder="Greenfield Schools Group"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold">Unique Organization Slug</label>
                <input
                  type="text"
                  required
                  value={orgSlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setOrgSlug(e.target.value.toLowerCase());
                  }}
                  placeholder="greenfield"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold">Contact Email (Optional)</label>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    placeholder="admin@school.edu.ng"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold">Contact Phone (Optional)</label>
                  <input
                    type="text"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="+234 800 000 0000"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold">Address (Optional)</label>
                <input
                  type="text"
                  value={orgAddress}
                  onChange={(e) => setOrgAddress(e.target.value)}
                  placeholder="Main campus / administrative address"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-center overflow-hidden shrink-0">
                    {orgLogoDraft ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={orgLogoDraft.previewUrl}
                        alt="School logo preview"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Building2 className="w-4 h-4 text-[var(--text-muted)]" />
                    )}
                  </div>
                  <div className="text-xs">
                    <p className="font-semibold">School Logo (Optional)</p>
                    <p className="text-[11px] text-[var(--text-muted)]">PNG, JPEG, or WebP (max 1.5 MB)</p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={logoFileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e: ChangeEvent<HTMLInputElement>) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      void readImageFileForUpload(file)
                        .then((payload) =>
                          setOrgLogoDraft({
                            previewUrl: `data:${payload.mimeType};base64,${payload.base64Data}`,
                            payload,
                          }),
                        )
                        .catch((err) =>
                          setError(err instanceof Error ? err.message : "Invalid logo file"),
                        );
                    }}
                    className="hidden"
                  />
                  <SecondaryButton
                    type="button"
                    onClick={() => logoFileRef.current?.click()}
                    className="py-1 px-2.5 text-[11px]"
                  >
                    <Upload className="w-3 h-3" />
                    <span>{orgLogoDraft ? "Change" : "Upload Logo"}</span>
                  </SecondaryButton>
                  {orgLogoDraft && (
                    <SecondaryButton
                      type="button"
                      onClick={() => setOrgLogoDraft(null)}
                      className="py-1 px-2 text-[11px]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </SecondaryButton>
                  )}
                </div>
              </div>
            </div>
          )}

          {wizardStep === 2 && (
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold">Owner Full Name</label>
                <input
                  type="text"
                  required
                  value={ownerFullName}
                  onChange={(e) => setOwnerFullName(e.target.value)}
                  placeholder="Owner Full Name"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold">Owner Email (Optional)</label>
                  <input
                    type="email"
                    autoComplete="off"
                    value={ownerEmail}
                    onChange={(e) => setOwnerEmail(e.target.value)}
                    placeholder="owner@school.edu.ng"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold">Owner Phone (Optional)</label>
                  <input
                    type="text"
                    value={ownerPhone}
                    onChange={(e) => setOwnerPhone(e.target.value)}
                    placeholder="+234 800 000 0000"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <label className="block text-xs font-semibold">
                  Owner Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={ownerTempPassword}
                  onChange={(e) => setOwnerTempPassword(e.target.value)}
                  placeholder="Password (min 8 chars)"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
                <p className="text-[11px] text-[var(--text-muted)]">
                  Hashed securely on the backend; the owner can update it later under Password Security.
                </p>
              </div>
            </div>
          )}

          {wizardStep === 3 && (
            <div className="space-y-3">
              <div className="space-y-1">
                <label className="block text-xs font-semibold">Initial Lifecycle Status</label>
                <select
                  value={initialStatus}
                  onChange={(e) => setInitialStatus(e.target.value as "ACTIVE" | "SETUP")}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="ACTIVE">ACTIVE — Ready for immediate branch &amp; school operations</option>
                  <option value="SETUP">SETUP — Pre-launch owner preparation stage</option>
                </select>
              </div>
              <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 text-xs text-[var(--text-muted)] leading-relaxed">
                Branches, classes, subjects, and academic terms remain independent per branch. The Organization Owner creates branches after signing in, or Super Admin can add branches later from the Organization workspace.
              </div>
            </div>
          )}

          {wizardStep === 4 && (
            <div className="space-y-3 text-xs">
              <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 space-y-2">
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Organization Name</span>
                  <span className="font-semibold">{orgName}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Portal Slug</span>
                  <span className="font-mono-tabular font-semibold">{orgSlug}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Initial Lifecycle</span>
                  <StatusBadge status={initialStatus}>{initialStatus}</StatusBadge>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--text-muted)]">Initial Organization Owner</span>
                  <span className="font-semibold">{ownerFullName}</span>
                </div>
                {(contactEmail || contactPhone) && (
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">Billing / Contact Info</span>
                    <span>
                      {[contactEmail, contactPhone].filter(Boolean).join(" · ")}
                    </span>
                  </div>
                )}
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Organization creation and owner account provisioning execute as one atomic database transaction.
              </p>
            </div>
          )}

          <div className="flex items-center justify-between pt-2">
            {wizardStep > 1 ? (
              <SecondaryButton
                type="button"
                onClick={() => setWizardStep((s) => (s - 1) as 1 | 2 | 3 | 4)}
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </SecondaryButton>
            ) : (
              <SecondaryButton type="button" onClick={() => setWizardOpen(false)}>
                Cancel
              </SecondaryButton>
            )}

            {wizardStep < 4 ? (
              <PrimaryButton
                key="wizard-continue"
                type="button"
                onClick={handleNextStep}
                disabled={
                  (wizardStep === 1 &&
                    (orgName.trim().length < 2 || orgSlug.trim().length < 2)) ||
                  (wizardStep === 2 &&
                    (ownerFullName.trim().length < 2 || ownerTempPassword.length < 8))
                }
              >
                <span>Continue</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </PrimaryButton>
            ) : (
              <PrimaryButton
                key="wizard-submit"
                type="submit"
                disabled={
                  submitting ||
                  orgName.trim().length < 2 ||
                  orgSlug.trim().length < 2 ||
                  ownerFullName.trim().length < 2 ||
                  ownerTempPassword.length < 8
                }
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{submitting ? "Creating..." : "Confirm & Create Organization"}</span>
              </PrimaryButton>
            )}
          </div>
        </form>
      </ModalDialog>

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
