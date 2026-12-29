"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { BookOpen, CheckCircle2, GraduationCap } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  InlineLoadingState,
  KpiCard,
  PageHeader,
  PrimaryButton,
  SectionCard,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { InlineResultSheet } from "@/components/teacher/inline-result-sheet";
import { type TeacherWorkspaceDto } from "@/components/teacher/teacher-types";
import {
  buildTeacherHref,
  buildTeacherWorkspaceApiPath,
  TeacherSessionSwitcher,
} from "@/components/teacher/session-switcher";
import { useFeedback } from "@/components/ui/toast";

function TeacherSubjectsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [workspace, setWorkspace] = useState<TeacherWorkspaceDto | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState(
    () => searchParams.get("sessionId") ?? "",
  );
  const [selectedTermId, setSelectedTermId] = useState(() => searchParams.get("termId") ?? "");
  const selectedSessionRef = useRef(selectedSessionId);
  const selectedTermRef = useRef(selectedTermId);
  selectedSessionRef.current = selectedSessionId;
  selectedTermRef.current = selectedTermId;
  const [selectedCsId, setSelectedCsId] = useState("");
  const [activeTab, setActiveTab] = useState<"scores" | "students">("scores");
  const [loading, setLoading] = useState(true);
  const { setError } = useFeedback();

  const loadData = useCallback(
    async (sessionOverride?: string, termOverride?: string, resetSubjectSelection = false) => {
      const targetSid = sessionOverride !== undefined ? sessionOverride : selectedSessionRef.current;
      const targetTid = termOverride !== undefined ? termOverride : selectedTermRef.current;
      const ws = await apiFetch<TeacherWorkspaceDto>(
        buildTeacherWorkspaceApiPath(targetSid || undefined, targetTid || undefined),
      );
      setWorkspace(ws);
      const resolvedSid = ws.activeSession?.id ?? "";
      const resolvedTid = ws.activeTerm?.id ?? "";
      selectedSessionRef.current = resolvedSid;
      selectedTermRef.current = resolvedTid;
      setSelectedSessionId(resolvedSid);
      setSelectedTermId(resolvedTid);
      const paramCsId = searchParams.get("classSubjectId");
      const firstCsId = ws.profile.teachingAssignments[0]?.classSubjectId ?? "";
      setSelectedCsId((prev) => {
        if (!resetSubjectSelection && prev && ws.profile.teachingAssignments.some((t) => t.classSubjectId === prev)) {
          return prev;
        }
        return (paramCsId && ws.profile.teachingAssignments.some((t) => t.classSubjectId === paramCsId)
          ? paramCsId
          : firstCsId);
      });
    },
    [searchParams],
  );

  const handleSessionChange = async (nextSessionId: string) => {
    selectedSessionRef.current = nextSessionId;
    selectedTermRef.current = "";
    setSelectedSessionId(nextSessionId);
    setSelectedTermId("");
    setLoading(true);
    try {
      await loadData(nextSessionId, "", true);
    } catch (err) {
      if (err instanceof ApiClientError) setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleTermChange = async (nextTermId: string) => {
    selectedTermRef.current = nextTermId;
    setSelectedTermId(nextTermId);
    setLoading(true);
    try {
      await loadData(selectedSessionRef.current, nextTermId);
    } catch (err) {
      if (err instanceof ApiClientError) setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        await loadData();
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, loadData]);

  const activeTa = useMemo(
    () =>
      workspace?.profile.teachingAssignments.find((t) => t.classSubjectId === selectedCsId) ??
      workspace?.profile.teachingAssignments[0] ??
      null,
    [workspace, selectedCsId],
  );

  const activeMetric = useMemo(
    () =>
      workspace?.subjectMetrics.find((m) => m.classSubjectId === activeTa?.classSubjectId) ?? null,
    [workspace, activeTa],
  );

  const subjectStudents = useMemo(() => {
    if (!workspace || !activeTa) return [];
    return workspace.scopedStudents.filter(
      (st) => st.schoolClassId === activeTa.classSubject.schoolClass.id,
    );
  }, [workspace, activeTa]);

  const progressPct =
    activeMetric && activeMetric.totalRows > 0
      ? Math.round((activeMetric.scoredCount / activeMetric.totalRows) * 100)
      : 0;

  const formatSheetStatus = (status?: string | null): string => {
    switch (status ?? "NOT_STARTED") {
      case "NOT_STARTED":
        return "Not Started";
      case "UNDER_BRANCH_REVIEW":
        return "Under Review";
      case "RETURNED_FOR_CORRECTION":
        return "Needs Revision";
      case "DRAFT":
        return "Draft";
      case "SUBMITTED":
        return "Submitted";
      case "REOPENED":
        return "Reopened";
      case "PUBLISHED":
        return "Published";
      default:
        return (status ?? "Not Started").replace(/_/g, " ");
    }
  };

  const isHistoricalSession = Boolean(workspace?.isHistoricalSession);
  const isSubjectTeacherMode = workspace
    ? workspace.branchSettings.resultEntryMode !== "CLASS_TEACHER"
    : account?.branchResultEntryMode !== "CLASS_TEACHER";

  const pastSubjectSessions =
    workspace?.availableSessions?.filter(
      (s) => s.id !== workspace.activeSession?.id && s.subjectCount > 0,
    ) ?? [];

  return (
    <AppShell activeNav={isSubjectTeacherMode ? "teacher-subjects" : "teacher-classes"} account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Teacher Workspace", "My Subjects"]}
        title={activeTa && isSubjectTeacherMode ? activeTa.classSubject.subject.name : "My Subjects"}
        subtitle={
          !isSubjectTeacherMode
            ? "This branch uses Class Teacher result entry mode."
            : activeTa && workspace
              ? `${activeTa.classSubject.schoolClass.name} · ${
                  workspace.activeSession?.name ?? "Session"
                }${workspace.activeTerm ? ` · ${workspace.activeTerm.name}` : " · No active term yet"}`
              : "Manage score entry and track published subject results."
        }
        meta={
          isSubjectTeacherMode && workspace ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {activeMetric && (
                <StatusBadge status={activeMetric.sheetStatus}>
                  {formatSheetStatus(activeMetric.sheetStatus)}
                </StatusBadge>
              )}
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
          isSubjectTeacherMode && workspace ? (
            <div className="flex flex-wrap items-center gap-2">
              <TeacherSessionSwitcher
                workspace={workspace}
                selectedSessionId={selectedSessionId}
                onSessionChange={(sid) => void handleSessionChange(sid)}
                selectedTermId={selectedTermId}
                onTermChange={(tid) => void handleTermChange(tid)}
                showTermSelector={isHistoricalSession}
              />
              {workspace.profile.teachingAssignments.length > 1 && (
                <select
                  aria-label="Select Subject"
                  value={activeTa?.classSubjectId ?? ""}
                  onChange={(e) => setSelectedCsId(e.target.value)}
                  className="w-full sm:w-auto px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium"
                >
                  {workspace.profile.teachingAssignments.map((ta) => (
                    <option key={ta.id} value={ta.classSubjectId}>
                      {ta.classSubject.subject.name} · {ta.classSubject.schoolClass.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ) : undefined
        }
      />

      {loading ? (
        <InlineLoadingState label="Loading subject workspace..." />
      ) : !isSubjectTeacherMode ? (
        <EmptyState
          icon={<BookOpen className="w-5 h-5" />}
          title="Branch uses Class Teacher mode"
          description="Subject Teacher views are hidden because this branch enters and manages all subject scores directly from My Classes or Results."
          action={
            <Link href="/teacher/classes">
              <PrimaryButton type="button">Go to My Classes</PrimaryButton>
            </Link>
          }
        />
      ) : !activeTa ? (
        <EmptyState
          icon={<BookOpen className="w-5 h-5" />}
          title={`No subject assignments in ${workspace?.activeSession?.name ?? "this session"}`}
          description={
            pastSubjectSessions.length > 0
              ? `You have no subject assignments in ${workspace?.activeSession?.name ?? "this session"}, but you taught ${pastSubjectSessions[0].subjectCount} subject(s) in ${pastSubjectSessions[0].name}.`
              : (workspace?.summary.classesManaged ?? 0) > 0
                ? `You are assigned as a Class Teacher in ${workspace?.activeSession?.name ?? "this session"} rather than Subject Teacher.`
                : "Request a subject assignment or contact your Branch Administrator."
          }
          action={
            pastSubjectSessions.length > 0 ? (
              <PrimaryButton
                type="button"
                onClick={() => void handleSessionChange(pastSubjectSessions[0].id)}
              >
                View {pastSubjectSessions[0].name} Subjects
              </PrimaryButton>
            ) : (workspace?.summary.classesManaged ?? 0) > 0 ? (
              <Link
                href={buildTeacherHref(
                  "/teacher/classes",
                  workspace?.activeSession?.id,
                  workspace?.branchActiveSessionId,
                )}
              >
                <PrimaryButton type="button">Go to My Class</PrimaryButton>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
            {(
              [
                { id: "scores", label: "Score Entry & Sheet" },
                { id: "students", label: `Students (${subjectStudents.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-3.5 py-1.5 rounded-[var(--radius-md)] text-xs font-semibold transition-colors ${
                  activeTab === tab.id
                    ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
                    : "bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === "scores" && (
            <div className="space-y-4 sm:space-y-6">
              <section className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                <KpiCard
                  label="Assigned Students"
                  value={activeMetric?.studentCount ?? 0}
                  subtext={activeTa.classSubject.schoolClass.name}
                  icon={<GraduationCap className="w-4 h-4" />}
                />
                <KpiCard
                  label="Completion Progress"
                  value={`${progressPct}%`}
                  subtext={`${activeMetric?.scoredCount ?? 0} of ${
                    activeMetric?.totalRows ?? 0
                  } scored`}
                  icon={<CheckCircle2 className="w-4 h-4" />}
                  tone="success"
                />
                <KpiCard
                  label="Sheet Status"
                  value={formatSheetStatus(activeMetric?.sheetStatus)}
                  subtext={activeMetric?.academicTermName ?? "Active Term"}
                  icon={<BookOpen className="w-4 h-4" />}
                  tone="info"
                  className="col-span-2 sm:col-span-1"
                />
              </section>

              <InlineResultSheet
                sheetId={activeMetric?.sheetId ?? null}
                classSubjectId={activeTa.classSubjectId}
                academicTermId={workspace?.activeTerm?.id}
                subjectLabel={`${activeTa.classSubject.subject.name} · ${activeTa.classSubject.schoolClass.name}`}
                allowEdit={!isHistoricalSession && Boolean(workspace?.activeTerm)}
                canOpenIfMissing={!isHistoricalSession && Boolean(workspace?.activeTerm)}
                uploadWindowOpen={workspace?.branchSettings.resultUploadOpen ?? true}
                onMutated={() => void loadData()}
              />

              <SectionCard
                title="Submission Routing"
                description="Configured by your branch administrator."
              >
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  Approval Mode:{" "}
                  <strong className="text-[var(--text-primary)]">
                    {workspace?.branchSettings.approvalMode}
                  </strong>{" "}
                  —{" "}
                  {workspace?.branchSettings.approvalMode === "DIRECT_PUBLISH"
                    ? "submitting your scores publishes immediately to the class record."
                    : "submitting your scores sends the sheet directly to the Branch Administrator for approval and publication."}
                </p>
              </SectionCard>
            </div>
          )}

          {activeTab === "students" && (
            <SectionCard
              title={`${activeTa.classSubject.subject.name} Student Roster`}
              noPadding
            >
              {subjectStudents.length === 0 ? (
                <div className="p-6 text-xs text-[var(--text-muted)]">
                  No students enrolled in {activeTa.classSubject.schoolClass.name} yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Student</th>
                        <th className="px-5 py-3">Admission #</th>
                        <th className="px-5 py-3 text-right">Score % (2dp)</th>
                        <th className="px-5 py-3">Grade</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {subjectStudents.map((st) => {
                        const subjRes = st.authorizedResults.find(
                          (r) => r.classSubjectId === activeTa.classSubjectId,
                        );
                        return (
                          <tr key={st.studentId}>
                            <td className="px-5 py-3.5 font-semibold">{st.fullName}</td>
                            <td className="px-5 py-3.5 font-mono-tabular text-xs text-[var(--text-muted)]">
                              {st.admissionNumber}
                            </td>
                            <td className="px-5 py-3.5 text-right font-mono-tabular">
                              {subjRes?.percentage !== null && subjRes?.percentage !== undefined
                                ? `${subjRes.percentage.toFixed(2)}%`
                                : "—"}
                            </td>
                            <td className="px-5 py-3.5 font-mono-tabular font-bold">
                              {subjRes?.gradeLabel ?? "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          )}
        </div>
      )}
    </AppShell>
  );
}

export default function TeacherSubjectsPage() {
  return (
    <Suspense fallback={<InlineLoadingState label="Loading subject workspace..." />}>
      <TeacherSubjectsContent />
    </Suspense>
  );
}
