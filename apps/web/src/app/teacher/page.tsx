"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  BookOpen,
  Calculator,
  CheckCircle2,
  Clock,
  Edit3,
  Lock,
  RefreshCw,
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

interface TeacherWorkspaceDto {
  profile: {
    id: string;
    classTeacherAssignments: Array<{
      id: string;
      schoolClass: { id: string; name: string };
      classArm: { name: string } | null;
      academicSession: { id: string; name: string };
    }>;
    teachingAssignments: Array<{
      id: string;
      classSubject: { id: string; schoolClass: { name: string }; subject: { name: string; code: string } };
      classArm: { name: string } | null;
    }>;
    teachingAssignmentRequests: Array<{
      id: string;
      status: string;
      classSubject: { schoolClass: { name: string }; subject: { name: string } };
    }>;
  };
  incomingRequests: Array<{
    id: string;
    requestMessage: string | null;
    teacherProfile: { account: { fullName: string; username: string } };
    classSubject: { schoolClass: { name: string }; subject: { name: string; code: string } };
    classArm: { name: string } | null;
  }>;
}

interface ClassSubjectOption {
  id: string;
  schoolClass: { name: string };
  subject: { name: string; code: string };
}

interface SessionOption {
  id: string;
  name: string;
  status: string;
  terms: Array<{ id: string; name: string; status: string }>;
}

interface ResultSheetSummary {
  id: string;
  status: string;
  resultEntryModeSnapshot: string;
  approvalModeSnapshot: string;
  currentVersion: number;
  classSubject: { id: string; schoolClass: { name: string }; subject: { name: string; code: string } };
  academicTerm: { name: string };
  classArm: { name: string } | null;
}

type CellEntryStatus = "SCORED" | "ABSENT" | "MISSING" | "EXEMPTED" | "NOT_APPLICABLE";

interface ResultSheetDetail {
  id: string;
  status: string;
  currentVersion: number;
  resultEntryModeSnapshot?: string;
  classSubject?: { schoolClass: { name: string }; subject: { name: string; code: string } };
  academicTerm?: { name: string };
  assessmentStructure: {
    components: Array<{ id: string; code: string; name: string; maxScore: string }>;
  };
  studentSubjectResults: Array<{
    id: string;
    subjectTermStatus: string;
    totalScore: string | null;
    percentage: string | null;
    gradeLabel: string | null;
    studentEnrollment: {
      student: { admissionNumber: string; firstName: string; lastName: string };
    };
    assessmentScores: Array<{
      assessmentComponentId: string;
      entryStatus: CellEntryStatus;
      score: string | null;
    }>;
  }>;
}

interface CellDraft {
  entryStatus: CellEntryStatus;
  score: string;
}

export default function UnifiedTeacherPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [workspace, setWorkspace] = useState<TeacherWorkspaceDto | null>(null);
  const [classSubjects, setClassSubjects] = useState<ClassSubjectOption[]>([]);
  const [sessions, setSessions] = useState<SessionOption[]>([]);
  const [sheets, setSheets] = useState<ResultSheetSummary[]>([]);
  const [selectedSheet, setSelectedSheet] = useState<ResultSheetDetail | null>(null);
  const [cellDrafts, setCellDrafts] = useState<Record<string, CellDraft>>({});
  const [activeTab, setActiveTab] = useState<"overview" | "scores" | "requests">("overview");
  const [releaseTermByClass, setReleaseTermByClass] = useState<Record<string, string>>({});
  const [releasingClassId, setReleasingClassId] = useState<string | null>(null);

  const [reqClassSubjectId, setReqClassSubjectId] = useState("");
  const [reqMessage, setReqMessage] = useState("");
  const [openingSubjectId, setOpeningSubjectId] = useState<string | null>(null);
  const [savingScores, setSavingScores] = useState(false);
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  const hydrateDraftsFromSheet = (sheet: ResultSheetDetail) => {
    const next: Record<string, CellDraft> = {};
    for (const row of sheet.studentSubjectResults) {
      for (const comp of sheet.assessmentStructure.components) {
        const existing = row.assessmentScores.find((s) => s.assessmentComponentId === comp.id);
        const key = `${row.id}:${comp.id}`;
        next[key] = {
          entryStatus: (existing?.entryStatus ?? "MISSING") as CellEntryStatus,
          score: existing?.score !== null && existing?.score !== undefined ? String(existing.score) : "",
        };
      }
    }
    setCellDrafts(next);
  };

  const openSheet = useCallback(async (sheetId: string) => {
    const detail = await apiFetch<{ sheet: ResultSheetDetail }>(`/api/v1/results/sheets/${sheetId}`);
    setSelectedSheet(detail.sheet);
    hydrateDraftsFromSheet(detail.sheet);
  }, []);

  const openOrCreateSubjectSheet = async (classSubjectId: string) => {
    setError(null);
    setNotice(null);
    setOpeningSubjectId(classSubjectId);
    try {
      const detail = await apiFetch<{ sheet: ResultSheetDetail }>("/api/v1/results/sheets/open", {
        method: "POST",
        body: JSON.stringify({ classSubjectId }),
      });
      setSelectedSheet(detail.sheet);
      hydrateDraftsFromSheet(detail.sheet);
      setActiveTab("scores");
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to open subject score sheet");
    } finally {
      setOpeningSubjectId(null);
    }
  };

  const refreshWorkspace = useCallback(async () => {
    const [ws, csRes, sessRes, sheetsRes] = await Promise.all([
      apiFetch<TeacherWorkspaceDto>("/api/v1/teachers/my-workspace"),
      apiFetch<{ classSubjects: ClassSubjectOption[] }>("/api/v1/academics/class-subjects"),
      apiFetch<{ sessions: SessionOption[] }>("/api/v1/academics/sessions").catch(() => ({
        sessions: [],
      })),
      apiFetch<{ sheets: ResultSheetSummary[] }>("/api/v1/results/sheets").catch(() => ({
        sheets: [],
      })),
    ]);
    setWorkspace(ws);
    setClassSubjects(csRes.classSubjects);
    setSessions(sessRes.sessions);
    setSheets(sheetsRes.sheets);
    if (!reqClassSubjectId && csRes.classSubjects[0]) {
      setReqClassSubjectId(csRes.classSubjects[0].id);
    }
    if (sheetsRes.sheets[0] && !selectedSheet) {
      await openSheet(sheetsRes.sheets[0].id);
    }
  }, [reqClassSubjectId, selectedSheet, openSheet]);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        try {
          await refreshWorkspace();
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
  }, [router, refreshWorkspace]);

  const handleSubmitRequest = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/teachers/teaching-requests", {
        method: "POST",
        body: JSON.stringify({
          classSubjectId: reqClassSubjectId,
          requestMessage: reqMessage || undefined,
        }),
      });
      setReqMessage("");
      setNotice("Subject teaching request submitted to Class Teacher.");
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to submit request");
    }
  };

  const handleReviewRequest = async (id: string, decision: "APPROVED" | "REJECTED") => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/teachers/teaching-requests/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      setNotice(`Teaching request ${decision.toLowerCase()}.`);
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Review failed");
    }
  };

  const handleReleasePartialResults = async (
    schoolClassId: string,
    className: string,
    academicTermId: string,
  ) => {
    if (!academicTermId) return;
    setReleasingClassId(schoolClassId);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ cards: Array<{ id: string }> }>("/api/v1/reports/class-release", {
        method: "POST",
        body: JSON.stringify({ schoolClassId, academicTermId }),
      });
      setNotice(
        `Released available published results for ${className} to ${res.cards.length} student(s) on Student Portal.`,
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to release results to students",
      );
    } finally {
      setReleasingClassId(null);
    }
  };

  const updateCell = (
    ssrId: string,
    componentId: string,
    patch: Partial<CellDraft>,
  ) => {
    const key = `${ssrId}:${componentId}`;
    setCellDrafts((prev) => {
      const current = prev[key] ?? { entryStatus: "MISSING" as CellEntryStatus, score: "" };
      const updated = { ...current, ...patch };
      if (patch.score !== undefined) {
        updated.entryStatus = patch.score.trim() !== "" ? "SCORED" : "MISSING";
      } else if (patch.entryStatus && patch.entryStatus !== "SCORED") {
        updated.score = "";
      }
      return { ...prev, [key]: updated };
    });
  };

  const handleSaveScores = async () => {
    if (!selectedSheet) return;
    setSavingScores(true);
    setError(null);
    setNotice(null);

    try {
      const entries: Array<{
        studentSubjectResultId: string;
        assessmentComponentId: string;
        entryStatus: CellEntryStatus;
        score: number | null;
      }> = [];

      for (const row of selectedSheet.studentSubjectResults) {
        for (const comp of selectedSheet.assessmentStructure.components) {
          const draft = cellDrafts[`${row.id}:${comp.id}`];
          if (!draft) continue;
          const isScored = draft.entryStatus === "SCORED";
          const numericScore = isScored ? Number(draft.score) : null;
          if (isScored && (draft.score.trim() === "" || Number.isNaN(numericScore))) {
            throw new Error(
              `Missing numeric score for ${row.studentEnrollment.student.lastName} (${comp.code}) when marked SCORED`,
            );
          }
          entries.push({
            studentSubjectResultId: row.id,
            assessmentComponentId: comp.id,
            entryStatus: draft.entryStatus,
            score: numericScore,
          });
        }
      }

      await apiFetch(`/api/v1/results/sheets/${selectedSheet.id}/scores`, {
        method: "PUT",
        body: JSON.stringify({ entries }),
      });
      setNotice("Draft scores saved and percentages calculated cleanly.");
      await openSheet(selectedSheet.id);
      await refreshWorkspace();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to save scores",
      );
    } finally {
      setSavingScores(false);
    }
  };

  const handleSheetTransition = async (
    path: string,
    body: Record<string, unknown>,
    label: string,
  ) => {
    if (!selectedSheet) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(path, { method: "POST", body: JSON.stringify(body) });
      setNotice(`${label} succeeded.`);
      await openSheet(selectedSheet.id);
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : `${label} failed`);
    }
  };

  const isSheetEditable =
    selectedSheet?.status === "DRAFT" ||
    selectedSheet?.status === "RETURNED_FOR_CORRECTION" ||
    selectedSheet?.status === "REOPENED";

  const classAssignmentsCount = workspace?.profile.classTeacherAssignments.length ?? 0;
  const subjectAssignmentsCount = workspace?.profile.teachingAssignments.length ?? 0;
  const incomingCount = workspace?.incomingRequests.length ?? 0;
  const totalSheetMax =
    selectedSheet?.assessmentStructure.components.reduce(
      (acc, c) => acc + Number(c.maxScore),
      0,
    ) ?? 100;

  return (
    <AppShell activeNav="teacher" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Teacher Workspace"]}
        title={`Welcome back, ${account?.fullName ?? "Teacher"}`}
        subtitle="Unified workspace across Class Teacher oversight and Subject Teacher score entry."
        meta={
          <div className="flex flex-wrap gap-1.5">
            {classAssignmentsCount > 0 && <StatusBadge tone="info">Class Teacher ({classAssignmentsCount})</StatusBadge>}
            {subjectAssignmentsCount > 0 && <StatusBadge tone="lime">Subject Teacher ({subjectAssignmentsCount})</StatusBadge>}
          </div>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/teacher/promotions">
              <SecondaryButton type="button">
                <TrendingUp className="w-3.5 h-3.5" />
                <span>Promotions</span>
              </SecondaryButton>
            </Link>
            <PrimaryButton type="button" onClick={() => setActiveTab("scores")}>
              <Edit3 className="w-3.5 h-3.5" />
              <span>Open Score Entry</span>
            </PrimaryButton>
          </div>
        }
      />

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Classes Managed"
          value={classAssignmentsCount}
          subtext="Class teacher oversight"
          icon={<UserCheck className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Subject Assignments"
          value={subjectAssignmentsCount}
          subtext="Authorized subject offerings"
          icon={<BookOpen className="w-4 h-4" />}
        />
        <KpiCard
          label="Active Result Sheets"
          value={sheets.length}
          subtext="Available for score entry or review"
          icon={<Calculator className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Pending Requests"
          value={incomingCount}
          subtext="Awaiting Class Teacher decision"
          icon={<Clock className="w-4 h-4" />}
          tone={incomingCount > 0 ? "warning" : "default"}
        />
      </section>

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
        {(
          [
            { id: "overview", label: "My Responsibilities" },
            { id: "scores", label: `Score Entry Grid (${sheets.length})` },
            { id: "requests", label: `Requests (${incomingCount})` },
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

      {loading ? (
        <InlineLoadingState label="Loading teacher workspace..." />
      ) : workspace ? (
        <>
          {activeTab === "overview" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <SectionCard
                title="Class Teacher Assignments"
                description="Class oversight, Class Teacher submission review, and manual student promotions"
                className="lg:col-span-5"
              >
                {workspace.profile.classTeacherAssignments.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">No active Class Teacher assignments.</p>
                ) : (
                  <div className="space-y-3">
                    {workspace.profile.classTeacherAssignments.map((cta) => {
                      const sessionTerms =
                        sessions.find((s) => s.id === cta.academicSession.id)?.terms ?? [];
                      const selectedTermId = releaseTermByClass[cta.id] ?? "";
                      return (
                        <div
                          key={cta.id}
                          className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 p-4 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold">{cta.schoolClass.name}</h3>
                            <StatusBadge status="ACTIVE" dot>
                              Active
                            </StatusBadge>
                          </div>
                          <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                            Session: {cta.academicSession.name}
                          </p>
                          <div className="flex flex-wrap gap-2 pt-1">
                            <SecondaryButton type="button" onClick={() => setActiveTab("scores")}>
                              View Class Sheets
                            </SecondaryButton>
                            <Link href="/teacher/promotions">
                              <SecondaryButton type="button">Manage Promotions</SecondaryButton>
                            </Link>
                          </div>
                          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-2">
                            <p className="text-[11px] text-[var(--text-muted)]">
                              Complete term results release automatically when every subject publishes.
                              Trigger early release below if some subjects are still pending:
                            </p>
                            <div className="flex flex-wrap items-center gap-2">
                              <select
                                value={selectedTermId}
                                onChange={(e) =>
                                  setReleaseTermByClass((prev) => ({
                                    ...prev,
                                    [cta.id]: e.target.value,
                                  }))
                                }
                                className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                              >
                                <option value="">Select term...</option>
                                {sessionTerms.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.name}
                                  </option>
                                ))}
                              </select>
                              <PrimaryButton
                                type="button"
                                disabled={
                                  !selectedTermId || releasingClassId === cta.schoolClass.id
                                }
                                onClick={() =>
                                  void handleReleasePartialResults(
                                    cta.schoolClass.id,
                                    cta.schoolClass.name,
                                    selectedTermId,
                                  )
                                }
                                className="py-1.5 px-3 text-xs"
                              >
                                <Send className="w-3 h-3" />
                                <span>
                                  {releasingClassId === cta.schoolClass.id
                                    ? "Releasing..."
                                    : "Release Partial Results"}
                                </span>
                              </PrimaryButton>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </SectionCard>

              <SectionCard
                title="Subject Teaching Assignments"
                description="Assigned class subjects ready for CA & Exam score entry"
                className="lg:col-span-7"
              >
                {workspace.profile.teachingAssignments.length === 0 ? (
                  <EmptyState
                    icon={<BookOpen className="w-5 h-5" />}
                    title="No active subject assignments"
                    description="Request a subject allocation under the Requests tab or contact your Branch Head."
                    action={
                      <SecondaryButton type="button" onClick={() => setActiveTab("requests")}>
                        Request Subject Allocation
                      </SecondaryButton>
                    }
                  />
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {workspace.profile.teachingAssignments.map((ta) => {
                      const matchingSheet = sheets.find(
                        (s) => s.classSubject.id === ta.classSubject.id,
                      );
                      return (
                        <div
                          key={ta.id}
                          className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 p-4 flex flex-col justify-between gap-3"
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-sm font-semibold">{ta.classSubject.subject.name}</h3>
                              <StatusBadge status={matchingSheet?.status ?? "ACTIVE"}>
                                {matchingSheet?.status ?? ta.classSubject.subject.code}
                              </StatusBadge>
                            </div>
                            <p className="text-xs text-[var(--text-muted)] mt-1">
                              {ta.classSubject.schoolClass.name}
                            </p>
                          </div>
                          {matchingSheet ? (
                            <PrimaryButton
                              type="button"
                              onClick={() => {
                                void openSheet(matchingSheet.id);
                                setActiveTab("scores");
                              }}
                              className="w-full"
                            >
                              Open Score Sheet ({matchingSheet.academicTerm.name})
                            </PrimaryButton>
                          ) : (
                            <PrimaryButton
                              type="button"
                              disabled={openingSubjectId === ta.classSubject.id}
                              onClick={() => void openOrCreateSubjectSheet(ta.classSubject.id)}
                              className="w-full"
                            >
                              {openingSubjectId === ta.classSubject.id
                                ? "Opening Score Sheet..."
                                : "Open Score Sheet"}
                            </PrimaryButton>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </SectionCard>
            </div>
          )}

          {activeTab === "scores" && (
            <div className="space-y-4">
              {sheets.length === 0 ? (
                <EmptyState
                  icon={<Calculator className="w-5 h-5" />}
                  title="No result sheets open yet"
                  description="Apply the Branch Assessment Standard for the active term or open one of your assigned subjects from Overview."
                />
              ) : (
                <>
                  {/* Contextual Sheet Bar */}
                  <SectionCard>
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex flex-wrap items-center gap-3">
                        <select
                          value={selectedSheet?.id ?? ""}
                          onChange={(e) => void openSheet(e.target.value)}
                          className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-semibold"
                        >
                          {sheets.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.classSubject.schoolClass.name} · {s.classSubject.subject.name} (
                              {s.academicTerm.name}) — {s.status}
                            </option>
                          ))}
                        </select>
                        {selectedSheet && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {selectedSheet.assessmentStructure.components.map((c) => (
                              <span
                                key={c.id}
                                className="px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-mono-tabular"
                              >
                                {c.code} (Max {c.maxScore})
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      {selectedSheet && (
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={selectedSheet.status} dot>
                            {selectedSheet.status}
                            {selectedSheet.currentVersion > 0
                              ? ` · v${selectedSheet.currentVersion}`
                              : ""}
                          </StatusBadge>
                          {isSheetEditable && (
                            <>
                              <SecondaryButton
                                type="button"
                                onClick={() =>
                                  void handleSheetTransition(
                                    `/api/v1/results/sheets/${selectedSheet.id}/sync-roster`,
                                    {},
                                    "Sync Roster",
                                  )
                                }
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>Sync Roster</span>
                              </SecondaryButton>
                              <SecondaryButton
                                type="button"
                                disabled={savingScores}
                                onClick={() => void handleSaveScores()}
                              >
                                {savingScores ? "Saving..." : "Save Draft Scores"}
                              </SecondaryButton>
                              <PrimaryButton
                                type="button"
                                onClick={() =>
                                  void handleSheetTransition(
                                    `/api/v1/results/sheets/${selectedSheet.id}/submit`,
                                    {},
                                    "Submit Sheet",
                                  )
                                }
                              >
                                <Send className="w-3.5 h-3.5" />
                                <span>Submit Result Sheet</span>
                              </PrimaryButton>
                            </>
                          )}
                        </div>
                      )}
                    </div>

                    {selectedSheet && !isSheetEditable && (
                      <div className="mt-4 rounded-[var(--radius-md)] bg-[var(--status-info-bg)] text-[var(--status-info)] px-3.5 py-2.5 text-xs flex items-center gap-2">
                        <Lock className="w-4 h-4 shrink-0" />
                        <span>
                          <strong>Read-only Result Sheet:</strong> Status is{" "}
                          <span className="font-mono-tabular font-semibold">{selectedSheet.status}</span>.
                          Score edits are locked unless returned or reopened via the audit correction workflow.
                        </span>
                      </div>
                    )}
                  </SectionCard>

                  {/* Interactive Score Entry Grid */}
                  {selectedSheet && (
                    <SectionCard
                      title={`${selectedSheet.classSubject?.schoolClass.name ?? ""} · ${
                        selectedSheet.classSubject?.subject.name ?? ""
                      } Score Entry Grid`}
                      description="Enter assessment scores directly. Leave cells blank if no score is recorded."
                      noPadding
                    >
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-sm">
                          <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                            <tr>
                              <th className="px-4 py-3">Student</th>
                              <th className="px-4 py-3">Admission #</th>
                              {selectedSheet.assessmentStructure.components.map((comp) => (
                                <th key={comp.id} className="px-4 py-3">
                                  {comp.code} (Max {comp.maxScore})
                                </th>
                              ))}
                              <th className="px-4 py-3 text-right">Preview Total</th>
                              <th className="px-4 py-3 text-right">Stored % (2dp)</th>
                              <th className="px-4 py-3">Row Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border-subtle)]">
                            {selectedSheet.studentSubjectResults.map((row) => {
                              const liveSum = selectedSheet.assessmentStructure.components.reduce(
                                (sum, comp) => {
                                  const draft = cellDrafts[`${row.id}:${comp.id}`];
                                  if (draft?.entryStatus === "SCORED" && draft.score.trim() !== "") {
                                    const num = Number(draft.score);
                                    return sum + (Number.isNaN(num) ? 0 : num);
                                  }
                                  return sum;
                                },
                                0,
                              );
                              return (
                                <tr key={row.id} className="hover:bg-[var(--bg-surface-container)]/30">
                                  <td className="px-4 py-3 font-semibold">
                                    {row.studentEnrollment.student.firstName}{" "}
                                    {row.studentEnrollment.student.lastName}
                                  </td>
                                  <td className="px-4 py-3 font-mono-tabular text-xs text-[var(--text-muted)]">
                                    {row.studentEnrollment.student.admissionNumber}
                                  </td>
                                  {selectedSheet.assessmentStructure.components.map((comp) => {
                                    const key = `${row.id}:${comp.id}`;
                                    const draft = cellDrafts[key] ?? {
                                      entryStatus: "MISSING" as CellEntryStatus,
                                      score: "",
                                    };
                                    return (
                                      <td key={comp.id} className="px-4 py-2.5">
                                        <input
                                          type="number"
                                          step="0.01"
                                          min={0}
                                          max={Number(comp.maxScore)}
                                          disabled={!isSheetEditable}
                                          value={draft.score}
                                          onChange={(e) =>
                                            updateCell(row.id, comp.id, { score: e.target.value })
                                          }
                                          placeholder="—"
                                          aria-label={`${row.studentEnrollment.student.lastName} ${comp.code} score`}
                                          className="w-24 px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular disabled:opacity-50"
                                        />
                                      </td>
                                    );
                                  })}
                                  <td className="px-4 py-3 text-right font-mono-tabular text-xs font-semibold">
                                    {liveSum} / {totalSheetMax}
                                  </td>
                                  <td className="px-4 py-3 text-right font-mono-tabular text-xs">
                                    {row.percentage !== null
                                      ? `${Number(row.percentage).toFixed(2)}% (${row.gradeLabel ?? "—"})`
                                      : "—"}
                                  </td>
                                  <td className="px-4 py-3">
                                    <StatusBadge status={row.subjectTermStatus}>
                                      {row.subjectTermStatus}
                                    </StatusBadge>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </SectionCard>
                  )}
                </>
              )}
            </div>
          )}

          {activeTab === "requests" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <SectionCard
                title={`Incoming Class Teacher Review Queue (${incomingCount})`}
                description="Subject Teacher allocation requests targeting classes you oversee."
              >
                {workspace.incomingRequests.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">No pending requests to review.</p>
                ) : (
                  <div className="space-y-3">
                    {workspace.incomingRequests.map((reqItem) => (
                      <div
                        key={reqItem.id}
                        className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 p-4 space-y-2.5 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-sm">
                            {reqItem.teacherProfile.account.fullName}{" "}
                            <span className="font-mono-tabular font-normal text-[var(--text-muted)]">
                              (@{reqItem.teacherProfile.account.username})
                            </span>
                          </p>
                          <p className="text-[var(--text-muted)] mt-0.5">
                            Requesting: {reqItem.classSubject.schoolClass.name}{" "}
                            {reqItem.classSubject.subject.name}
                          </p>
                          {reqItem.requestMessage && (
                            <p className="mt-1 italic text-[var(--text-muted)]">
                              “{reqItem.requestMessage}”
                            </p>
                          )}
                        </div>
                        <div className="flex gap-2">
                          <PrimaryButton
                            type="button"
                            onClick={() => void handleReviewRequest(reqItem.id, "APPROVED")}
                            className="py-1.5 px-3"
                          >
                            Approve
                          </PrimaryButton>
                          <SecondaryButton
                            type="button"
                            onClick={() => void handleReviewRequest(reqItem.id, "REJECTED")}
                            className="py-1.5 px-3"
                          >
                            Reject
                          </SecondaryButton>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>

              <SectionCard
                title="Request Subject Allocation"
                description="Submit a teaching request for Class Teacher or Branch Head approval."
              >
                <form onSubmit={handleSubmitRequest} className="space-y-3">
                  <select
                    required
                    value={reqClassSubjectId}
                    onChange={(e) => setReqClassSubjectId(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    {classSubjects.map((cs) => (
                      <option key={cs.id} value={cs.id}>
                        {cs.schoolClass.name} · {cs.subject.name} ({cs.subject.code})
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={reqMessage}
                    onChange={(e) => setReqMessage(e.target.value)}
                    placeholder="Optional note for Class Teacher"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                  <PrimaryButton type="submit" disabled={!reqClassSubjectId}>
                    Submit Teaching Request
                  </PrimaryButton>
                </form>
              </SectionCard>
            </div>
          )}
        </>
      ) : null}
    </AppShell>
  );
}
