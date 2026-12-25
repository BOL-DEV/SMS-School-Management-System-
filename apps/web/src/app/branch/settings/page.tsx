"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BRANCH_ADMIN_PERMISSION_DEFINITIONS,
  type AuthAccountDto,
} from "@bolxolve/contracts";
import { KeyRound, Pencil, Plus, Save, Search, Settings2, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  BRANCH_PERMISSION_PRESETS,
  PermissionSelector,
  filterPresetsByAllowedKeys,
} from "@/components/ui/permission-selector";
import {
  EmptyState,
  ModalDialog,
  PageHeader,
  PageLoadingState,
  PasswordInput,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import { UsernameInput } from "@/components/ui/username-input";
import { useToast } from "@/components/ui/toast";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";

interface BranchSettingsDto {
  resultEntryMode: "CLASS_TEACHER" | "SUBJECT_TEACHER";
  approvalMode: "DIRECT_PUBLISH" | "REQUIRES_APPROVAL";
  cumulativeVisibilityMode: "AFTER_EACH_TERM_PUBLICATION" | "MANUAL_RELEASE" | "ANNUAL_ONLY";
  annualResultMode: "REQUIRED" | "OPTIONAL";
  allowSingleTermCumulative: boolean;
  resultUploadOpen: boolean;
  showSubjectPosition: boolean;
  showClassPosition: boolean;
  admissionNumberPrefix?: string | null;
  principalSignatoryAccountId?: string | null;
  eligibleSignatories?: Array<{
    id: string;
    username: string;
    fullName: string;
    signatureUrl: string | null;
  }>;
}

interface BranchAdminAccountItem {
  id: string;
  username: string;
  fullName: string;
  email: string | null;
  scopeType: "BRANCH";
  status: string;
  teacherProfile?: { id: string } | null;
  studentPortalAccount?: { id: string } | null;
  accountRoles: Array<{
    role: {
      id: string;
      name: string;
      rolePermissions?: Array<{ permission: { key: string } }>;
    };
  }>;
}

export default function BranchSettingsPage() {
  const router = useRouter();
  const feedback = useToast();

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [settings, setSettings] = useState<BranchSettingsDto | null>(null);
  const [initialSettings, setInitialSettings] = useState<BranchSettingsDto | null>(null);
  const [branchAccounts, setBranchAccounts] = useState<BranchAdminAccountItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [togglingUploadWindow, setTogglingUploadWindow] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "SUSPENDED">("ALL");

  const [createAdminOpen, setCreateAdminOpen] = useState(false);
  const [adminFullName, setAdminFullName] = useState("");
  const [adminUsername, setAdminUsername] = useState("");
  const [adminUsernameValid, setAdminUsernameValid] = useState(true);
  const [adminRoleName, setAdminRoleName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminPermKeys, setAdminPermKeys] = useState<string[]>([]);

  const [editAdminTarget, setEditAdminTarget] = useState<BranchAdminAccountItem | null>(null);
  const [editAdminFullName, setEditAdminFullName] = useState("");
  const [editAdminRoleName, setEditAdminRoleName] = useState("");
  const [editAdminEmail, setEditAdminEmail] = useState("");
  const [editAdminPermKeys, setEditAdminPermKeys] = useState<string[]>([]);

  const [resetTarget, setResetTarget] = useState<BranchAdminAccountItem | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [submittingAdmin, setSubmittingAdmin] = useState(false);

  const loadSettingsData = useCallback(async (branchId: string) => {
    const [settingsRes, accountsRes] = await Promise.allSettled([
      apiFetch<{ settings: BranchSettingsDto }>(`/api/v1/branches/${branchId}/settings`),
      apiFetch<{ accounts: BranchAdminAccountItem[] }>(`/api/v1/accounts?branchId=${branchId}`),
    ]);

    if (settingsRes.status === "fulfilled") {
      setSettings(settingsRes.value.settings);
      setInitialSettings(settingsRes.value.settings);
    }
    if (accountsRes.status === "fulfilled") {
      setBranchAccounts(accountsRes.value.accounts);
    }
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        if (res.account.scopeType === "BRANCH" && res.account.branchId) {
          await loadSettingsData(res.account.branchId);
        }
        if (active) setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          router.replace("/login");
          return;
        }
        feedback.error(err instanceof ApiClientError ? err.message : "Failed to load branch settings");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router, loadSettingsData, feedback]);

  const adminAccounts = branchAccounts.filter(
    (a) => !a.teacherProfile && !a.studentPortalAccount,
  );
  const filteredAdmins = adminAccounts.filter((adm) => {
    if (statusFilter !== "ALL" && adm.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const roleNames = adm.accountRoles.map((ar) => ar.role.name).join(" ").toLowerCase();
    return (
      adm.fullName.toLowerCase().includes(q) ||
      adm.username.toLowerCase().includes(q) ||
      (adm.email ?? "").toLowerCase().includes(q) ||
      roleNames.includes(q)
    );
  });
  const adminsPagination = usePagination(filteredAdmins, 10);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!account?.branchId || !settings) return;
    setSavingPolicy(true);
    try {
      const res = await apiFetch<{ settings: BranchSettingsDto }>(
        `/api/v1/branches/${account.branchId}/settings`,
        {
          method: "PUT",
          body: JSON.stringify({
            resultEntryMode: settings.resultEntryMode,
            approvalMode: settings.approvalMode,
            cumulativeVisibilityMode: settings.cumulativeVisibilityMode,
            annualResultMode: settings.annualResultMode,
            allowSingleTermCumulative: settings.allowSingleTermCumulative,
            showSubjectPosition: settings.showSubjectPosition,
            showClassPosition: settings.showClassPosition,
            admissionNumberPrefix: settings.admissionNumberPrefix?.trim() || null,
            principalSignatoryAccountId: settings.principalSignatoryAccountId ?? null,
          }),
        },
      );
      const merged: BranchSettingsDto = {
        ...res.settings,
        eligibleSignatories: settings.eligibleSignatories,
      };
      setSettings(merged);
      setInitialSettings(merged);
      const meRes = await apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me");
      setAccount(meRes.account);
      feedback.success("Branch result policy and signatory designation saved.");
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to save branch settings");
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleToggleUploadWindow = async () => {
    if (!account?.branchId || !settings || !canEditPolicy || togglingUploadWindow) return;
    const nextOpen = !settings.resultUploadOpen;
    setTogglingUploadWindow(true);
    try {
      const res = await apiFetch<{ settings: BranchSettingsDto }>(
        `/api/v1/branches/${account.branchId}/settings`,
        {
          method: "PUT",
          body: JSON.stringify({
            resultUploadOpen: nextOpen,
          }),
        },
      );
      setSettings((prev) =>
        prev ? { ...prev, resultUploadOpen: res.settings.resultUploadOpen } : prev,
      );
      setInitialSettings((prev) =>
        prev ? { ...prev, resultUploadOpen: res.settings.resultUploadOpen } : prev,
      );
      feedback.success(
        res.settings.resultUploadOpen
          ? "Result upload window opened. Teachers can now enter, edit & submit scores."
          : "Result upload window closed. Score uploads are now locked.",
      );
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to update result upload window",
      );
    } finally {
      setTogglingUploadWindow(false);
    }
  };

  const assignableBranchPerms = BRANCH_ADMIN_PERMISSION_DEFINITIONS.filter((p) =>
    account?.permissions.includes(p.key),
  );
  const canEditPolicy = Boolean(
    account?.permissions.includes("branch_settings.manage") ||
      account?.permissions.includes("branches.update"),
  );
  const canCreateAdmin = Boolean(account?.permissions.includes("accounts.create"));
  const canEditAdmin = Boolean(account?.permissions.includes("accounts.update"));
  const canSuspendAdmin = Boolean(account?.permissions.includes("accounts.suspend"));

  const handleCreateBranchAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!account?.branchId) return;
    if (adminPermKeys.length === 0) {
      feedback.error("Select at least one permission.");
      return;
    }
    setSubmittingAdmin(true);
    try {
      const res = await apiFetch<{ account: BranchAdminAccountItem }>("/api/v1/accounts", {
        method: "POST",
        body: JSON.stringify({
          fullName: adminFullName.trim(),
          ...(adminUsername.trim() ? { username: adminUsername.trim() } : {}),
          roleName: adminRoleName.trim(),
          ...(adminEmail.trim() ? { email: adminEmail.trim() } : {}),
          password: adminPassword,
          scopeType: "BRANCH",
          branchId: account.branchId,
          permissionKeys: adminPermKeys,
        }),
      });
      feedback.success(`Created branch administrator ${res.account.fullName} (${res.account.username}).`);
      setCreateAdminOpen(false);
      setAdminFullName("");
      setAdminUsername("");
      setAdminRoleName("");
      setAdminEmail("");
      setAdminPassword("");
      setAdminPermKeys([]);
      await loadSettingsData(account.branchId);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to create administrator");
    } finally {
      setSubmittingAdmin(false);
    }
  };

  const openEditBranchAdmin = (acc: BranchAdminAccountItem) => {
    const primaryRole = acc.accountRoles[0]?.role;
    const keys = Array.from(
      new Set(
        acc.accountRoles.flatMap((ar) =>
          (ar.role.rolePermissions ?? []).map((rp) => rp.permission.key),
        ),
      ),
    );
    setEditAdminTarget(acc);
    setEditAdminFullName(acc.fullName);
    setEditAdminRoleName(primaryRole?.name ?? "");
    setEditAdminEmail(acc.email ?? "");
    setEditAdminPermKeys(keys);
  };

  const handleUpdateBranchAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!editAdminTarget || !account?.branchId) return;
    if (editAdminPermKeys.length === 0) {
      feedback.error("Select at least one permission.");
      return;
    }
    setSubmittingAdmin(true);
    try {
      await apiFetch(`/api/v1/accounts/${editAdminTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          fullName: editAdminFullName.trim(),
          roleName: editAdminRoleName.trim(),
          email: editAdminEmail.trim() || null,
          permissionKeys: editAdminPermKeys,
        }),
      });
      feedback.success(`Updated ${editAdminFullName.trim()}.`);
      setEditAdminTarget(null);
      await loadSettingsData(account.branchId);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to update administrator");
    } finally {
      setSubmittingAdmin(false);
    }
  };

  const handleToggleStatus = async (acc: BranchAdminAccountItem) => {
    if (!account?.branchId) return;
    const nextStatus = acc.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    try {
      await apiFetch(`/api/v1/accounts/${acc.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      feedback.success(`${acc.fullName} is now ${nextStatus}.`);
      await loadSettingsData(account.branchId);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to update status");
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget || resetPassword.length < 8) return;
    setSubmittingAdmin(true);
    try {
      await apiFetch(`/api/v1/accounts/${resetTarget.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ newPassword: resetPassword }),
      });
      feedback.success(`Password updated for ${resetTarget.fullName}.`);
      setResetTarget(null);
      setResetPassword("");
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to reset password");
    } finally {
      setSubmittingAdmin(false);
    }
  };

  if (loading) {
    return (
      <AppShell activeNav="branch-settings" account={account}>
        <PageLoadingState label="Loading Branch Settings..." />
      </AppShell>
    );
  }

  if (account && account.scopeType !== "BRANCH") {
    return (
      <AppShell activeNav="branch-settings" account={account}>
        <SectionCard title="Branch Account Required">
          <Link href={routePathForAccount(account)}>
            <PrimaryButton type="button">Go to Your Workspace</PrimaryButton>
          </Link>
        </SectionCard>
      </AppShell>
    );
  }

  const isPolicyDirty = Boolean(
    settings &&
      initialSettings &&
      (settings.resultEntryMode !== initialSettings.resultEntryMode ||
        settings.approvalMode !== initialSettings.approvalMode ||
        settings.showSubjectPosition !== initialSettings.showSubjectPosition ||
        settings.showClassPosition !== initialSettings.showClassPosition ||
        (settings.admissionNumberPrefix ?? "") !==
          (initialSettings.admissionNumberPrefix ?? "") ||
        (settings.principalSignatoryAccountId ?? null) !==
          (initialSettings.principalSignatoryAccountId ?? null)),
  );

  const isEditAdminDirty = (() => {
    if (!editAdminTarget) return false;
    const initialRoleName = editAdminTarget.accountRoles[0]?.role.name ?? "";
    const initialKeys = Array.from(
      new Set(
        editAdminTarget.accountRoles.flatMap((ar) =>
          (ar.role.rolePermissions ?? []).map((rp) => rp.permission.key),
        ),
      ),
    )
      .sort()
      .join(",");
    return (
      editAdminFullName.trim() !== editAdminTarget.fullName.trim() ||
      editAdminRoleName.trim() !== initialRoleName.trim() ||
      editAdminEmail.trim() !== (editAdminTarget.email ?? "").trim() ||
      [...editAdminPermKeys].sort().join(",") !== initialKeys
    );
  })();

  return (
    <AppShell activeNav="branch-settings" account={account}>
      <PageHeader
        breadcrumbs={[account?.organizationName ?? "Organization", account?.branchName ?? "Branch", "Settings"]}
        title="Branch Settings"
        subtitle="Configure result-entry and cumulative policies alongside non-teaching branch administrator access."
      />

      {settings && (
        <div className="space-y-6">
          <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-sm font-semibold">Result Upload Window</h2>
                <StatusBadge tone={settings.resultUploadOpen ? "success" : "warning"} dot>
                  Upload Window: {settings.resultUploadOpen ? "OPEN" : "CLOSED"}
                </StatusBadge>
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                {settings.resultUploadOpen
                  ? "Teachers can currently enter, edit, and submit term scores. Click the toggle to lock uploads immediately."
                  : "Score entry and submissions are currently locked. Click the toggle to reopen uploads immediately."}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-label="Result Upload Window"
              aria-checked={settings.resultUploadOpen}
              disabled={!canEditPolicy || togglingUploadWindow}
              onClick={() => void handleToggleUploadWindow()}
              className={`inline-flex items-center justify-center gap-2.5 px-3.5 py-2 rounded-[var(--radius-md)] border text-xs font-semibold transition-colors cursor-pointer shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
                settings.resultUploadOpen
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20"
                  : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  settings.resultUploadOpen
                    ? "bg-emerald-500"
                    : "bg-neutral-400 dark:bg-neutral-600"
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
                    settings.resultUploadOpen ? "translate-x-[18px]" : "translate-x-1"
                  }`}
                />
              </span>
              <span>
                {togglingUploadWindow
                  ? "Updating..."
                  : settings.resultUploadOpen
                    ? "Open"
                    : "Closed"}
              </span>
            </button>
          </div>

          <SectionCard
            title={
              <div className="flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-[var(--text-muted)]" />
                <h2 className="text-sm font-semibold">Result Entry &amp; Approval Policy</h2>
              </div>
            }
            description="Control who enters results, whether submissions publish immediately or require Branch approval, and report card display rules."
          >
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Result Entry Mode</label>
                  <select
                    disabled={!canEditPolicy}
                    value={settings.resultEntryMode}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        resultEntryMode: e.target.value as BranchSettingsDto["resultEntryMode"],
                      })
                    }
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-60"
                  >
                    <option value="CLASS_TEACHER">CLASS_TEACHER</option>
                    <option value="SUBJECT_TEACHER">SUBJECT_TEACHER</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Approval Mode</label>
                  <select
                    disabled={!canEditPolicy}
                    value={settings.approvalMode}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        approvalMode: e.target.value as BranchSettingsDto["approvalMode"],
                      })
                    }
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-60"
                  >
                    <option value="DIRECT_PUBLISH">DIRECT_PUBLISH</option>
                    <option value="REQUIRES_APPROVAL">REQUIRES_APPROVAL</option>
                  </select>
                </div>
              </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEditPolicy}
                  checked={settings.showSubjectPosition}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      showSubjectPosition: e.target.checked,
                    })
                  }
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-[var(--text-primary)]">
                    Show Per-Subject Position
                  </strong>
                  <span className="text-[var(--text-muted)]">
                    Include each student&apos;s rank per subject (e.g. 1st of 6) on Report Cards and
                    Student Portal.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEditPolicy}
                  checked={settings.showClassPosition}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      showClassPosition: e.target.checked,
                    })
                  }
                  className="mt-0.5"
                />
                <span>
                  <strong className="block text-[var(--text-primary)]">
                    Show General Class Position
                  </strong>
                  <span className="text-[var(--text-muted)]">
                    Include overall class rank (e.g. 2nd of 6) on Report Cards and Student Portal.
                  </span>
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--border-subtle)]">
              <div className="space-y-1">
                <label className="text-xs font-semibold block">
                  Student Admission Number Prefix
                </label>
                <input
                  type="text"
                  disabled={!canEditPolicy}
                  maxLength={16}
                  value={settings.admissionNumberPrefix ?? ""}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      admissionNumberPrefix: e.target.value
                        .toUpperCase()
                        .replace(/[^A-Z0-9-]/g, ""),
                    })
                  }
                  placeholder="e.g. BOLP or GFA (optional)"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular uppercase disabled:opacity-60"
                />
                <p className="text-[11px] text-[var(--text-muted)]">
                  Pre-fills student IDs (e.g.{" "}
                  <strong className="font-mono-tabular">
                    {(settings.admissionNumberPrefix?.trim() || "BOLP") + "-001"}
                  </strong>
                  ) so admission numbers stay unique across schools on login.
                </p>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold block">
                  Designated Principal / Branch Manager Report Signatory
                </label>
                <select
                  aria-label="Designated Principal / Branch Manager Report Signatory"
                  disabled={!canEditPolicy}
                  value={settings.principalSignatoryAccountId ?? ""}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      principalSignatoryAccountId: e.target.value || null,
                    })
                  }
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-60"
                >
                  <option value="">None designated yet</option>
                  {(settings.eligibleSignatories ?? []).map((adm) => (
                    <option key={adm.id} value={adm.id}>
                      {adm.fullName}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Strictly one branch manager can upload and sign branch report cards to prevent
                  conflicts. The designated signatory uploads or draws their signature in{" "}
                  <Link href="/profile" className="underline text-[var(--text-primary)]">
                    Profile &amp; Security
                  </Link>
                  .
                </p>
              </div>

              <div className="sm:col-span-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <strong className="block text-[var(--text-primary)]">
                    Grading Scale &amp; Grade Remarks
                  </strong>
                  <span className="text-[var(--text-muted)]">
                    Configure A–F / A1–F9 percentage ranges and report card remarks (Excellent,
                    Very Good, Credit, Pass, Fail).
                  </span>
                </div>
                <div>
                  <Link href="/branch/assessments">
                    <SecondaryButton type="button" className="py-1 px-2.5 text-xs">
                      Configure Grading &amp; Remarks
                    </SecondaryButton>
                  </Link>
                </div>
              </div>
            </div>

            {canEditPolicy && (
              <div className="flex justify-end pt-2 border-t border-[var(--border-subtle)]">
                <PrimaryButton type="submit" disabled={!isPolicyDirty || savingPolicy}>
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingPolicy ? "Saving..." : "Save Policy Changes"}</span>
                </PrimaryButton>
              </div>
            )}
          </form>
        </SectionCard>
        </div>
      )}

      <SectionCard
        title={
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--text-muted)]" />
            <h2 className="text-sm font-semibold">
              Branch Administrators ({filteredAdmins.length})
            </h2>
          </div>
        }
        description="Manage non-teaching branch staff with least-privilege permissions scoped to this branch."
        noPadding
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter administrator status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "SUSPENDED")
              }
              className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
            >
              <option value="ALL">Status: All</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search admin or role..."
                className="pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs w-48"
              />
            </div>
            {canCreateAdmin && (
              <PrimaryButton
                type="button"
                onClick={() => {
                  setAdminFullName("");
                  setAdminRoleName("");
                  setAdminEmail("");
                  setAdminPassword("");
                  setAdminPermKeys([]);
                  setCreateAdminOpen(true);
                }}
                className="py-1.5 px-3 text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Administrator</span>
              </PrimaryButton>
            )}
          </div>
        }
      >
        {filteredAdmins.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<ShieldCheck className="w-5 h-5" />}
              title="No matching branch administrators"
              description="Adjust your search filter or create a non-teaching administrator account."
            />
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="px-5 py-3">Administrator</th>
                    <th className="px-4 py-3 hidden sm:table-cell">Branch Role</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {adminsPagination.paginatedItems.map((adm) => {
                    const isSelf = adm.id === account?.id;
                    return (
                      <tr key={adm.id}>
                        <td className="px-5 py-3">
                          <p className="font-semibold text-sm">{adm.fullName}</p>
                          <p className="font-mono-tabular text-[var(--text-muted)]">
                            {adm.username}
                            {adm.email ? ` · ${adm.email}` : ""}
                          </p>
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell">
                          {adm.accountRoles.map((ar) => ar.role.name).join(", ") || "—"}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={adm.status} dot>
                            {adm.status}
                          </StatusBadge>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {canEditAdmin && (
                              <SecondaryButton
                                type="button"
                                onClick={() => openEditBranchAdmin(adm)}
                                className="py-1 px-2 text-[11px]"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </SecondaryButton>
                            )}
                            {canEditAdmin && !isSelf && (
                              <SecondaryButton
                                type="button"
                                onClick={() => {
                                  setResetTarget(adm);
                                  setResetPassword("");
                                }}
                                className="py-1 px-2 text-[11px]"
                              >
                                <KeyRound className="w-3 h-3" />
                                <span>Reset Pwd</span>
                              </SecondaryButton>
                            )}
                            {canSuspendAdmin && !isSelf && (
                              <SecondaryButton
                                type="button"
                                onClick={() => void handleToggleStatus(adm)}
                                className="py-1 px-2 text-[11px]"
                              >
                                {adm.status === "SUSPENDED" ? "Activate" : "Suspend"}
                              </SecondaryButton>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePagination
              page={adminsPagination.page}
              pageSize={adminsPagination.pageSize}
              totalItems={adminsPagination.totalItems}
              totalPages={adminsPagination.totalPages}
              startItem={adminsPagination.startItem}
              endItem={adminsPagination.endItem}
              onPageChange={adminsPagination.setPage}
              onPageSizeChange={adminsPagination.setPageSize}
            />
          </>
        )}
      </SectionCard>

      <ModalDialog
        open={createAdminOpen}
        onClose={() => setCreateAdminOpen(false)}
        title="Create Branch Administrator"
        subtitle="Provisions an active non-teaching branch account with scoped permissions."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateBranchAdmin} autoComplete="off" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Full Name</label>
              <input
                type="text"
                required
                value={adminFullName}
                onChange={(e) => setAdminFullName(e.target.value)}
                placeholder="Administrator Full Name"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Branch Role</label>
              <input
                type="text"
                required
                value={adminRoleName}
                onChange={(e) => setAdminRoleName(e.target.value)}
                placeholder="e.g. Exam Officer, Registrar"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <UsernameInput
              value={adminUsername}
              onChange={setAdminUsername}
              onAvailabilityChange={setAdminUsernameValid}
            />
            <div className="space-y-1">
              <label className="text-xs font-semibold">Email (Optional — for sign-in)</label>
              <input
                type="email"
                autoComplete="off"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="staff@school.edu.ng"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Password (min 8 chars)</label>
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
              placeholder="Min 8 characters"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <PermissionSelector
            definitions={assignableBranchPerms}
            selectedKeys={adminPermKeys}
            onChange={setAdminPermKeys}
            presets={filterPresetsByAllowedKeys(
              BRANCH_PERMISSION_PRESETS,
              assignableBranchPerms.map((p) => p.key),
            )}
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateAdminOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                submittingAdmin ||
                !adminUsernameValid ||
                !adminFullName.trim() ||
                !adminRoleName.trim() ||
                adminPassword.length < 8 ||
                adminPermKeys.length === 0
              }
            >
              {submittingAdmin ? "Creating..." : "Create Administrator"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(editAdminTarget)}
        onClose={() => setEditAdminTarget(null)}
        title="Edit Branch Administrator"
        subtitle={editAdminTarget ? editAdminTarget.username : undefined}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleUpdateBranchAdmin} autoComplete="off" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Full Name</label>
              <input
                type="text"
                required
                value={editAdminFullName}
                onChange={(e) => setEditAdminFullName(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Branch Role</label>
              <input
                type="text"
                required
                value={editAdminRoleName}
                onChange={(e) => setEditAdminRoleName(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Email (Optional)</label>
            <input
              type="email"
              autoComplete="off"
              value={editAdminEmail}
              onChange={(e) => setEditAdminEmail(e.target.value)}
              placeholder="staff@school.edu.ng"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <PermissionSelector
            definitions={assignableBranchPerms}
            selectedKeys={editAdminPermKeys}
            onChange={setEditAdminPermKeys}
            presets={filterPresetsByAllowedKeys(
              BRANCH_PERMISSION_PRESETS,
              assignableBranchPerms.map((p) => p.key),
            )}
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditAdminTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                submittingAdmin ||
                !isEditAdminDirty ||
                !editAdminFullName.trim() ||
                !editAdminRoleName.trim() ||
                editAdminPermKeys.length === 0
              }
            >
              {submittingAdmin ? "Saving..." : "Save Changes"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title="Reset Administrator Password"
        subtitle={resetTarget ? `${resetTarget.fullName} (${resetTarget.username})` : undefined}
      >
        <form onSubmit={handleResetPassword} autoComplete="off" className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">New Password (min 8 chars)</label>
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              placeholder="Min 8 characters"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setResetTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submittingAdmin || resetPassword.length < 8}
            >
              {submittingAdmin ? "Updating..." : "Update Password"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
