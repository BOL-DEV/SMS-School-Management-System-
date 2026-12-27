"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { computeCompetitionPositions } from "@bolxolve/utils";
import {
  CheckCircle2,
  Download,
  FileText,
  Layers,
  MessageSquare,
  Search,
  Send,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  InlineLoadingState,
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
import {
  ApiClientError,
  apiFetch,
  getCsrfTokenFromDocument,
  resolveFilenameFromContentDisposition,
  triggerBlobDownload,
} from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";
import { type TeacherWorkspaceDto } from "@/components/teacher/teacher-types";
import {
  buildTeacherWorkspaceApiPath,
  TeacherSessionSwitcher,
} from "@/components/teacher/session-switcher";

export default function TeacherReportsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [workspace, setWorkspace] = useState<TeacherWorkspaceDto | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const selectedSessionRef = useRef("");
  selectedSessionRef.current = selectedSessionId;
  const [selectedTermIds, setSelectedTermIds] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [downloadingStudentId, setDownloadingStudentId] = useState<string | null>(null);
  const [releasing, setReleasing] = useState(false);
  const [noteTarget, setNoteTarget] = useState<{
    enrollmentId: string;
    studentName: string;
    termId: string;
    overallAvg: number | null;
  } | null>(null);
  const [noteBody, setNoteBody] = useState("");
  const [loadingNote, setLoadingNote] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  const handleOpenNote = async (
    enrollmentId: string,
    studentName: string,
    overallAvg: number | null,
  ) => {
    const termId = selectedTermIds[0] ?? workspace?.activeTerm?.id ?? "";
    if (!termId) {
      setError("Select an academic term first before writing a student note.");
      return;
    }
    setNoteTarget({ enrollmentId, studentName, termId, overallAvg });
    setNoteBody("");
    setLoadingNote(true);
    try {
      const res = await apiFetch<{
        comments: Array<{ commentType: string; body: string }>;
      }>(
        `/api/v1/reports/comments?academicTermId=${encodeURIComponent(termId)}&studentEnrollmentId=${encodeURIComponent(enrollmentId)}`,
      );
      const existing = res.comments.find((c) => c.commentType === "CLASS_TEACHER");
      setNoteBody(existing?.body ?? "");
    } catch {
      // ignore initial load error, allow entering fresh note
    } finally {
      setLoadingNote(false);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTarget || !noteBody.trim()) return;
    setSavingNote(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/reports/comments", {
        method: "PUT",
        body: JSON.stringify({
          studentEnrollmentId: noteTarget.enrollmentId,
          academicTermId: noteTarget.termId,
          commentType: "CLASS_TEACHER",
          body: noteBody.trim(),
        }),
      });
      setNotice(`Saved Class Teacher note for ${noteTarget.studentName}.`);
      setNoteTarget(null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save teacher note");
    } finally {
      setSavingNote(false);
    }
  };

  const loadData = useCallback(async (sessionOverride?: string) => {
    const sid = sessionOverride !== undefined ? sessionOverride : selectedSessionRef.current;
    const ws = await apiFetch<TeacherWorkspaceDto>(
      buildTeacherWorkspaceApiPath(sid || undefined),
    );
    setWorkspace(ws);
    const resolvedSid = ws.activeSession?.id ?? "";
    selectedSessionRef.current = resolvedSid;
    setSelectedSessionId(resolvedSid);
    const terms = ws.activeSession?.terms ?? [];
    setSelectedTermIds((prev) => {
      if (sessionOverride === undefined && prev.length > 0 && prev.every((id) => terms.some((t) => t.id === id))) {
        return prev;
      }
      if (ws.activeTerm?.id) return [ws.activeTerm.id];
      return terms[0]?.id ? [terms[0].id] : [];
    });
  }, []);

  const handleSessionChange = async (nextSessionId: string) => {
    selectedSessionRef.current = nextSessionId;
    setSelectedSessionId(nextSessionId);
    setSearch("");
    setLoading(true);
    try {
      await loadData(nextSessionId);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load session reports");
    } finally {
      setLoading(false);
    }
  };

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
          await loadData(urlSessionId || undefined);
        } catch (err) {
          if (active) {
            setError(err instanceof ApiClientError ? err.message : "Failed to load class reports");
          }
        } finally {
          if (active) setLoading(false);
        }
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, loadData, setError]);

  const isHistoricalSession = Boolean(workspace?.isHistoricalSession);

  const activeAssignment = workspace?.profile.classTeacherAssignments[0] ?? null;
  const sessionTerms = useMemo(() => workspace?.activeSession?.terms ?? [], [workspace]);

  const toggleTerm = (termId: string) => {
    setSelectedTermIds((prev) =>
      prev.includes(termId) ? prev.filter((id) => id !== termId) : [...prev, termId],
    );
  };

  const classStudents = useMemo(() => {
    if (!workspace || !activeAssignment) return [];
    const q = search.trim().toLowerCase();
    return workspace.scopedStudents.filter(
      (st) =>
        st.schoolClassId === activeAssignment.schoolClass.id &&
        (!q ||
          st.fullName.toLowerCase().includes(q) ||
          st.admissionNumber.toLowerCase().includes(q)),
    );
  }, [workspace, activeAssignment, search]);

  const studentReportRows = useMemo(() => {
    const selectedSet = new Set(selectedTermIds);
    const base = classStudents.map((st) => {
      const publishedRows = st.authorizedResults.filter(
        (r) =>
          r.sheetStatus === "PUBLISHED" &&
          r.percentage !== null &&
          Boolean(r.academicTermId) &&
          selectedSet.has(r.academicTermId!),
      );
      const distinctSubjects = new Map<string, number[]>();
      for (const r of publishedRows) {
        const list = distinctSubjects.get(r.subjectCode) ?? [];
        list.push(r.percentage ?? 0);
        distinctSubjects.set(r.subjectCode, list);
      }
      const subjectAverages = [...distinctSubjects.values()].map(
        (arr) => arr.reduce((s, p) => s + p, 0) / arr.length,
      );
      const overallAvg =
        subjectAverages.length > 0
          ? subjectAverages.reduce((s, a) => s + a, 0) / subjectAverages.length
          : null;

      return {
        student: st,
        subjectCount: distinctSubjects.size,
        overallAvg,
      };
    });
    const positionMap = computeCompetitionPositions(
      base
        .filter((x) => x.overallAvg !== null)
        .map((x) => ({ key: x.student.studentId, score: x.overallAvg! })),
    );
    return base.map((item) => ({
      ...item,
      positionLabel: positionMap.get(item.student.studentId)?.ordinal ?? "—",
    }));
  }, [classStudents, selectedTermIds]);

  const pagination = usePagination(studentReportRows, 10);

  const handleReleasePartial = async () => {
    if (!activeAssignment) return;
    setReleasing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ publishedCount: number }>(
        `/api/v1/teachers/my-classes/${activeAssignment.schoolClass.id}/release-partial`,
        { method: "POST" },
      );
      setNotice(
        `Released ${res.publishedCount} report card PDF(s) to student portals for ${activeAssignment.schoolClass.name}.`,
      );
      await loadData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to release partial class reports",
      );
    } finally {
      setReleasing(false);
    }
  };

  const handleDownloadCustomPdf = async (
    studentEnrollmentId: string,
    studentId: string,
    studentName: string,
  ) => {
    if (selectedTermIds.length === 0) return;
    setDownloadingStudentId(studentId);
    setError(null);
    try {
      const csrf = getCsrfTokenFromDocument();
      const response = await fetch("/api/v1/reports/custom-pdf", {
        method: "POST",
        credentials: "include",
        headers: {
          "content-type": "application/json",
          ...(csrf ? { "x-csrf-token": csrf } : {}),
        },
        body: JSON.stringify({
          studentEnrollmentId,
          academicTermIds: selectedTermIds,
        }),
      });
      if (!response.ok) {
        const errPayload = await response.json().catch(() => null);
        throw new Error(errPayload?.error?.message ?? "Failed to generate report card PDF");
      }
      const termPart = selectedTermNames.join("_").replace(/[^a-zA-Z0-9]+/g, "_");
      const classPart = (activeAssignment?.schoolClass.name ?? "").replace(/[^a-zA-Z0-9]+/g, "_");
      const studentPart = studentName.replace(/[^a-zA-Z0-9]+/g, "_");
      const fallbackName = [studentPart, classPart, termPart].filter(Boolean).join("-") + ".pdf";
      const fileName = resolveFilenameFromContentDisposition(
        response.headers.get("content-disposition"),
        fallbackName,
      );
      const blob = await response.blob();
      triggerBlobDownload(blob, fileName);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to download report card PDF");
    } finally {
      setDownloadingStudentId(null);
    }
  };

  const studentsWithPublishedCount = studentReportRows.filter((r) => r.subjectCount > 0).length;
  const selectedTermNames = sessionTerms
    .filter((t) => selectedTermIds.includes(t.id))
    .map((t) => t.name);
  const reportPeriodSummary =
    selectedTermNames.length === 0
      ? "None selected"
      : selectedTermNames.length === 1
        ? selectedTermNames[0]
        : `${selectedTermNames.length} Terms Combined`;

  return (
    <AppShell activeNav="reports" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Teacher Workspace", "Reports"]}
        title="Class Report Cards"
        subtitle={
          activeAssignment
            ? `${activeAssignment.schoolClass.name} · ${activeAssignment.academicSession.name} — pick 1 term or combine 2–3 terms and download any student's report card.`
            : "Download single-term or multi-term combined report cards for your class."
        }
        meta={
          isHistoricalSession ? (
            <StatusBadge tone="warning" dot>
              Previous Session · Archive
            </StatusBadge>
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
              {activeAssignment && workspace.activeTerm && !isHistoricalSession && (
                <PrimaryButton
                  type="button"
                  disabled={releasing}
                  onClick={() => void handleReleasePartial()}
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{releasing ? "Releasing..." : "Release Partial Results"}</span>
                </PrimaryButton>
              )}
            </div>
          ) : undefined
        }
      />

      {loading ? (
        <InlineLoadingState label="Loading class students and term records..." />
      ) : !activeAssignment ? (
        (() => {
          const pastClassSessions =
            workspace?.availableSessions?.filter(
              (s) => s.id !== workspace.activeSession?.id && s.classTeacherClasses.length > 0,
            ) ?? [];
          return (
            <EmptyState
              icon={<Layers className="w-5 h-5" />}
              title={`No Class Teacher assignment in ${workspace?.activeSession?.name ?? "this session"}`}
              description={
                pastClassSessions.length > 0
                  ? `You did not manage a class in ${workspace?.activeSession?.name ?? "this session"}, but you can switch to ${pastClassSessions[0].name} to download ${pastClassSessions[0].classTeacherClasses.join(", ")} report cards.`
                  : "Class report cards are available when you are assigned as Class Teacher for a class."
              }
              action={
                pastClassSessions.length > 0 ? (
                  <PrimaryButton
                    type="button"
                    onClick={() => void handleSessionChange(pastClassSessions[0].id)}
                  >
                    View {pastClassSessions[0].name} Reports
                  </PrimaryButton>
                ) : undefined
              }
            />
          );
        })()
      ) : (
        <div className="space-y-4 sm:space-y-6">
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <KpiCard
              label="Assigned Class"
              value={activeAssignment.schoolClass.name}
              subtext={activeAssignment.academicSession.name}
              icon={<Layers className="w-4 h-4" />}
              tone="info"
            />
            <KpiCard
              label="Class Students"
              value={classStudents.length}
              subtext="Active class roster"
              icon={<FileText className="w-4 h-4" />}
            />
            <KpiCard
              label="Report Period"
              value={reportPeriodSummary}
              subtext={
                selectedTermNames.length > 1
                  ? selectedTermNames.join(" + ")
                  : "Select 1, 2, or 3 terms below"
              }
              icon={<CheckCircle2 className="w-4 h-4" />}
              tone={selectedTermIds.length > 0 ? "success" : "warning"}
            />
            <KpiCard
              label="With Published Results"
              value={`${studentsWithPublishedCount} / ${classStudents.length}`}
              subtext="For selected term(s)"
              icon={<CheckCircle2 className="w-4 h-4" />}
              tone={studentsWithPublishedCount > 0 ? "success" : "default"}
            />
          </section>

          <SectionCard
            title="Select Term(s) for Report Card"
            description="Choose a single term or combine 2 or 3 terms together before downloading a student's PDF."
          >
            {sessionTerms.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No terms configured in this academic session yet.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  {sessionTerms.map((t) => {
                    const checked = selectedTermIds.includes(t.id);
                    return (
                      <label
                        key={t.id}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-[var(--radius-md)] border text-xs font-semibold cursor-pointer transition-colors ${
                          checked
                            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/12 text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTerm(t.id)}
                        />
                        <span>{t.name}</span>
                      </label>
                    );
                  })}
                  {sessionTerms.length > 1 && (
                    <SecondaryButton
                      type="button"
                      onClick={() => setSelectedTermIds(sessionTerms.map((t) => t.id))}
                      className="py-1.5 px-3 text-xs"
                    >
                      Select All ({sessionTerms.length})
                    </SecondaryButton>
                  )}
                </div>
              </div>
            )}
          </SectionCard>

          <SectionCard
            title={`${activeAssignment.schoolClass.name} Report Cards (${studentReportRows.length})`}
            description={`Showing one row per student for ${reportPeriodSummary}.`}
            noPadding
            actions={
              <div className="relative w-56">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search student or adm #..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                />
              </div>
            }
          >
            {studentReportRows.length === 0 ? (
              <div className="p-6 text-xs text-[var(--text-muted)]">
                No active students found in {activeAssignment.schoolClass.name}.
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Student</th>
                        <th className="px-5 py-3">Published Subjects</th>
                        <th className="px-5 py-3 text-right">Average</th>
                        <th className="px-5 py-3">Class Position</th>
                        <th className="px-5 py-3 text-right">Report Card</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {pagination.paginatedItems.map(({ student: st, subjectCount, overallAvg, positionLabel }) => (
                        <tr key={st.studentId} className="hover:bg-[var(--bg-surface-container)]/40">
                          <td className="px-5 py-3.5">
                            <p className="font-semibold">{st.fullName}</p>
                            <p className="font-mono-tabular text-xs text-[var(--text-muted)]">
                              {st.admissionNumber}
                            </p>
                          </td>
                          <td className="px-5 py-3.5">
                            {subjectCount > 0 ? (
                              <StatusBadge tone="success" dot>
                                {subjectCount} published
                              </StatusBadge>
                            ) : (
                              <StatusBadge tone="neutral">No published results</StatusBadge>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular font-semibold">
                            {overallAvg !== null ? `${overallAvg.toFixed(2)}%` : "—"}
                          </td>
                          <td className="px-5 py-3.5 font-mono-tabular text-xs font-semibold">
                            {positionLabel}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {!isHistoricalSession && (
                                <SecondaryButton
                                  type="button"
                                  disabled={selectedTermIds.length === 0 && !workspace?.activeTerm?.id}
                                  disabledReason="Create and activate an academic session and term first."
                                  onClick={() =>
                                    void handleOpenNote(st.enrollmentId, st.fullName, overallAvg)
                                  }
                                  className="py-1 px-2.5 text-xs"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  <span>Note</span>
                                </SecondaryButton>
                              )}
                              <SecondaryButton
                                type="button"
                                disabled={
                                  selectedTermIds.length === 0 ||
                                  downloadingStudentId === st.studentId
                                }
                                onClick={() =>
                                  void handleDownloadCustomPdf(
                                    st.enrollmentId,
                                    st.studentId,
                                    st.fullName,
                                  )
                                }
                                className="py-1 px-2.5 text-xs"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>
                                  {downloadingStudentId === st.studentId
                                    ? "Generating..."
                                    : "Download PDF"}
                                </span>
                              </SecondaryButton>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  page={pagination.page}
                  pageSize={pagination.pageSize}
                  totalItems={pagination.totalItems}
                  totalPages={pagination.totalPages}
                  startItem={pagination.startItem}
                  endItem={pagination.endItem}
                  onPageChange={pagination.setPage}
                  onPageSizeChange={pagination.setPageSize}
                />
              </>
            )}
          </SectionCard>
        </div>
      )}

      <ModalDialog
        open={Boolean(noteTarget)}
        onClose={() => setNoteTarget(null)}
        title="Class Teacher Report Note"
        subtitle={noteTarget?.studentName}
      >
        <form onSubmit={handleSaveNote} className="space-y-4 text-xs">
          {loadingNote ? (
            <InlineLoadingState label="Loading existing note..." />
          ) : (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="font-semibold block">
                  Observation / Comment (Shown on Official PDF Report Card)
                </label>
                <textarea
                  required
                  rows={4}
                  maxLength={1000}
                  value={noteBody}
                  onChange={(e) => setNoteBody(e.target.value)}
                  placeholder="e.g. Shows strong analytical curiosity in mathematics and works well with peers."
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              {(() => {
                const avg = noteTarget?.overallAvg ?? null;
                const presets =
                  avg === null
                    ? [
                        "Polite, cooperative, and attentive in class activities.",
                        "Encouraged to keep up steady daily study habits.",
                        "Participates constructively with classmates and teachers.",
                      ]
                    : avg >= 75
                      ? [
                          "An outstanding and consistent performance this term. Keep up the dedication!",
                          "Shows strong analytical curiosity and works very well with peers.",
                          "Excellent discipline, neatness, and active participation across subjects.",
                        ]
                      : avg >= 60
                        ? [
                            "A commendable performance. A little more consistency will put you at the very top.",
                            "Active in class discussions and completes assignments diligently.",
                            "Steady progress shown this term; keep aiming higher.",
                          ]
                        : avg >= 45
                          ? [
                              "Fair effort this term. Extra revision in challenging subjects will lift your grades.",
                              "Capable of much stronger results with regular practice and focus.",
                              "Attentive in class, though more homework consistency is encouraged.",
                            ]
                          : [
                              "Needs closer guidance, consistent revision, and regular study habits next term.",
                              "Encouraged to ask questions early in class and practice daily.",
                              "Polite in conduct; focus on strengthening core subject foundations.",
                            ];
                return (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-[var(--text-muted)]">
                      Quick Suggestions
                      {avg !== null ? ` (Matched to ${avg.toFixed(1)}% average)` : ""} — click to
                      fill &amp; personalize:
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {presets.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setNoteBody(preset)}
                          className="text-left px-2.5 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:border-[var(--brand-primary)] transition-colors"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setNoteTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={savingNote || loadingNote || !noteBody.trim()}>
              {savingNote ? "Saving..." : "Save Teacher Note"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
