"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  ClipboardCheck,
  GraduationCap,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  KpiCard,
  PageHeader,
  PageLoadingState,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { useToast } from "@/components/ui/toast";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";

interface BranchOverviewResponse {
  branch: {
    id: string;
    name: string;
    code: string;
    slug: string;
    status: string;
    settings: {
      resultEntryMode: "CLASS_TEACHER" | "SUBJECT_TEACHER";
      approvalMode: "DIRECT_PUBLISH" | "REQUIRES_APPROVAL";
      cumulativeVisibilityMode: string;
      annualResultMode: string;
      allowSingleTermCumulative: boolean;
    } | null;
  };
  selectedSessionId: string | null;
  selectedTermId: string | null;
  sessions: Array<{
    id: string;
    name: string;
    status: string;
    terms: Array<{ id: string; name: string; sequenceNumber: number; status: string }>;
  }>;
  counts: {
    students: number;
    teachers: number;
    classes: number;
    awaitingReview: number;
    publishedSheets: number;
    incompleteSheets: number;
    totalSheets: number;
  };
  attention: {
    noActiveSession: boolean;
    awaitingBranchHeadApprovalCount: number;
    approvedReadyToPublishCount: number;
    incompleteSheetsCount: number;
    incompleteClassNames: string[];
    unassignedSubjectsCount: number;
    unassignedClassNames: string[];
  };
  recentActivity: Array<{
    id: string;
    actionType: string;
    category: string;
    summary: string;
    actorUsername: string | null;
    severity: string;
    createdAt: string;
  }>;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formatActivityTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function categoryBadgeTone(category: string): "success" | "info" | "warning" | "neutral" {
  if (category === "Academics") return "success";
  if (category === "Results") return "info";
  if (category === "Teachers" || category === "Students") return "neutral";
  return "neutral";
}

export default function BranchConsolePage() {
  const router = useRouter();
  const feedback = useToast();

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [overview, setOverview] = useState<BranchOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [switchingContext, setSwitchingContext] = useState(false);

  const loadOverview = useCallback(
    async (branchId: string, academicSessionId?: string, academicTermId?: string) => {
      const qs = new URLSearchParams();
      if (academicSessionId) qs.set("academicSessionId", academicSessionId);
      if (academicTermId) qs.set("academicTermId", academicTermId);
      const query = qs.toString();
      const res = await apiFetch<BranchOverviewResponse>(
        `/api/v1/branches/${branchId}/overview${query ? `?${query}` : ""}`,
      );
      setOverview(res);
    },
    [],
  );

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        const target = routePathForAccount(res.account);
        if (target !== "/branch") {
          router.replace(target);
          return;
        }
        setAccount(res.account);
        if (res.account.scopeType === "BRANCH" && res.account.branchId) {
          await loadOverview(res.account.branchId);
        }
        if (active) setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          router.replace("/login");
          return;
        }
        feedback.error(
          err instanceof ApiClientError ? err.message : "Failed to load branch overview",
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router, loadOverview, feedback]);

  const handleSessionChange = async (sessionId: string) => {
    if (!account?.branchId) return;
    setSwitchingContext(true);
    try {
      await loadOverview(account.branchId, sessionId);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to switch session");
    } finally {
      setSwitchingContext(false);
    }
  };

  const handleTermChange = async (termId: string) => {
    if (!account?.branchId || !overview?.selectedSessionId) return;
    setSwitchingContext(true);
    try {
      await loadOverview(account.branchId, overview.selectedSessionId, termId);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to switch term");
    } finally {
      setSwitchingContext(false);
    }
  };

  if (loading) {
    return (
      <AppShell activeNav="branch" account={account}>
        <PageLoadingState label="Loading Branch Overview..." />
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

  const branchName = overview?.branch.name ?? account?.branchName ?? "Branch";
  const settings = overview?.branch.settings ?? null;
  const activeSession =
    overview?.sessions.find((s) => s.id === overview.selectedSessionId) ??
    overview?.sessions[0] ??
    null;
  const activeTerm =
    activeSession?.terms.find((t) => t.id === overview?.selectedTermId) ??
    activeSession?.terms[0] ??
    null;

  const entryMode = settings?.resultEntryMode ?? "CLASS_TEACHER";
  const approvalMode = settings?.approvalMode ?? "REQUIRES_APPROVAL";

  const attentionItems: Array<{
    id: string;
    title: string;
    description: string;
    badge: string;
    tone: "warning" | "info" | "error";
    href: string;
    cta: string;
  }> = [];

  if (overview?.attention.noActiveSession) {
    attentionItems.push({
      id: "no-session",
      title: "No active academic session configured",
      description: "Activate an academic session and term before initializing result sheets.",
      badge: "Setup Required",
      tone: "warning",
      href: "/branch/academics",
      cta: "Configure Academics",
    });
  }

  if ((overview?.attention.awaitingBranchHeadApprovalCount ?? 0) > 0) {
    const count = overview!.attention.awaitingBranchHeadApprovalCount;
    attentionItems.push({
      id: "awaiting-branch-approval",
      title: "Results awaiting Branch Head approval",
      description: `${count} result sheet(s) ${
        entryMode === "SUBJECT_TEACHER"
          ? "verified by Class Teachers"
          : "submitted by Class Teachers"
      } for final sign-off.`,
      badge: "Approval required",
      tone: "warning",
      href: "/branch/results",
      cta: "Review Results",
    });
  }

  if ((overview?.attention.approvedReadyToPublishCount ?? 0) > 0) {
    const count = overview!.attention.approvedReadyToPublishCount;
    attentionItems.push({
      id: "ready-to-publish",
      title: "Approved results ready for publication",
      description: `${count} approved result sheet(s) waiting to be published to student portals.`,
      badge: "Ready to Publish",
      tone: "info",
      href: "/branch/results",
      cta: "Publish Results",
    });
  }

  if ((overview?.attention.incompleteSheetsCount ?? 0) > 0) {
    const count = overview!.attention.incompleteSheetsCount;
    const classesText = overview!.attention.incompleteClassNames.slice(0, 3).join(", ");
    attentionItems.push({
      id: "incomplete-sheets",
      title: "Incomplete result submissions",
      description: `${count} sheet(s)${
        classesText ? ` (${classesText})` : ""
      } still have pending score entries or corrections.`,
      badge: "Incomplete",
      tone: "warning",
      href: "/branch/results",
      cta: "View Submissions",
    });
  }

  if (
    entryMode === "SUBJECT_TEACHER" &&
    (overview?.attention.unassignedSubjectsCount ?? 0) > 0
  ) {
    const classNames = overview!.attention.unassignedClassNames;
    attentionItems.push({
      id: "unassigned-subjects",
      title: "Classes with unassigned subjects",
      description: `${overview!.attention.unassignedSubjectsCount} subject offering(s)${
        classNames.length > 0 ? ` across ${classNames.slice(0, 3).join(", ")}` : ""
      } do not have an assigned Subject Teacher yet.`,
      badge: "Unassigned",
      tone: "error",
      href: "/branch/teachers",
      cta: "Assign Teachers",
    });
  }

  return (
    <AppShell
      activeNav="branch"
      account={account}
      topMeta={
        overview && overview.sessions.length > 0 ? (
          <div className="hidden sm:flex items-center gap-1.5">
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-mono-tabular">
              <Calendar className="w-3 h-3 text-[var(--text-muted)]" />
              <select
                aria-label="Branch academic session"
                disabled={switchingContext}
                value={activeSession?.id ?? ""}
                onChange={(e) => void handleSessionChange(e.target.value)}
                className="bg-transparent outline-none cursor-pointer"
              >
                {overview.sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            {activeSession && activeSession.terms.length > 0 && (
              <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-primary)]" />
                <select
                  aria-label="Branch term"
                  disabled={switchingContext}
                  value={activeTerm?.id ?? ""}
                  onChange={(e) => void handleTermChange(e.target.value)}
                  className="bg-transparent outline-none cursor-pointer"
                >
                  {activeSession.terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        ) : undefined
      }
    >
      <PageHeader
        title={`${getTimeGreeting()}, ${account?.fullName ?? "Branch Head"}`}
        subtitle={`Here's ${branchName}'s academic and operational overview.`}
        actions={
          <>
            <Link href="/branch/students">
              <SecondaryButton type="button">Add Student</SecondaryButton>
            </Link>
            <Link href="/branch/teachers">
              <SecondaryButton type="button">Add Teacher</SecondaryButton>
            </Link>
            <Link href="/branch/results">
              <PrimaryButton type="button">
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>Manage Results</span>
              </PrimaryButton>
            </Link>
          </>
        }
      />

      {/* Stitch 4-Card KPI Grid */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <KpiCard
          label="Total Students"
          value={overview?.counts.students ?? 0}
          icon={<GraduationCap className="w-4 h-4" />}
        />
        <KpiCard
          label="Active Teachers"
          value={overview?.counts.teachers ?? 0}
          icon={<Users className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Classes"
          value={overview?.counts.classes ?? 0}
          icon={<BookOpen className="w-4 h-4" />}
        />
        <KpiCard
          label="Results Awaiting Review"
          value={overview?.counts.awaitingReview ?? 0}
          icon={<ClipboardCheck className="w-4 h-4" />}
          tone={(overview?.counts.awaitingReview ?? 0) > 0 ? "warning" : "success"}
        />
      </section>

      {/* Mode-Aware Attention Required Queue */}
      <SectionCard
        title={
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[var(--status-warning)]" />
            <h2 className="text-sm font-semibold">Attention required</h2>
          </div>
        }
        description={`Workflow items tailored to ${branchName}'s active configuration`}
        noPadding
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="info">
              {entryMode === "SUBJECT_TEACHER" ? "Subject Teacher Mode" : "Class Teacher Mode"}
            </StatusBadge>
            <StatusBadge tone="neutral">
              {approvalMode === "DIRECT_PUBLISH" ? "Direct Publish" : "Approval Required"}
            </StatusBadge>
          </div>
        }
      >
        {attentionItems.length === 0 ? (
          <div className="px-4 sm:px-6 py-5 sm:py-6 text-xs text-[var(--text-muted)]">
            No pending result approvals, unassigned subjects, or setup blockers for{" "}
            {activeSession ? `${activeSession.name}${activeTerm ? ` · ${activeTerm.name}` : ""}` : "this branch"}.
          </div>
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {attentionItems.map((item) => (
              <li
                key={item.id}
                className="px-4 sm:px-6 py-3.5 sm:py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold">{item.title}</p>
                    <StatusBadge tone={item.tone}>{item.badge}</StatusBadge>
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">{item.description}</p>
                </div>
                <Link href={item.href} className="shrink-0">
                  <SecondaryButton type="button">{item.cta}</SecondaryButton>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>

      {/* Stitch Recent Activity Log */}
      <SectionCard
        title="Recent activity"
        description={`${branchName} log`}
        noPadding
      >
        {!overview || overview.recentActivity.length === 0 ? (
          <div className="px-4 sm:px-6 py-5 sm:py-6 text-xs text-[var(--text-muted)]">
            No recent activity recorded for this branch yet. Actions on students, teachers,
            classes, and results appear here automatically.
          </div>
        ) : (
          <>
            <ul className="sm:hidden divide-y divide-[var(--border-subtle)]">
              {overview.recentActivity.map((act) => (
                <li key={act.id} className="px-4 py-3.5 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge tone={categoryBadgeTone(act.category)}>
                      {act.category}
                    </StatusBadge>
                    <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                      {formatActivityTimestamp(act.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                    {act.summary}
                  </p>
                </li>
              ))}
            </ul>
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="px-6 py-3">Activity</th>
                    <th className="px-6 py-3">Category</th>
                    <th className="px-6 py-3 text-right">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {overview.recentActivity.map((act) => (
                    <tr key={act.id} className="hover:bg-[var(--bg-surface-container)]/50">
                      <td className="px-6 py-3.5 text-sm leading-relaxed">{act.summary}</td>
                      <td className="px-6 py-3.5">
                        <StatusBadge tone={categoryBadgeTone(act.category)}>
                          {act.category}
                        </StatusBadge>
                      </td>
                      <td className="px-6 py-3.5 text-right font-mono-tabular text-[var(--text-muted)] whitespace-nowrap">
                        {formatActivityTimestamp(act.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </SectionCard>
    </AppShell>
  );
}
