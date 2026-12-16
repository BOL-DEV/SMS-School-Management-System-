"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CreditCard,
  FileText,
  Plus,
  Receipt,
  Search,
  UserPlus,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  KpiCard,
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
import { formatMinorCurrency, parseDecimalToMinor } from "@/lib/currency";

interface BranchItem {
  id: string;
  name: string;
  code: string;
  slug: string;
  status: string;
  branchSettings: {
    resultEntryMode: string;
    approvalMode: string;
    cumulativeVisibilityMode: string;
    annualResultMode: string;
  } | null;
}

interface RoleItem {
  id: string;
  name: string;
  scopeType: string;
  branchId: string | null;
}

interface AccountItem {
  id: string;
  username: string;
  fullName: string;
  scopeType: string;
  status: string;
  accountRoles: Array<{ role: { id: string; name: string } }>;
}

interface OrgBillingOverviewDto {
  organization: { id: string; name: string; slug: string; status: string };
  billingProfile: {
    billingName: string;
    billingEmail: string | null;
    billingPhone: string | null;
    streetAddress: string | null;
    city: string | null;
    stateOrRegion: string | null;
    countryCode: string;
    taxIdentificationNumber: string | null;
  } | null;
  applicablePricing: {
    currencyCode: string;
    unitPriceMinor: number;
  } | null;
  availablePaymentProviders: Array<{
    providerCode: string;
    displayName: string;
    onlineCheckoutSupported: boolean;
  }>;
  periods: Array<{
    id: string;
    periodCode: string;
    displayName: string;
    currencyCode: string;
    status: string;
    registeredStudentsCount: number;
    chargesTotalMinor: number;
    creditsTotalMinor: number;
    paymentsTotalMinor: number;
    outstandingBalanceMinor: number;
    availableCreditMinor: number;
    branchBreakdown: Array<{
      branchId: string;
      branchName: string;
      branchCode: string;
      academicTermId: string;
      academicTermName: string;
      billedStudentCount: number;
      activeEnrollmentCount: number;
      withdrawnEnrollmentCount: number;
      unitPriceMinMinor: number | null;
      unitPriceMaxMinor: number | null;
      chargesTotalMinor: number;
    }>;
    credits: Array<{
      id: string;
      amountMinor: number;
      currencyCode: string;
      reason: string;
      branch: { id: string; name: string } | null;
      issuedAt: string;
    }>;
    payments: Array<{
      id: string;
      paymentReference: string;
      providerCode: string;
      amountMinor: number;
      currencyCode: string;
      status: string;
      verifiedEvidenceReference: string | null;
      failureReason: string | null;
      initiatedAt: string;
      resolvedAt: string | null;
    }>;
    ledgerEntries: Array<{
      id: string;
      entryType: string;
      amountMinor: number;
      currencyCode: string;
      description: string;
      sourceReference: string;
      branchName: string | null;
      occurredAt: string;
    }>;
    documents: Array<{
      id: string;
      documentType: string;
      documentNumber: string;
      currencyCode: string;
      studentCountSnapshot: number;
      chargesTotalMinor: number;
      creditsTotalMinor: number;
      paymentsTotalMinor: number;
      balanceDueMinor: number;
      availableCreditMinor: number;
      snapshotJson: Record<string, unknown>;
      issuedAt: string;
    }>;
  }>;
}

export default function OrganizationConsolePage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [branches, setBranches] = useState<BranchItem[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [accounts, setAccounts] = useState<AccountItem[]>([]);
  const [billing, setBilling] = useState<OrgBillingOverviewDto | null>(null);
  const [selectedPeriodId, setSelectedPeriodId] = useState("");
  const [selectedDocument, setSelectedDocument] = useState<
    OrgBillingOverviewDto["periods"][number]["documents"][number] | null
  >(null);

  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  const [activeTab, setActiveTab] = useState<"overview" | "branches" | "staff" | "billing">(
    "overview",
  );
  const [branchSearch, setBranchSearch] = useState("");
  const [staffSearch, setStaffSearch] = useState("");
  const [staffStatusFilter, setStaffStatusFilter] = useState("ALL");

  const [createBranchOpen, setCreateBranchOpen] = useState(false);
  const [inviteStaffOpen, setInviteStaffOpen] = useState(false);
  const [payModalOpen, setPayModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [branchName, setBranchName] = useState("");
  const [branchCode, setBranchCode] = useState("");
  const [branchSlug, setBranchSlug] = useState("");
  const [entryMode, setEntryMode] = useState<"CLASS_TEACHER" | "SUBJECT_TEACHER">("SUBJECT_TEACHER");
  const [approvalMode, setApprovalMode] = useState<"DIRECT_PUBLISH" | "REQUIRES_APPROVAL">(
    "REQUIRES_APPROVAL",
  );

  const [staffName, setStaffName] = useState("");
  const [staffBranchId, setStaffBranchId] = useState("");
  const [staffRoleId, setStaffRoleId] = useState("");
  const [staffTempPassword, setStaffTempPassword] = useState("");

  const [payAmountMajor, setPayAmountMajor] = useState("");
  const [payProvider, setPayProvider] = useState("MANUAL_BANK_TRANSFER");

  const [bpName, setBpName] = useState("");
  const [bpEmail, setBpEmail] = useState("");
  const [bpPhone, setBpPhone] = useState("");
  const [bpStreet, setBpStreet] = useState("");
  const [bpCity, setBpCity] = useState("");
  const [bpState, setBpState] = useState("");

  const refreshOrgWorkspace = useCallback(async () => {
    const [bRes, rRes, aRes, billRes] = await Promise.all([
      apiFetch<{ branches: BranchItem[] }>("/api/v1/branches"),
      apiFetch<{ roles: RoleItem[] }>("/api/v1/access-control/roles"),
      apiFetch<{ accounts: AccountItem[] }>("/api/v1/accounts"),
      apiFetch<OrgBillingOverviewDto>("/api/v1/saas/org/billing").catch(() => null),
    ]);
    setBranches(bRes.branches);
    setRoles(rRes.roles);
    setAccounts(aRes.accounts);
    if (billRes) {
      setBilling(billRes);
      if (!selectedPeriodId && billRes.periods[0]) {
        setSelectedPeriodId(billRes.periods[0].id);
      }
      if (billRes.billingProfile) {
        setBpName(billRes.billingProfile.billingName);
        setBpEmail(billRes.billingProfile.billingEmail ?? "");
        setBpPhone(billRes.billingProfile.billingPhone ?? "");
        setBpStreet(billRes.billingProfile.streetAddress ?? "");
        setBpCity(billRes.billingProfile.city ?? "");
        setBpState(billRes.billingProfile.stateOrRegion ?? "");
      } else {
        setBpName(billRes.organization.name);
      }
    }
    if (!staffBranchId && bRes.branches[0]) {
      setStaffBranchId(bRes.branches[0].id);
    }
  }, [staffBranchId, selectedPeriodId]);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        if (res.account.scopeType === "ORGANIZATION") {
          await refreshOrgWorkspace();
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, refreshOrgWorkspace]);

  const handleCreateBranch = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ branch: BranchItem }>("/api/v1/branches", {
        method: "POST",
        body: JSON.stringify({
          name: branchName,
          code: branchCode,
          slug: branchSlug,
          resultEntryMode: entryMode,
          approvalMode,
        }),
      });
      setNotice(`Branch "${res.branch.name}" provisioned with atomic settings and system roles.`);
      setBranchName("");
      setBranchCode("");
      setBranchSlug("");
      setCreateBranchOpen(false);
      await refreshOrgWorkspace();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create branch");
    }
  };

  const handleCreateBranchAccount = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ account: AccountItem }>("/api/v1/accounts", {
        method: "POST",
        body: JSON.stringify({
          fullName: staffName,
          scopeType: "BRANCH",
          branchId: staffBranchId,
          roleIds: [staffRoleId],
          password: staffTempPassword,
        }),
      });
      setNotice(`Created branch user @${res.account.username} (active).`);
      setStaffName("");
      setStaffTempPassword("");
      setInviteStaffOpen(false);
      await refreshOrgWorkspace();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create branch account");
    }
  };

  const handleToggleAccountStatus = async (acc: AccountItem) => {
    setError(null);
    setNotice(null);
    const nextStatus = acc.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    try {
      await apiFetch(`/api/v1/accounts/${acc.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(`Updated @${acc.username} status to ${nextStatus}.`);
      await refreshOrgWorkspace();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update account status");
    }
  };

  const handleIssueInvoiceSnapshot = async (periodId: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ document: { documentNumber: string } }>(
        `/api/v1/saas/org/billing/periods/${periodId}/invoices`,
        {
          method: "POST",
          body: JSON.stringify({ documentType: "INVOICE" }),
        },
      );
      setNotice(
        `Issued immutable billing invoice snapshot ${res.document.documentNumber}. Future enrollments will generate incremental statement updates without rewriting this invoice.`,
      );
      await refreshOrgWorkspace();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to issue invoice");
    }
  };

  const handleInitiatePayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!activePeriod) return;
    setError(null);
    setNotice(null);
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
      setNotice(
        res.initiation?.instructions ??
          `Payment reference ${res.payment.paymentReference} created (PENDING verification).`,
      );
      await refreshOrgWorkspace();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Payment initiation failed",
      );
    }
  };

  const handleSaveBillingProfile = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/saas/billing-profile", {
        method: "PUT",
        body: JSON.stringify({
          billingName: bpName,
          billingEmail: bpEmail || null,
          billingPhone: bpPhone || null,
          streetAddress: bpStreet || null,
          city: bpCity || null,
          stateOrRegion: bpState || null,
          countryCode: "NG",
        }),
      });
      setProfileModalOpen(false);
      setNotice("Organization billing profile updated.");
      await refreshOrgWorkspace();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update billing profile");
    }
  };

  const activePeriod =
    billing?.periods.find((p) => p.id === selectedPeriodId) ?? billing?.periods[0] ?? null;

  const filteredBranches = branches.filter(
    (b) =>
      !branchSearch ||
      b.name.toLowerCase().includes(branchSearch.toLowerCase()) ||
      b.code.toLowerCase().includes(branchSearch.toLowerCase()) ||
      b.slug.toLowerCase().includes(branchSearch.toLowerCase()),
  );

  const filteredAccounts = accounts.filter((a) => {
    const matchesSearch =
      !staffSearch ||
      a.fullName.toLowerCase().includes(staffSearch.toLowerCase()) ||
      a.username.toLowerCase().includes(staffSearch.toLowerCase());
    const matchesStatus =
      staffStatusFilter === "ALL" || a.status === staffStatusFilter;
    return matchesSearch && matchesStatus;
  });

  const branchesPagination = usePagination(filteredBranches, 10);
  const accountsPagination = usePagination(filteredAccounts, 10);
  const docsPagination = usePagination(activePeriod?.documents ?? [], 10);
  const ledgerPagination = usePagination(activePeriod?.ledgerEntries ?? [], 10);
  const paymentsPagination = usePagination(activePeriod?.payments ?? [], 10);

  if (loading) {
    return (
      <AppShell activeNav="org" account={account}>
        <p className="text-sm text-[var(--text-muted)]">Loading Organization Owner console...</p>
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

  const branchRolesForSelection = roles.filter(
    (r) => r.scopeType === "BRANCH" && r.branchId === staffBranchId,
  );
  const activeBranches = branches.filter((b) => b.status === "ACTIVE");
  const suspendedAccounts = accounts.filter((a) => a.status === "SUSPENDED");
  const approvalBranchesCount = branches.filter(
    (b) => b.branchSettings?.approvalMode === "REQUIRES_APPROVAL",
  ).length;

  const attentionItems = [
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
            actionLabel: "Open Billing",
            onAction: () => setActiveTab("billing"),
          },
        ]
      : []),
    ...branches
      .filter((b) => !b.branchSettings || b.status !== "ACTIVE")
      .map((b) => ({
        id: `branch-${b.id}`,
        title: `Branch review needed — ${b.name}`,
        subtitle: `Status: ${b.status} · Code: ${b.code}`,
        badge: b.status,
        tone: "warning" as const,
        actionLabel: "View Branches",
        onAction: () => setActiveTab("branches"),
      })),
  ];

  return (
    <AppShell activeNav="org" account={account}>
      <PageHeader
        breadcrumbs={[account?.organizationName ?? "Organization", "Organization Overview"]}
        title={`Welcome back, ${account?.fullName ?? "Organization Owner"}`}
        subtitle={`Cross-branch visibility across ${branches.length} branches — sessions and terms are managed independently per branch, with consolidated per-student term billing.`}
        meta={<StatusBadge tone="lime">ORGANIZATION OWNER</StatusBadge>}
        actions={
          <>
            <SecondaryButton type="button" onClick={() => setActiveTab("billing")}>
              <CreditCard className="w-3.5 h-3.5" />
              <span>Billing &amp; Statements</span>
            </SecondaryButton>
            <SecondaryButton type="button" onClick={() => setInviteStaffOpen(true)}>
              <UserPlus className="w-3.5 h-3.5" />
              <span>Issue Branch Account</span>
            </SecondaryButton>
            <PrimaryButton type="button" onClick={() => setCreateBranchOpen(true)}>
              <Plus className="w-3.5 h-3.5" />
              <span>Create Branch</span>
            </PrimaryButton>
          </>
        }
      />

      {/* Navigation Pills */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
        {(
          [
            { id: "overview", label: "Overview" },
            { id: "branches", label: `Branches (${branches.length})` },
            { id: "staff", label: `Scoped Staff (${accounts.length})` },
            { id: "billing", label: `Billing & Statements (${billing?.periods.length ?? 0})` },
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

      {/* Stitch 4-Card KPI Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Branches"
          value={branches.length}
          subtext={`${activeBranches.length} active · independent calendars`}
          icon={<Building2 className="w-4 h-4" />}
        />
        <KpiCard
          label="Scoped Staff Accounts"
          value={accounts.length}
          subtext={`${accounts.length - suspendedAccounts.length} active · ${suspendedAccounts.length} suspended`}
          icon={<Users className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Approval-Gated Branches"
          value={approvalBranchesCount}
          subtext={`${branches.length - approvalBranchesCount} direct-publish branches`}
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Term Billing Balance"
          value={
            activePeriod
              ? formatMinorCurrency(activePeriod.outstandingBalanceMinor, activePeriod.currencyCode)
              : "—"
          }
          subtext={
            activePeriod
              ? `${activePeriod.displayName} · ${activePeriod.registeredStudentsCount} student(s)`
              : "Per-student, per-term billing"
          }
          icon={<AlertTriangle className="w-4 h-4" />}
          tone={activePeriod && activePeriod.outstandingBalanceMinor > 0 ? "warning" : "default"}
        />
      </section>

      {activeTab === "overview" && (
        <div className="space-y-6">
          <SectionCard
            title={
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold">Attention required</h2>
                {attentionItems.length > 0 && (
                  <StatusBadge tone="warning">{attentionItems.length} items</StatusBadge>
                )}
              </div>
            }
            description="Items needing organization owner or branch administrator follow-up."
            noPadding
          >
            {attentionItems.length === 0 ? (
              <div className="px-5 py-6 text-xs text-[var(--text-muted)]">
                All branches have configured policies, issued accounts are active, and billing balances
                are settled.
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {attentionItems.map((item) => (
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
                    <SecondaryButton type="button" onClick={item.onAction}>
                      {item.actionLabel}
                    </SecondaryButton>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <SectionCard
              title="Branch overview"
              description="Each branch manages its academic session and term calendar independently."
              className="lg:col-span-2"
              noPadding
              actions={
                <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                  {activeBranches.length} active branches
                </span>
              }
            >
              {branches.length === 0 ? (
                <div className="p-6">
                  <EmptyState
                    icon={<Building2 className="w-5 h-5" />}
                    title="No school branches yet"
                    description="Create your first branch to initialize result policies and roles."
                    action={
                      <PrimaryButton type="button" onClick={() => setCreateBranchOpen(true)}>
                        Create First Branch
                      </PrimaryButton>
                    }
                  />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Branch</th>
                        <th className="px-5 py-3">Code</th>
                        <th className="px-5 py-3">Entry Policy</th>
                        <th className="px-5 py-3">Approval</th>
                        <th className="px-5 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {branches.map((branch) => (
                        <tr key={branch.id} className="hover:bg-[var(--bg-surface-container)]/50">
                          <td className="px-5 py-3.5">
                            <p className="font-semibold">{branch.name}</p>
                            <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                              /{branch.slug}
                            </p>
                          </td>
                          <td className="px-5 py-3.5 font-mono-tabular text-xs">{branch.code}</td>
                          <td className="px-5 py-3.5">
                            <StatusBadge status={branch.branchSettings?.resultEntryMode}>
                              {branch.branchSettings?.resultEntryMode ?? "UNSET"}
                            </StatusBadge>
                          </td>
                          <td className="px-5 py-3.5 font-mono-tabular text-xs">
                            {branch.branchSettings?.approvalMode ?? "—"}
                          </td>
                          <td className="px-5 py-3.5">
                            <StatusBadge status={branch.status} dot>
                              {branch.status}
                            </StatusBadge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>

            <SectionCard
              title="Current Term Billing Summary"
              description="Per-student, per-term organization billing"
              actions={<CreditCard className="w-4 h-4 text-[var(--text-muted)]" />}
            >
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] space-y-2">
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
                        ? formatMinorCurrency(activePeriod.chargesTotalMinor, activePeriod.currencyCode)
                        : "—"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--text-muted)]">Outstanding Balance</span>
                    <span className="font-mono-tabular font-bold">
                      {activePeriod
                        ? formatMinorCurrency(
                            activePeriod.outstandingBalanceMinor,
                            activePeriod.currencyCode,
                          )
                        : "—"}
                    </span>
                  </div>
                </div>
                <PrimaryButton
                  type="button"
                  onClick={() => setActiveTab("billing")}
                  className="w-full"
                >
                  Open Billing &amp; Statements
                </PrimaryButton>
              </div>
            </SectionCard>
          </div>
        </div>
      )}

      {activeTab === "branches" && (
        <SectionCard
          title={`Branches Directory (${filteredBranches.length})`}
          description="Manage and monitor all branches under your organization."
          noPadding
          actions={
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={branchSearch}
                onChange={(e) => setBranchSearch(e.target.value)}
                placeholder="Search branch name or code..."
                className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
              />
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3">Branch</th>
                  <th className="px-5 py-3">Code</th>
                  <th className="px-5 py-3">Entry Mode</th>
                  <th className="px-5 py-3">Cumulative Policy</th>
                  <th className="px-5 py-3">Annual Mode</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {branchesPagination.paginatedItems.map((branch) => (
                  <tr key={branch.id} className="hover:bg-[var(--bg-surface-container)]/50">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold">{branch.name}</p>
                      <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                        {branch.slug}
                      </p>
                    </td>
                    <td className="px-5 py-3.5 font-mono-tabular text-xs">{branch.code}</td>
                    <td className="px-5 py-3.5 font-mono-tabular text-xs">
                      {branch.branchSettings?.resultEntryMode ?? "—"}
                    </td>
                    <td className="px-5 py-3.5 font-mono-tabular text-xs">
                      {branch.branchSettings?.cumulativeVisibilityMode ?? "—"}
                    </td>
                    <td className="px-5 py-3.5 font-mono-tabular text-xs">
                      {branch.branchSettings?.annualResultMode ?? "—"}
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={branch.status} dot>
                        {branch.status}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination
            page={branchesPagination.page}
            pageSize={branchesPagination.pageSize}
            totalItems={branchesPagination.totalItems}
            totalPages={branchesPagination.totalPages}
            startItem={branchesPagination.startItem}
            endItem={branchesPagination.endItem}
            onPageChange={branchesPagination.setPage}
            onPageSizeChange={branchesPagination.setPageSize}
          />
        </SectionCard>
      )}

      {activeTab === "staff" && (
        <SectionCard
          title={`Scoped User Accounts (${filteredAccounts.length})`}
          description="Organization & branch-scoped user accounts and credential lifecycle controls."
          noPadding
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-56">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={staffSearch}
                  onChange={(e) => setStaffSearch(e.target.value)}
                  placeholder="Search name or @username..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                />
              </div>
              <select
                value={staffStatusFilter}
                onChange={(e) => setStaffStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
              >
                <option value="ALL">Status: All</option>
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended</option>
              </select>
            </div>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3">Full Name</th>
                  <th className="px-5 py-3">Username</th>
                  <th className="px-5 py-3">Scope</th>
                  <th className="px-5 py-3">Roles</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {accountsPagination.paginatedItems.map((acc) => (
                  <tr key={acc.id} className="hover:bg-[var(--bg-surface-container)]/50">
                    <td className="px-5 py-3.5 font-semibold">{acc.fullName}</td>
                    <td className="px-5 py-3.5 font-mono-tabular text-xs text-[var(--text-muted)]">
                      @{acc.username}
                    </td>
                    <td className="px-5 py-3.5 font-mono-tabular text-xs">{acc.scopeType}</td>
                    <td className="px-5 py-3.5 text-xs">
                      {acc.accountRoles.map((ar) => ar.role.name).join(", ") || "—"}
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={acc.status} dot>
                        {acc.status}
                      </StatusBadge>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {acc.id !== account?.id && (
                        <SecondaryButton
                          type="button"
                          onClick={() => void handleToggleAccountStatus(acc)}
                          className="py-1 px-2.5 text-[11px]"
                        >
                          {acc.status === "SUSPENDED" ? "Activate" : "Suspend"}
                        </SecondaryButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination
            page={accountsPagination.page}
            pageSize={accountsPagination.pageSize}
            totalItems={accountsPagination.totalItems}
            totalPages={accountsPagination.totalPages}
            startItem={accountsPagination.startItem}
            endItem={accountsPagination.endItem}
            onPageChange={accountsPagination.setPage}
            onPageSizeChange={accountsPagination.setPageSize}
          />
        </SectionCard>
      )}

      {activeTab === "billing" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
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
              className="lg:col-span-8"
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

                  {/* Branch Breakdown Table */}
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

            {/* Billing Profile Card (Stitch Section 5) */}
            <SectionCard
              title="Billing Information"
              description="Appears on issued organization invoices & receipts."
              className="lg:col-span-4"
              actions={
                <SecondaryButton type="button" onClick={() => setProfileModalOpen(true)}>
                  Edit
                </SecondaryButton>
              }
            >
              <dl className="space-y-3 text-xs">
                <div>
                  <dt className="text-[var(--text-muted)]">Organization Billing Name</dt>
                  <dd className="font-semibold mt-0.5">
                    {billing?.billingProfile?.billingName ??
                      billing?.organization.name ??
                      account?.organizationName}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">Billing Email</dt>
                  <dd className="font-mono-tabular mt-0.5">
                    {billing?.billingProfile?.billingEmail ?? "Not set"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">Billing Address</dt>
                  <dd className="text-[var(--text-muted)] mt-0.5">
                    {[
                      billing?.billingProfile?.streetAddress,
                      billing?.billingProfile?.city,
                      billing?.billingProfile?.stateOrRegion,
                    ]
                      .filter(Boolean)
                      .join(", ") || "Not set"}
                  </dd>
                </div>
                <div className="pt-2 border-t border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)]">
                  Online payment gateway not yet selected. Initiated payments create verifiable bank
                  transfer references confirmed by Platform Administration.
                </div>
              </dl>
            </SectionCard>
          </div>

          {activePeriod && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <SectionCard
                title={`Issued Invoices & Receipts (${activePeriod.documents.length})`}
                description="Historically immutable financial documents preserved across new enrollments."
                noPadding
              >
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
              </SectionCard>

              <SectionCard
                title={`Financial Ledger (${activePeriod.ledgerEntries.length})`}
                description="Append-only transaction log covering enrollment charges, credits, and payments."
                noPadding
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-2.5">Type</th>
                        <th className="px-4 py-2.5">Description</th>
                        <th className="px-4 py-2.5 text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {ledgerPagination.paginatedItems.map((le) => (
                        <tr key={le.id}>
                          <td className="px-4 py-2.5 font-mono-tabular">
                            <StatusBadge status={le.entryType}>{le.entryType}</StatusBadge>
                          </td>
                          <td className="px-4 py-2.5">
                            <p>{le.description}</p>
                            <p className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                              {le.sourceReference} · {le.occurredAt.slice(0, 10)}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold">
                            {formatMinorCurrency(le.amountMinor, le.currencyCode)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  page={ledgerPagination.page}
                  pageSize={ledgerPagination.pageSize}
                  totalItems={ledgerPagination.totalItems}
                  totalPages={ledgerPagination.totalPages}
                  startItem={ledgerPagination.startItem}
                  endItem={ledgerPagination.endItem}
                  onPageChange={ledgerPagination.setPage}
                  onPageSizeChange={ledgerPagination.setPageSize}
                />
              </SectionCard>

              <SectionCard
                title={`Payment History (${activePeriod.payments.length})`}
                description="Initiated transfer references and verified payment settlements for this term."
                className="lg:col-span-2"
                noPadding
              >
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
              </SectionCard>
            </div>
          )}
        </div>
      )}

      {/* Create Branch Modal */}
      <ModalDialog
        open={createBranchOpen}
        onClose={() => setCreateBranchOpen(false)}
        title="Create School Branch"
        subtitle="Provisions atomic BranchSettings and canonical branch roles automatically."
      >
        <form onSubmit={handleCreateBranch} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Branch Name</label>
              <input
                type="text"
                required
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="Lekki Campus"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Code</label>
              <input
                type="text"
                required
                value={branchCode}
                onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                placeholder="LEKKI"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Slug</label>
            <input
              type="text"
              required
              value={branchSlug}
              onChange={(e) => setBranchSlug(e.target.value.toLowerCase())}
              placeholder="lekki-campus"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Result Entry Mode</label>
              <select
                value={entryMode}
                onChange={(e) => setEntryMode(e.target.value as "CLASS_TEACHER" | "SUBJECT_TEACHER")}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="CLASS_TEACHER">CLASS_TEACHER</option>
                <option value="SUBJECT_TEACHER">SUBJECT_TEACHER</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Approval Workflow</label>
              <select
                value={approvalMode}
                onChange={(e) => setApprovalMode(e.target.value as "DIRECT_PUBLISH" | "REQUIRES_APPROVAL")}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="DIRECT_PUBLISH">DIRECT_PUBLISH</option>
                <option value="REQUIRES_APPROVAL">REQUIRES_APPROVAL</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateBranchOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Provision Branch</PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Invite Staff Modal */}
      <ModalDialog
        open={inviteStaffOpen}
        onClose={() => setInviteStaffOpen(false)}
        title="Create Branch Staff Account"
        subtitle="Provisions an active scoped branch account ready for immediate sign-in."
      >
        <form onSubmit={handleCreateBranchAccount} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Full Name</label>
            <input
              type="text"
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="Staff Full Name"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Target Branch</label>
              <select
                required
                value={staffBranchId}
                onChange={(e) => {
                  setStaffBranchId(e.target.value);
                  setStaffRoleId("");
                }}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="">Select branch...</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Branch Role</label>
              <select
                required
                value={staffRoleId}
                onChange={(e) => setStaffRoleId(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="">Select branch role...</option>
                {branchRolesForSelection.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={staffTempPassword}
              onChange={(e) => setStaffTempPassword(e.target.value)}
              placeholder="Password"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setInviteStaffOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Issue Account</PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Initiate Payment Modal */}
      <ModalDialog
        open={payModalOpen}
        onClose={() => setPayModalOpen(false)}
        title="Initiate Billing Payment"
        subtitle="Creates a pending payment reference. Balances decrease only after verified settlement."
      >
        <form onSubmit={handleInitiatePayment} className="space-y-4">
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
            <label className="text-xs font-semibold">Amount ({activePeriod?.currencyCode ?? "NGN"})</label>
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
            <PrimaryButton type="submit">Create Payment Reference</PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Billing Profile Modal */}
      <ModalDialog
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        title="Update Organization Billing Profile"
      >
        <form onSubmit={handleSaveBillingProfile} className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Legal Billing Name</label>
            <input
              type="text"
              required
              value={bpName}
              onChange={(e) => setBpName(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Billing Email</label>
              <input
                type="email"
                value={bpEmail}
                onChange={(e) => setBpEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Phone</label>
              <input
                type="text"
                value={bpPhone}
                onChange={(e) => setBpPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Street Address</label>
            <input
              type="text"
              value={bpStreet}
              onChange={(e) => setBpStreet(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              value={bpCity}
              onChange={(e) => setBpCity(e.target.value)}
              placeholder="City"
              className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
            <input
              type="text"
              value={bpState}
              onChange={(e) => setBpState(e.target.value)}
              placeholder="State / Region"
              className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setProfileModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Save Billing Profile</PrimaryButton>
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
