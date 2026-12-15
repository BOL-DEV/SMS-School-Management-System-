"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  AlertTriangle,
  BookOpen,
  ClipboardCheck,
  GraduationCap,
  Settings2,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  KpiCard,
  ModalDialog,
  PageHeader,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";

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

export default function BranchConsolePage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [settings, setSettings] = useState<BranchSettingsDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [policyModalOpen, setPolicyModalOpen] = useState(false);

  const [studentCount, setStudentCount] = useState(0);
  const [teacherCount, setTeacherCount] = useState(0);
  const [classCount, setClassCount] = useState(0);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [sheets, setSheets] = useState<ResultSheetSummary[]>([]);

  const loadSettingsAndStats = useCallback(async (branchId: string) => {
    const [settingsRes, studentsRes, teachersRes, classesRes, sessionsRes, sheetsRes] =
      await Promise.allSettled([
        apiFetch<{ settings: BranchSettingsDto }>(`/api/v1/branches/${branchId}/settings`),
        apiFetch<{ students: Array<{ id: string }> }>("/api/v1/students"),
        apiFetch<{ teachers: Array<{ id: string }> }>("/api/v1/teachers"),
        apiFetch<{ classes: Array<{ id: string }> }>("/api/v1/academics/classes"),
        apiFetch<{ sessions: SessionSummary[] }>("/api/v1/academics/sessions"),
        apiFetch<{ sheets: ResultSheetSummary[] }>("/api/v1/results/sheets"),
      ]);

    if (settingsRes.status === "fulfilled") setSettings(settingsRes.value.settings);
    if (studentsRes.status === "fulfilled") setStudentCount(studentsRes.value.students.length);
    if (teachersRes.status === "fulfilled") setTeacherCount(teachersRes.value.teachers.length);
    if (classesRes.status === "fulfilled") setClassCount(classesRes.value.classes.length);
    if (sessionsRes.status === "fulfilled") setSessions(sessionsRes.value.sessions);
    if (sheetsRes.status === "fulfilled") setSheets(sheetsRes.value.sheets);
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
      setNotice("Branch result & cumulative settings saved.");
      setPolicyModalOpen(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save branch settings");
    }
  };

  if (loading) {
    return (
      <AppShell activeNav="branch" account={account}>
        <p className="text-sm text-[var(--text-muted)]">Loading Branch workspace...</p>
      </AppShell>
    );
  }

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

      {error && (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-error)]/40 bg-[var(--status-error-bg)] px-4 py-3 text-xs font-medium text-[var(--status-error)]">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/40 bg-[var(--status-success-bg)] px-4 py-3 text-xs font-medium text-[var(--status-success)]">
          {notice}
        </div>
      )}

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
              <PrimaryButton type="submit">Save Branch Policy</PrimaryButton>
            </div>
          </form>
        </ModalDialog>
      )}
    </AppShell>
  );
}
