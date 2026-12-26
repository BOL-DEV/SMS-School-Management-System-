"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  BookOpen,
  ClipboardCheck,
  Clock,
  Edit3,
  GraduationCap,
  Send,
  TrendingUp,
  UserCheck,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  InlineLoadingState,
  KpiCard,
  PageHeader,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";
import {
  formatActionLabel,
  formatShortDate,
  type TeacherWorkspaceDto,
} from "@/components/teacher/teacher-types";
import {
  buildTeacherHref,
  buildTeacherWorkspaceApiPath,
  TeacherSessionSwitcher,
} from "@/components/teacher/session-switcher";

export default function UnifiedTeacherOverviewPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [workspace, setWorkspace] = useState<TeacherWorkspaceDto | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const [contextFilter, setContextFilter] = useState("all");
  const [releasingClassId, setReleasingClassId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  const refreshWorkspace = useCallback(async (sessionId?: string) => {
    const ws = await apiFetch<TeacherWorkspaceDto>(buildTeacherWorkspaceApiPath(sessionId));
    setWorkspace(ws);
    if (ws.activeSession?.id) {
      setSelectedSessionId(ws.activeSession.id);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const urlSessionId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("sessionId") ?? ""
        : "";
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        try {
          await refreshWorkspace(urlSessionId || undefined);
        } catch (err) {
          if (err instanceof ApiClientError) setError(err.message);
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, refreshWorkspace, setError]);

  const handleSessionChange = async (nextSessionId: string) => {
    setSelectedSessionId(nextSessionId);
    setContextFilter("all");
    setLoading(true);
    try {
      await refreshWorkspace(nextSessionId);
    } catch (err) {
      if (err instanceof ApiClientError) setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReleasePartialResults = async (schoolClassId: string, className: string) => {
    const termId = workspace?.activeTerm?.id ?? workspace?.activeSession?.terms[0]?.id;
    if (!termId) {
      setError("No active academic term configured for partial release.");
      return;
    }
    setReleasingClassId(schoolClassId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ cards: Array<{ id: string }> }>("/api/v1/reports/class-release", {
        method: "POST",
        body: JSON.stringify({ schoolClassId, academicTermId: termId }),
      });
      setNotice(
        `Released available published results for ${className} to ${res.cards.length} student(s) on the Student Portal.`,
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to release partial results",
      );
    } finally {
      setReleasingClassId(null);
    }
  };

  const isHistoricalSession = Boolean(workspace?.isHistoricalSession);
  const isSubjectTeacherMode = workspace
    ? workspace.branchSettings.resultEntryMode !== "CLASS_TEACHER"
    : account?.branchResultEntryMode !== "CLASS_TEACHER";

  const previousSessionsWithWork =
    workspace?.availableSessions?.filter(
      (s) =>
        s.id !== workspace.activeSession?.id &&
        (s.classTeacherClasses.length > 0 || s.subjectCount > 0),
    ) ?? [];

  const classesManaged = workspace?.summary.classesManaged ?? 0;
  const subjectAssignments = isSubjectTeacherMode
    ? (workspace?.summary.subjectAssignments ?? 0)
    : 0;
  const accessibleStudents = workspace?.summary.accessibleStudents ?? 0;
  const pendingTasksCount = isSubjectTeacherMode
    ? (workspace?.summary.pendingTasks ?? 0)
    : 0;

  const filteredClassAssignments =
    workspace?.profile.classTeacherAssignments.filter(
      (c) => contextFilter === "all" || contextFilter === `class:${c.schoolClass.id}`,
    ) ?? [];

  const filteredTeachingAssignments =
    isSubjectTeacherMode
      ? (workspace?.profile.teachingAssignments.filter(
          (t) => contextFilter === "all" || contextFilter === `subject:${t.classSubjectId}`,
        ) ?? [])
      : [];

  const actionableSubjectTasks =
    isSubjectTeacherMode && workspace?.activeTerm
      ? (workspace.profile.teachingAssignments.filter((ta) => {
          const m = workspace.subjectMetrics.find((sm) => sm.classSubjectId === ta.classSubjectId);
          const st = m?.sheetStatus ?? "NOT_STARTED";
          return (
            (contextFilter === "all" || contextFilter === `subject:${ta.classSubjectId}`) &&
            (st === "NOT_STARTED" ||
              st === "DRAFT" ||
              st === "RETURNED_FOR_CORRECTION" ||
              st === "REOPENED")
          );
        }) ?? [])
      : [];

  return (
    <AppShell activeNav="teacher" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Teacher Workspace", "Overview"]}
        title={`Welcome back, ${account?.fullName ?? "Teacher"}`}
        subtitle={
          workspace
            ? `${account?.branchName ?? "Branch"} · ${workspace.activeSession?.name ?? "No active session"}${
                workspace.activeTerm
                  ? ` · ${workspace.activeTerm.name}`
                  : workspace.activeSession
                    ? " · No active term yet"
                    : ""
              }`
            : isSubjectTeacherMode
              ? "Class oversight, subject score entry, and teaching assignments."
              : "Class oversight and result management."
        }
        meta={
          workspace ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {isHistoricalSession ? (
                <StatusBadge tone="warning" dot>
                  Previous Session · Read-Only
                </StatusBadge>
              ) : (
                <StatusBadge
                  tone={workspace.branchSettings.resultUploadOpen ? "success" : "warning"}
                  dot
                >
                  Upload Window: {workspace.branchSettings.resultUploadOpen ? "OPEN" : "CLOSED"}
                </StatusBadge>
              )}
            </div>
          ) : undefined
        }
        actions={
          workspace ? (
            <div className="flex flex-wrap items-center gap-2">
              <TeacherSessionSwitcher
                workspace={workspace}
                selectedSessionId={selectedSessionId}
                onSessionChange={(sid) => void handleSessionChange(sid)}
              />
              {(classesManaged > 0 || subjectAssignments > 0) && (
                <select
                  aria-label="Assignment Context"
                  value={contextFilter}
                  onChange={(e) => setContextFilter(e.target.value)}
                  className="w-full sm:w-auto px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium"
                >
                  <option value="all">All Assignments</option>
                  {workspace.profile.classTeacherAssignments.map((c) => (
                    <option key={c.id} value={`class:${c.schoolClass.id}`}>
                      {c.schoolClass.name} (Class Teacher)
                    </option>
                  ))}
                  {isSubjectTeacherMode &&
                    workspace.profile.teachingAssignments.map((t) => (
                      <option key={t.id} value={`subject:${t.classSubjectId}`}>
                        {t.classSubject.schoolClass.name} · {t.classSubject.subject.name}
                      </option>
                    ))}
                </select>
              )}
            </div>
          ) : undefined
        }
      />

      {/* Stitch KPI Summary */}
      <section
        className={`grid grid-cols-2 ${
          isSubjectTeacherMode ? "lg:grid-cols-4" : "lg:grid-cols-3"
        } gap-3 sm:gap-4`}
      >
        <KpiCard
          label="Classes Managed"
          value={classesManaged}
          subtext="Class teacher scope"
          icon={<UserCheck className="w-4 h-4" />}
          tone="info"
        />
        {isSubjectTeacherMode && (
          <KpiCard
            label="Subject Assignments"
            value={subjectAssignments}
            subtext="Authorized subject offerings"
            icon={<BookOpen className="w-4 h-4" />}
          />
        )}
        <KpiCard
          label="Accessible Students"
          value={accessibleStudents}
          subtext="Scoped to assigned classes"
          icon={<GraduationCap className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Pending Tasks"
          value={pendingTasksCount}
          subtext={isSubjectTeacherMode ? "Open sheets & requests" : "Class overview"}
          icon={<Clock className="w-4 h-4" />}
          tone={pendingTasksCount > 0 ? "warning" : "default"}
        />
      </section>

      {loading ? (
        <InlineLoadingState label="Loading teacher workspace..." />
      ) : !workspace ? (
        <EmptyState
          icon={<ClipboardCheck className="w-5 h-5" />}
          title="Teacher profile unavailable"
          description="Contact your Branch Administrator to verify your Teacher profile."
        />
      ) : classesManaged === 0 && subjectAssignments === 0 ? (
        <EmptyState
          icon={<ClipboardCheck className="w-5 h-5" />}
          title={
            isSubjectTeacherMode
              ? `No assignments in ${workspace.activeSession?.name ?? "this session"}`
              : `No Class Teacher assignment in ${workspace.activeSession?.name ?? "this session"}`
          }
          description={
            previousSessionsWithWork.length > 0
              ? `You have not been assigned any role in ${workspace.activeSession?.name ?? "this session"} yet. Use the session selector above or jump to a previous session to review past records.`
              : isSubjectTeacherMode
                ? "Your class and subject teaching assignments have not yet been configured for this session. Request a subject allocation under Assignments."
                : "You have not yet been assigned as a Class Teacher for the active session. Contact your Branch Administrator."
          }
          action={
            previousSessionsWithWork.length > 0 ? (
              <PrimaryButton
                type="button"
                onClick={() => void handleSessionChange(previousSessionsWithWork[0].id)}
              >
                View {previousSessionsWithWork[0].name}
              </PrimaryButton>
            ) : isSubjectTeacherMode ? (
              <Link href="/teacher/assignments">
                <PrimaryButton type="button">View Assignment Status</PrimaryButton>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-6">
          {/* My Responsibilities (Stitch 12-Col Grid: Class Teacher 5 + Subject Teacher 7 in SUBJECT_TEACHER mode) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className={`${isSubjectTeacherMode ? "lg:col-span-5" : "lg:col-span-12"} space-y-3`}>
              <div className="flex items-center justify-between">
                <StatusBadge tone="info">Class Teacher</StatusBadge>
                <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                  {filteredClassAssignments.length} Class Assignment(s)
                </span>
              </div>

              {filteredClassAssignments.length === 0 ? (
                <SectionCard title="Class Teacher Scope">
                  <p className="text-xs text-[var(--text-muted)]">
                    No Class Teacher assignment in current filter.
                  </p>
                </SectionCard>
              ) : (
                filteredClassAssignments.map((cta) => {
                  const metric = workspace.classMetrics.find((m) => m.assignmentId === cta.id);
                  const pct =
                    metric && metric.subjectCount > 0
                      ? Math.round((metric.publishedSubjectCount / metric.subjectCount) * 100)
                      : 0;
                  return (
                    <SectionCard key={cta.id} title={cta.schoolClass.name}>
                      <div className="space-y-4">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono-tabular text-[var(--text-muted)]">
                            Session: {cta.academicSession.name}
                          </span>
                          <StatusBadge
                            status={isHistoricalSession ? "COMPLETED" : "ACTIVE"}
                            dot
                          >
                            {isHistoricalSession ? "Completed" : "Active"}
                          </StatusBadge>
                        </div>

                        <div className="grid grid-cols-3 gap-2.5 p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-xs">
                          <div>
                            <p className="text-[var(--text-muted)]">Students</p>
                            <p className="text-sm font-bold font-mono-tabular">
                              {metric?.studentCount ?? 0}
                            </p>
                          </div>
                          <div>
                            <p className="text-[var(--text-muted)]">Subjects</p>
                            <p className="text-sm font-bold font-mono-tabular">
                              {metric?.subjectCount ?? 0}
                            </p>
                          </div>
                          <div>
                            <p className="text-[var(--text-muted)]">Published</p>
                            <p className="text-sm font-bold font-mono-tabular text-emerald-500">
                              {metric?.publishedSubjectCount ?? 0} / {metric?.subjectCount ?? 0}
                            </p>
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                            <span>Result Processing Progress</span>
                            <span className="font-mono-tabular font-semibold text-[var(--text-primary)]">
                              {pct}%
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[var(--bg-surface-container)] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[var(--brand-primary)] transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 pt-1">
                          <Link
                            href={buildTeacherHref(
                              "/teacher/classes",
                              workspace.activeSession?.id,
                              workspace.branchActiveSessionId,
                              { classId: cta.schoolClass.id },
                            )}
                            className="flex-1"
                          >
                            <PrimaryButton type="button" className="w-full py-1.5 text-xs">
                              {isHistoricalSession ? "View Class Archive" : "Class Workspace"}
                            </PrimaryButton>
                          </Link>
                          {!isSubjectTeacherMode && (
                            <Link
                              href={buildTeacherHref(
                                "/teacher/classes",
                                workspace.activeSession?.id,
                                workspace.branchActiveSessionId,
                                { classId: cta.schoolClass.id, tab: "results" },
                              )}
                            >
                              <SecondaryButton type="button" className="py-1.5 text-xs">
                                <Edit3 className="w-3 h-3" />
                                <span>{isHistoricalSession ? "View Results" : "Manage Results"}</span>
                              </SecondaryButton>
                            </Link>
                          )}
                          {!isHistoricalSession && workspace.activeTerm?.isPromotionTerm && (
                            <Link href="/teacher/promotions">
                              <SecondaryButton type="button" className="py-1.5 text-xs">
                                <TrendingUp className="w-3 h-3" />
                                <span>Promotions</span>
                              </SecondaryButton>
                            </Link>
                          )}
                          {!isHistoricalSession && (
                            <SecondaryButton
                              type="button"
                              disabled={
                                !workspace.activeTerm ||
                                releasingClassId === cta.schoolClass.id
                              }
                              onClick={() =>
                                void handleReleasePartialResults(
                                  cta.schoolClass.id,
                                  cta.schoolClass.name,
                                )
                              }
                              className="py-1.5 text-xs"
                            >
                              <Send className="w-3 h-3" />
                              <span>
                                {releasingClassId === cta.schoolClass.id
                                  ? "Releasing..."
                                  : "Release Partial"}
                              </span>
                            </SecondaryButton>
                          )}
                        </div>
                      </div>
                    </SectionCard>
                  );
                })
              )}
            </div>

            {isSubjectTeacherMode && (
              <div className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between">
                  <StatusBadge tone="lime">Subject Teacher</StatusBadge>
                  <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                    {filteredTeachingAssignments.length} Subject Assignment(s)
                  </span>
                </div>

                {filteredTeachingAssignments.length === 0 ? (
                  <SectionCard title="Subject Assignments">
                    <p className="text-xs text-[var(--text-muted)]">
                      No Subject Teacher assignments matching this filter.
                    </p>
                  </SectionCard>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {filteredTeachingAssignments.map((ta) => {
                    const metric = workspace.subjectMetrics.find(
                      (m) => m.classSubjectId === ta.classSubjectId,
                    );
                    const statusLabel = metric?.sheetStatus ?? "NOT_STARTED";
                    return (
                      <SectionCard
                        key={ta.id}
                        title={ta.classSubject.subject.name}
                        description={`${ta.classSubject.schoolClass.name} · ${
                          metric?.studentCount ?? 0
                        } Students`}
                        actions={
                          <StatusBadge status={statusLabel}>
                            {statusLabel === "NOT_STARTED" ? "Not Started" : statusLabel}
                          </StatusBadge>
                        }
                      >
                        <div className="space-y-3">
                          <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-center justify-between text-xs">
                            <span className="text-[var(--text-muted)]">Scores Entered</span>
                            <span className="font-mono-tabular font-semibold">
                              {metric?.scoredCount ?? 0} / {metric?.totalRows ?? 0}
                            </span>
                          </div>

                          <div className="space-y-2">
                            <Link
                              href={buildTeacherHref(
                                "/teacher/subjects",
                                workspace.activeSession?.id,
                                workspace.branchActiveSessionId,
                                { classSubjectId: ta.classSubjectId },
                              )}
                              className="block"
                            >
                              <PrimaryButton type="button" className="w-full py-1.5 text-xs">
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>
                                  {isHistoricalSession || statusLabel === "PUBLISHED"
                                    ? "View Published Scores"
                                    : "Open Subject & Scores"}
                                </span>
                              </PrimaryButton>
                            </Link>
                          </div>
                        </div>
                      </SectionCard>
                    );
                  })}
                </div>
              )}
              </div>
            )}
          </div>

          {/* My Tasks */}
          {isSubjectTeacherMode && (
          <SectionCard
            title="My Tasks"
            description="Open subject score sheets and incoming teaching assignment requests within your scope."
            actions={
              <StatusBadge tone={pendingTasksCount > 0 ? "warning" : "success"}>
                {pendingTasksCount} Task(s)
              </StatusBadge>
            }
            noPadding
          >
            {actionableSubjectTasks.length === 0 && workspace.incomingRequests.length === 0 ? (
              <div className="p-6 text-xs text-[var(--text-muted)]">
                All assigned subject sheets are published or awaiting Branch approval, and no
                teaching requests are pending.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {actionableSubjectTasks.map((ta) => {
                  const m = workspace.subjectMetrics.find(
                    (sm) => sm.classSubjectId === ta.classSubjectId,
                  );
                  return (
                    <div
                      key={ta.id}
                      className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
                    >
                      <div>
                        <p className="text-sm font-semibold">
                          Complete {ta.classSubject.subject.name} result entry ({m?.scoredCount ?? 0}
                          /{m?.totalRows ?? 0} entered)
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {ta.classSubject.schoolClass.name} ·{" "}
                          {workspace.activeTerm?.name ?? "Active Term"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <StatusBadge status={m?.sheetStatus ?? "DRAFT"}>
                          {m?.sheetStatus ?? "NOT_STARTED"}
                        </StatusBadge>
                        <Link href={`/teacher/subjects?classSubjectId=${ta.classSubjectId}`}>
                          <PrimaryButton type="button" className="py-1.5 px-3 text-xs">
                            Enter Results
                          </PrimaryButton>
                        </Link>
                      </div>
                    </div>
                  );
                })}

                {workspace.incomingRequests.map((reqItem) => (
                  <div
                    key={reqItem.id}
                    className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <p className="text-sm font-semibold">
                        Respond to teaching request from {reqItem.teacherProfile.account.fullName}
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">
                        {reqItem.classSubject.schoolClass.name} · {reqItem.classSubject.subject.name}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <StatusBadge tone="warning">Pending</StatusBadge>
                      <Link href="/teacher/assignments">
                        <SecondaryButton type="button" className="py-1.5 px-3 text-xs">
                          Respond
                        </SecondaryButton>
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </SectionCard>
          )}

          {/* Recent Scoped Activity */}
          <SectionCard
            title="Recent Activity"
            description={
              isSubjectTeacherMode
                ? "Result saves, submissions, and publications within your assigned classes and subjects."
                : "Result saves, submissions, and publications within your assigned classes."
            }
            noPadding
          >
            {workspace.recentActivities.length === 0 ? (
              <div className="p-4 sm:p-6 text-xs text-[var(--text-muted)]">
                No recent result activity logged yet.
              </div>
            ) : (
              <>
                <ul className="sm:hidden divide-y divide-[var(--border-subtle)]">
                  {workspace.recentActivities.map((act) => (
                    <li key={act.id} className="px-4 py-3.5 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">
                          {formatActionLabel(act.action)}
                        </span>
                        <StatusBadge status={act.sheetStatus}>{act.sheetStatus}</StatusBadge>
                      </div>
                      <p className="text-[var(--text-muted)]">
                        {act.className} · {act.subjectName} · by {act.actorName}
                      </p>
                      <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                        {formatShortDate(act.createdAt)}
                      </p>
                    </li>
                  ))}
                </ul>
                <div className="hidden sm:block overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Activity</th>
                        <th className="px-5 py-3">Class</th>
                        <th className="px-5 py-3">Subject</th>
                        <th className="px-5 py-3">Timestamp</th>
                        <th className="px-5 py-3">Sheet Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {workspace.recentActivities.map((act) => (
                        <tr key={act.id} className="hover:bg-[var(--bg-surface-container)]/40">
                          <td className="px-5 py-3 font-medium">
                            {formatActionLabel(act.action)}
                            <span className="ml-2 text-xs text-[var(--text-muted)] font-normal">
                              by {act.actorName}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-xs text-[var(--text-muted)]">
                            {act.className}
                          </td>
                          <td className="px-5 py-3 text-xs text-[var(--text-muted)]">
                            {act.subjectName}
                          </td>
                          <td className="px-5 py-3 text-xs font-mono-tabular text-[var(--text-muted)]">
                            {formatShortDate(act.createdAt)}
                          </td>
                          <td className="px-5 py-3">
                            <StatusBadge status={act.sheetStatus}>{act.sheetStatus}</StatusBadge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </SectionCard>
        </div>
      )}
    </AppShell>
  );
}
