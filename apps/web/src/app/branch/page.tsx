"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BRANCH_ADMIN_PERMISSION_DEFINITIONS,
  type AuthAccountDto,
} from "@bolxolve/contracts";
import {
  AlertTriangle,
  BookOpen,
  ClipboardCheck,
  GraduationCap,
  Pencil,
  Plus,
  Settings2,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  BRANCH_PERMISSION_PRESETS,
  PermissionSelector,
  filterPresetsByAllowedKeys,
} from "@/components/ui/permission-selector";
import {
  KpiCard,
  ModalDialog,
  PageHeader,
  PageLoadingState,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

interface BranchSettingsDto {
  resultEntryMode: "CLASS_TEACHER" | "SUBJECT_TEACHER";
  approvalMode: "DIRECT_PUBLISH" | "REQUIRES_APPROVAL";
  cumulativeVisibilityMode: "AFTER_EACH_TERM_PUBLICATION" | "MANUAL_RELEASE" | "ANNUAL_ONLY";
  annualResultMode: "REQUIRED" | "OPTIONAL";
  allowSingleTermCumulative: boolean;
}

interface SessionSummary {
  id: string;
  name: string;
  status: string;
  terms: Array<{ id: string; name: string; status: string }>;
}

interface ResultSheetSummary {
  id: string;
  status: string;
  classSubject: { subject: { name: string }; schoolClass: { name: string } };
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

export default function BranchConsolePage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [settings, setSettings] = useState<BranchSettingsDto | null>(null);
  const [initialSettings, setInitialSettings] = useState<BranchSettingsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();
  const [policyModalOpen, setPolicyModalOpen] = useState(false);

  const [studentCount, setStudentCount] = useState(0);
  const [teacherCount, setTeacherCount] = useState(0);
  const [classCount, setClassCount] = useState(0);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [sheets, setSheets] = useState<ResultSheetSummary[]>([]);
  const [branchAccounts, setBranchAccounts] = useState<BranchAdminAccountItem[]>([]);

  const [createAdminOpen, setCreateAdminOpen] = useState(false);
  const [adminFullName, setAdminFullName] = useState("");
  const [adminRoleName, setAdminRoleName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [adminPermKeys, setAdminPermKeys] = useState<string[]>([]);

  const [editAdminTarget, setEditAdminTarget] = useState<BranchAdminAccountItem | null>(null);
  const [editAdminFullName, setEditAdminFullName] = useState("");
  const [editAdminRoleName, setEditAdminRoleName] = useState("");
  const [editAdminEmail, setEditAdminEmail] = useState("");
  const [editAdminPermKeys, setEditAdminPermKeys] = useState<string[]>([]);

  const loadSettingsAndStats = useCallback(async (branchId: string) => {
    const [settingsRes, studentsRes, teachersRes, classesRes, sessionsRes, sheetsRes, accountsRes] =
      await Promise.allSettled([
        apiFetch<{ settings: BranchSettingsDto }>(`/api/v1/branches/${branchId}/settings`),
        apiFetch<{ students: Array<{ id: string }> }>("/api/v1/students"),
        apiFetch<{ teachers: Array<{ id: string }> }>("/api/v1/teachers"),
        apiFetch<{ classes: Array<{ id: string }> }>("/api/v1/academics/classes"),
        apiFetch<{ sessions: SessionSummary[] }>("/api/v1/academics/sessions"),
        apiFetch<{ sheets: ResultSheetSummary[] }>("/api/v1/results/sheets"),
        apiFetch<{ accounts: BranchAdminAccountItem[] }>(`/api/v1/accounts?branchId=${branchId}`),
      ]);

    if (settingsRes.status === "fulfilled") {
      setSettings(settingsRes.value.settings);
      setInitialSettings(settingsRes.value.settings);
    }
    if (studentsRes.status === "fulfilled") setStudentCount(studentsRes.value.students.length);
    if (teachersRes.status === "fulfilled") setTeacherCount(teachersRes.value.teachers.length);
    if (classesRes.status === "fulfilled") setClassCount(classesRes.value.classes.length);
    if (sessionsRes.status === "fulfilled") setSessions(sessionsRes.value.sessions);
    if (sheetsRes.status === "fulfilled") setSheets(sheetsRes.value.sheets);
    if (accountsRes.status === "fulfilled") setBranchAccounts(accountsRes.value.accounts);
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        if (res.account.scopeType === "BRANCH" && res.account.branchId) {
          await loadSettingsAndStats(res.account.branchId);
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, loadSettingsAndStats]);

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!account?.branchId || !settings) return;
    setError(null);
    setNotice(null);

    try {
      const res = await apiFetch<{ settings: BranchSettingsDto }>(
        `/api/v1/branches/${account.branchId}/settings`,
        {
          method: "PUT",
          body: JSON.stringify(settings),
        },
      );
      setSettings(res.settings);
      setInitialSettings(res.settings);
      setNotice("Branch result & cumulative settings saved.");
      setPolicyModalOpen(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save branch settings");
    }
  };

  const assignableBranchPerms = BRANCH_ADMIN_PERMISSION_DEFINITIONS.filter((p) =>
    account?.permissions.includes(p.key),
  );
  const canManageAdmins = Boolean(
    account?.permissions.includes("accounts.create") ||
      account?.permissions.includes("accounts.update") ||
      account?.permissions.includes("roles.manage"),
  );
  const adminAccounts = branchAccounts.filter(
    (a) => !a.teacherProfile && !a.studentPortalAccount,
  );

  const handleCreateBranchAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!account?.branchId) return;
    if (adminPermKeys.length === 0) {
      setError("Select at least one permission.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ account: BranchAdminAccountItem }>("/api/v1/accounts", {
        method: "POST",
        body: JSON.stringify({
          fullName: adminFullName.trim(),
          roleName: adminRoleName.trim() || "Branch Administrator",
          ...(adminEmail.trim() ? { email: adminEmail.trim() } : {}),
          password: adminPassword,
          scopeType: "BRANCH",
          branchId: account.branchId,
          permissionKeys: adminPermKeys,
        }),
      });
      setNotice(`Created branch administrator @${res.account.username}.`);
      setCreateAdminOpen(false);
      setAdminFullName("");
      setAdminRoleName("");
      setAdminEmail("");
      setAdminPassword("");
      await loadSettingsAndStats(account.branchId);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create administrator");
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
    setEditAdminRoleName(primaryRole?.name ?? "Branch Administrator");
    setEditAdminEmail(acc.email ?? "");
    setEditAdminPermKeys(keys);
  };

  const handleUpdateBranchAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!editAdminTarget || !account?.branchId) return;
    if (editAdminPermKeys.length === 0) {
      setError("Select at least one permission.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/accounts/${editAdminTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          fullName: editAdminFullName.trim(),
          roleName: editAdminRoleName.trim() || "Branch Administrator",
          email: editAdminEmail.trim() || null,
          permissionKeys: editAdminPermKeys,
        }),
      });
      setNotice(`Updated @${editAdminTarget.username}.`);
      setEditAdminTarget(null);
      await loadSettingsAndStats(account.branchId);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update administrator");
    }
  };

  if (loading) {
    return (
      <AppShell activeNav="branch" account={account}>
        <PageLoadingState label="Loading Branch workspace..." />
      </AppShell>
    );
  }

  const isEditAdminDirty = (() => {
    if (!editAdminTarget) return false;
    const initialRoleName = editAdminTarget.accountRoles[0]?.role.name ?? "Branch Administrator";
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

  const isPolicyDirty = Boolean(
    settings &&
      initialSettings &&
      (settings.resultEntryMode !== initialSettings.resultEntryMode ||
        settings.approvalMode !== initialSettings.approvalMode ||
        settings.cumulativeVisibilityMode !== initialSettings.cumulativeVisibilityMode ||
        settings.annualResultMode !== initialSettings.annualResultMode ||
        settings.allowSingleTermCumulative !== initialSettings.allowSingleTermCumulative),
  );

  if (account && account.scopeType !== "BRANCH") {
    return (
      <AppShell activeNav="branch" account={account}>
        <SectionCard title="Branch Account Required">
          <p className="text-sm text-[var(--text-muted)] mb-4">
            You are signed in at <strong>{account.scopeType}</strong> scope.
          </p>
          <Link href={routePathForAccount(account)}>
            <PrimaryButton type="button">Go to Your Workspace</PrimaryButton>
          </Link>
        </SectionCard>
      </AppShell>
    );
  }

  const activeSession = sessions.find((s) => s.status === "ACTIVE") ?? sessions[0];
  const activeTerm =
    activeSession?.terms.find((t) => t.status === "ACTIVE") ?? activeSession?.terms[0];

  const awaitingReview = sheets.filter(
    (s) => s.status === "SUBMITTED" || s.status === "CLASS_TEACHER_REVIEWED",
  );
  const draftSheets = sheets.filter(
    (s) => s.status === "DRAFT" || s.status === "REOPENED_FOR_CORRECTION",
  );
  const publishedSheets = sheets.filter((s) => s.status === "PUBLISHED");

  const attentionItems = [
    ...(!activeSession
      ? [
          {
            id: "no-session",
            title: "No active academic session configured",
            description: "Activate an academic session and term before initializing result sheets.",
            badge: "Setup Required",
            tone: "warning" as const,
            href: "/branch/academics",
            cta: "Configure Academics",
          },
        ]
      : []),
    ...(awaitingReview.length > 0
      ? [
          {
            id: "awaiting-approval",
            title: "Results awaiting review & sign-off",
            description: `${awaitingReview.length} result sheet(s) submitted and awaiting branch verification or approval.`,
            badge: `${awaitingReview.length} Pending`,
            tone: "warning" as const,
            href: "/branch/results",
            cta: "Review Results",
          },
        ]
      : []),
    ...(draftSheets.length > 0
      ? [
          {
            id: "incomplete-sheets",
            title: "Incomplete / draft result sheets",
            description: `${draftSheets.length} sheet(s) currently in score entry or correction state.`,
            badge: "In Progress",
            tone: "info" as const,
            href: "/branch/results",
            cta: "View Result Sheets",
          },
        ]
      : []),
  ];

  return (
    <AppShell
      activeNav="branch"
      account={account}
      topMeta={
        activeSession && (
          <div className="hidden sm:flex items-center gap-1.5">
            <span className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-mono-tabular">
              {activeSession.name}
            </span>
            {activeTerm && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-primary)]" />
                {activeTerm.name}
              </span>
            )}
          </div>
        )
      }
    >
      <PageHeader
        breadcrumbs={[account?.organizationName ?? "Organization", account?.branchName ?? "Branch", "Overview"]}
        title="Branch Overview"
        subtitle={`${account?.branchName ?? "Branch"} · ${
          activeSession
            ? `${activeSession.name}${activeTerm ? ` · ${activeTerm.name}` : ""}`
            : "Academic calendar setup pending"
        }`}
        meta={
          settings && (
            <StatusBadge status={settings.resultEntryMode}>
              {settings.resultEntryMode} · {settings.approvalMode}
            </StatusBadge>
          )
        }
        actions={
          <>
            <Link href="/branch/students">
              <SecondaryButton type="button">Add Student</SecondaryButton>
            </Link>
            <Link href="/branch/teachers">
              <SecondaryButton type="button">Manage Teachers</SecondaryButton>
            </Link>
            {settings && (
              <SecondaryButton type="button" onClick={() => setPolicyModalOpen(true)}>
                <Settings2 className="w-3.5 h-3.5" />
                <span>Branch Policy</span>
              </SecondaryButton>
            )}
            <Link href="/branch/results">
              <PrimaryButton type="button">Manage Results</PrimaryButton>
            </Link>
          </>
        }
      />

      {/* Stitch 4-Card KPI Grid */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Students"
          value={studentCount}
          subtext="Enrolled & active branch roster"
          icon={<GraduationCap className="w-4 h-4" />}
        />
        <KpiCard
          label="Teaching Staff"
          value={teacherCount}
          subtext="Class & subject teachers"
          icon={<Users className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Configured Classes"
          value={classCount}
          subtext={activeSession ? `${activeSession.name} academic setup` : "Create classes"}
          icon={<BookOpen className="w-4 h-4" />}
        />
        <KpiCard
          label="Results Awaiting Review"
          value={awaitingReview.length}
          subtext={`${publishedSheets.length} published · ${draftSheets.length} in draft`}
          icon={<ClipboardCheck className="w-4 h-4" />}
          tone={awaitingReview.length > 0 ? "warning" : "success"}
        />
      </section>

      {/* Stitch Operational Attention Queue */}
      <SectionCard
        title={
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[var(--status-warning)]" />
            <h2 className="text-sm font-semibold">Attention required</h2>
          </div>
        }
        description={
          settings
            ? `Mode-aware checklist for ${settings.resultEntryMode} + ${settings.approvalMode}`
            : "Branch operational tasks"
        }
        noPadding
      >
        {attentionItems.length === 0 ? (
          <div className="px-5 py-6 text-xs text-[var(--text-muted)]">
            No pending result approvals or setup blockers for the current branch session.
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
                  <p className="text-xs text-[var(--text-muted)]">{item.description}</p>
                </div>
                <Link href={item.href}>
                  <SecondaryButton type="button">{item.cta}</SecondaryButton>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {/* Branch Policy Summary & Quick Links */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <SectionCard
          title="Branch Academic Shortcuts"
          description="Jump directly into core branch operations"
          className="lg:col-span-2"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <Link
              href="/branch/academics"
              className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-surface-container)]/40"
            >
              <p className="font-semibold text-sm">Sessions, Classes &amp; Subjects</p>
              <p className="text-[var(--text-muted)] mt-0.5">
                Configure sessions, terms, classes, optional arms &amp; subject allocations.
              </p>
            </Link>
            <Link
              href="/branch/assessments"
              className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-surface-container)]/40"
            >
              <p className="font-semibold text-sm">Grading Scales &amp; CA/Exam</p>
              <p className="text-[var(--text-muted)] mt-0.5">
                Configure assessment component structures summing to 100% and grade bands.
              </p>
            </Link>
            <Link
              href="/branch/annual"
              className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-surface-container)]/40"
            >
              <p className="font-semibold text-sm">Cumulative &amp; Annual Finalization</p>
              <p className="text-[var(--text-muted)] mt-0.5">
                Inspect §50 cumulative averages, resolve ABSENT/MISSING exceptions, finalize annual.
              </p>
            </Link>
            <Link
              href="/branch/reports"
              className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] bg-[var(--bg-surface-container)]/40"
            >
              <p className="font-semibold text-sm">Report Cards &amp; Student Portal</p>
              <p className="text-[var(--text-muted)] mt-0.5">
                Design templates, publish PDF report cards, and provision student accounts.
              </p>
            </Link>
          </div>
        </SectionCard>

        {settings && (
          <SectionCard
            title="Active Branch Policy"
            description="Result-entry & publication controls"
            actions={
              <SecondaryButton type="button" onClick={() => setPolicyModalOpen(true)}>
                Edit
              </SecondaryButton>
            }
          >
            <div className="space-y-2.5 text-xs">
              <div className="flex justify-between items-center py-1.5 border-b border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)]">Entry Mode</span>
                <StatusBadge status={settings.resultEntryMode}>{settings.resultEntryMode}</StatusBadge>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)]">Approval</span>
                <span className="font-mono-tabular font-semibold">{settings.approvalMode}</span>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)]">Cumulative Visibility</span>
                <span className="font-mono-tabular text-right">
                  {settings.cumulativeVisibilityMode}
                </span>
              </div>
              <div className="flex justify-between items-center py-1.5 border-b border-[var(--border-subtle)]">
                <span className="text-[var(--text-muted)]">Annual Result</span>
                <span className="font-mono-tabular">{settings.annualResultMode}</span>
              </div>
              <div className="flex justify-between items-center py-1.5">
                <span className="text-[var(--text-muted)]">Single-Term Cumulative</span>
                <span className="font-mono-tabular">
                  {settings.allowSingleTermCumulative ? "ALLOWED" : "DISABLED"}
                </span>
              </div>
            </div>
          </SectionCard>
        )}
      </div>

      {canManageAdmins && (
        <SectionCard
          title={`Branch Administrators (${adminAccounts.length})`}
          description="Create or edit non-teaching branch staff with custom permission sets."
          noPadding
          actions={
            account?.permissions.includes("accounts.create") ? (
              <PrimaryButton
                type="button"
                onClick={() => {
                  setAdminFullName("");
                  setAdminRoleName("Branch Administrator");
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
            ) : undefined
          }
        >
          {adminAccounts.length === 0 ? (
            <div className="p-6 text-xs text-[var(--text-muted)]">
              No branch administrator accounts loaded yet.
            </div>
          ) : (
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
                {adminAccounts.map((adm) => (
                  <tr key={adm.id}>
                    <td className="px-5 py-3">
                      <p className="font-semibold text-sm">{adm.fullName}</p>
                      <p className="font-mono-tabular text-[var(--text-muted)]">
                        @{adm.username}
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
                      <SecondaryButton
                        type="button"
                        onClick={() => openEditBranchAdmin(adm)}
                        className="py-1 px-2 text-[11px]"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>Edit</span>
                      </SecondaryButton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </SectionCard>
      )}

      <ModalDialog
        open={createAdminOpen}
        onClose={() => setCreateAdminOpen(false)}
        title="Create Branch Administrator"
        subtitle="Provisions an active branch staff account with selected permissions."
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
            <div className="space-y-1">
              <label className="text-xs font-semibold">Email</label>
              <input
                type="email"
                autoComplete="off"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="staff@school.edu.ng"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Password (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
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
                !adminFullName.trim() ||
                !adminRoleName.trim() ||
                adminPassword.length < 8 ||
                adminPermKeys.length === 0
              }
            >
              Create Administrator
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(editAdminTarget)}
        onClose={() => setEditAdminTarget(null)}
        title="Edit Branch Administrator"
        subtitle={editAdminTarget ? `@${editAdminTarget.username}` : undefined}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleUpdateBranchAdmin} className="space-y-4">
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
            <label className="text-xs font-semibold">Email</label>
            <input
              type="email"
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
            <PrimaryButton type="submit" disabled={!isEditAdminDirty}>
              Save Changes
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {settings && (
        <ModalDialog
          open={policyModalOpen}
          onClose={() => setPolicyModalOpen(false)}
          title="Branch Result & Cumulative Policy"
          subtitle="Updates branch-wide result entry workflow and release rules."
        >
          <form onSubmit={handleSaveSettings} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Result Entry Mode</label>
                <select
                  value={settings.resultEntryMode}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      resultEntryMode: e.target.value as BranchSettingsDto["resultEntryMode"],
                    })
                  }
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="CLASS_TEACHER">CLASS_TEACHER</option>
                  <option value="SUBJECT_TEACHER">SUBJECT_TEACHER</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Approval Mode</label>
                <select
                  value={settings.approvalMode}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      approvalMode: e.target.value as BranchSettingsDto["approvalMode"],
                    })
                  }
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="DIRECT_PUBLISH">DIRECT_PUBLISH</option>
                  <option value="REQUIRES_APPROVAL">REQUIRES_APPROVAL</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Cumulative Visibility</label>
                <select
                  value={settings.cumulativeVisibilityMode}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      cumulativeVisibilityMode:
                        e.target.value as BranchSettingsDto["cumulativeVisibilityMode"],
                    })
                  }
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="AFTER_EACH_TERM_PUBLICATION">AFTER_EACH_TERM_PUBLICATION</option>
                  <option value="MANUAL_RELEASE">MANUAL_RELEASE</option>
                  <option value="ANNUAL_ONLY">ANNUAL_ONLY</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Annual Result Mode</label>
                <select
                  value={settings.annualResultMode}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      annualResultMode: e.target.value as BranchSettingsDto["annualResultMode"],
                    })
                  }
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="REQUIRED">REQUIRED</option>
                  <option value="OPTIONAL">OPTIONAL</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 text-xs font-medium">
              <input
                type="checkbox"
                checked={settings.allowSingleTermCumulative}
                onChange={(e) =>
                  setSettings({ ...settings, allowSingleTermCumulative: e.target.checked })
                }
              />
              Allow provisional cumulative preview after first term publication
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <SecondaryButton type="button" onClick={() => setPolicyModalOpen(false)}>
                Cancel
              </SecondaryButton>
              <PrimaryButton type="submit" disabled={!isPolicyDirty}>
                Save Branch Policy
              </PrimaryButton>
            </div>
          </form>
        </ModalDialog>
      )}
    </AppShell>
  );
}
