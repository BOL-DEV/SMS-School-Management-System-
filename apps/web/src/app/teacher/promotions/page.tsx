"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  GraduationCap,
  Layers,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import {
  evaluateGradingScale,
  resolveNextClassId,
  sortClassesByHierarchy,
} from "@bolxolve/utils";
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
import { type TeacherWorkspaceDto } from "@/components/teacher/teacher-types";
import { buildTeacherWorkspaceApiPath } from "@/components/teacher/session-switcher";

interface SessionItem {
  id: string;
  name: string;
  status: string;
  startDate?: string;
}

interface ClassItem {
  id: string;
  name: string;
  displayOrder?: number | null;
  isGraduatingClass?: boolean;
  allowNextClassPromotion?: boolean;
  defaultNextClassId?: string | null;
}

type ActionMode = "PROMOTE" | "REPEAT" | "GRADUATE";

function computeStudentCumulativeAvg(
  results: TeacherWorkspaceDto["scopedStudents"][number]["authorizedResults"],
): number | null {
  const scored = results.filter((r) => r.percentage !== null);
  if (scored.length === 0) return null;
  return scored.reduce((sum, r) => sum + (r.percentage ?? 0), 0) / scored.length;
}

export default function TeacherPromotionsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [workspace, setWorkspace] = useState<TeacherWorkspaceDto | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const selectedSessionRef = useRef("");
  selectedSessionRef.current = selectedSessionId;

  const [defaultDestinationClassId, setDefaultDestinationClassId] = useState("");
  const [customClassIds, setCustomClassIds] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  const loadData = useCallback(async (sessionOverride?: string) => {
    const sid = sessionOverride !== undefined ? sessionOverride : selectedSessionRef.current;
    const [ws, sRes, cRes] = await Promise.all([
      apiFetch<TeacherWorkspaceDto>(buildTeacherWorkspaceApiPath(sid || undefined)),
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
    ]);
    setWorkspace(ws);
    const resolvedSid = ws.activeSession?.id ?? "";
    selectedSessionRef.current = resolvedSid;
    setSelectedSessionId(resolvedSid);
    setSessions(sRes.sessions);
    const sortedClasses = sortClassesByHierarchy(cRes.classes);
    setClasses(sortedClasses);

    const activeAssign = ws.profile.classTeacherAssignments[0] ?? null;
    if (activeAssign) {
      const fullSourceClass =
        sortedClasses.find((c) => c.id === activeAssign.schoolClass.id) ??
        activeAssign.schoolClass;
      const suggestedId = resolveNextClassId(fullSourceClass, sortedClasses);
      setDefaultDestinationClassId(suggestedId);
    } else {
      setDefaultDestinationClassId("");
    }
  }, []);

  const handleSwitchSession = async (nextSessionId: string) => {
    selectedSessionRef.current = nextSessionId;
    setSelectedSessionId(nextSessionId);
    setCustomClassIds({});
    setLoading(true);
    try {
      await loadData(nextSessionId);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to switch session");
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
        await loadData(urlSessionId || undefined);
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, loadData]);

  const activeAssignment = workspace?.profile.classTeacherAssignments[0] ?? null;
  const activeTerm = workspace?.activeTerm ?? null;
  const isPromotionTermActive = Boolean(activeTerm?.isPromotionTerm);
  const isHistoricalSession = Boolean(workspace?.isHistoricalSession);
  const carryOverSessions = workspace?.pendingCarryOverSessions ?? [];

  const isGraduatingClass = Boolean(activeAssignment?.schoolClass.isGraduatingClass);
  const allowNextClassPromotion = Boolean(activeAssignment?.schoolClass.allowNextClassPromotion);
  const canPromoteToNext = !isGraduatingClass || allowNextClassPromotion;
  const canGraduate = isGraduatingClass;

  const destinationClasses = useMemo(() => {
    if (!activeAssignment) return classes;
    return classes.filter((c) => c.id !== activeAssignment.schoolClass.id);
  }, [classes, activeAssignment]);

  const classStudents = useMemo(() => {
    if (!workspace || !activeAssignment) return [];
    return workspace.scopedStudents.filter(
      (st) =>
        st.schoolClassId === activeAssignment.schoolClass.id &&
        st.enrollmentStatus !== "COMPLETED" &&
        st.status === "ACTIVE",
    );
  }, [workspace, activeAssignment]);

  const processedStudents = useMemo(() => {
    if (!workspace || !activeAssignment) return [];
    return workspace.scopedStudents.filter(
      (st) =>
        st.schoolClassId === activeAssignment.schoolClass.id &&
        st.enrollmentStatus === "COMPLETED",
    );
  }, [workspace, activeAssignment]);

  const nextSession = useMemo(() => {
    if (!activeAssignment) return null;
    if (isHistoricalSession && workspace?.branchActiveSessionId) {
      return sessions.find((s) => s.id === workspace.branchActiveSessionId) ?? null;
    }
    return (
      sessions.find(
        (s) => s.id !== activeAssignment.academicSession.id && s.status !== "COMPLETED",
      ) ?? null
    );
  }, [sessions, activeAssignment, isHistoricalSession, workspace?.branchActiveSessionId]);

  const executePromotions = async (
    key: string,
    items: Array<
      | { studentId: string; sourceEnrollmentId: string; action: "GRADUATE"; note: string }
      | {
          studentId: string;
          sourceEnrollmentId: string;
          action: "PROMOTE";
          targetClassId: string;
          note: string;
        }
    >,
    needsNextSession: boolean,
    successMessage: (targetSessionName?: string | null) => string,
  ) => {
    if (!activeTerm || !isPromotionTermActive || items.length === 0) return;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        promotions: unknown[];
        graduated: unknown[];
        targetAcademicSession?: { id: string; name: string } | null;
      }>("/api/v1/students/promotions", {
        method: "POST",
        body: JSON.stringify({
          promotionTermId: activeTerm.id,
          ...(needsNextSession
            ? nextSession
              ? { targetAcademicSessionId: nextSession.id }
              : { autoCreateNextSession: true }
            : {}),
          items,
        }),
      });
      setNotice(successMessage(res.targetAcademicSession?.name ?? null));
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to process promotion");
    } finally {
      setBusyKey(null);
    }
  };

  const handleSingleStudent = async (
    st: TeacherWorkspaceDto["scopedStudents"][number],
    mode: ActionMode,
  ) => {
    if (!activeAssignment) return;
    if (mode === "GRADUATE") {
      await executePromotions(
        `${st.studentId}:GRADUATE`,
        [
          {
            studentId: st.studentId,
            sourceEnrollmentId: st.enrollmentId,
            action: "GRADUATE",
            note: "Class Teacher graduation clearance",
          },
        ],
        false,
        () => `Graduated ${st.fullName}.`,
      );
      return;
    }

    if (mode === "REPEAT") {
      await executePromotions(
        `${st.studentId}:REPEAT`,
        [
          {
            studentId: st.studentId,
            sourceEnrollmentId: st.enrollmentId,
            action: "PROMOTE",
            targetClassId: activeAssignment.schoolClass.id,
            note: "Repeating current class in next session",
          },
        ],
        true,
        (sessionName) =>
          `${st.fullName} set to repeat ${activeAssignment.schoolClass.name}${
            sessionName ? ` in ${sessionName}` : ""
          }.`,
      );
      return;
    }

    const targetClassId = customClassIds[st.studentId] || defaultDestinationClassId;
    if (!targetClassId) {
      setError(`Select a next class for ${st.fullName} before promoting.`);
      return;
    }
    const targetClassName =
      destinationClasses.find((c) => c.id === targetClassId)?.name ?? "next class";
    await executePromotions(
      `${st.studentId}:PROMOTE`,
      [
        {
          studentId: st.studentId,
          sourceEnrollmentId: st.enrollmentId,
          action: "PROMOTE",
          targetClassId,
          note: "Class Teacher promotion",
        },
      ],
      true,
      (sessionName) =>
        `Promoted ${st.fullName} to ${targetClassName}${sessionName ? ` (${sessionName})` : ""}.`,
    );
  };

  const handlePromoteAll = async () => {
    if (!activeAssignment || classStudents.length === 0) return;
    const missing = classStudents.find(
      (st) => !(customClassIds[st.studentId] || defaultDestinationClassId),
    );
    if (missing) {
      setError("Select a destination class under 'Promote all to' before promoting all.");
      return;
    }
    const items = classStudents.map((st) => ({
      studentId: st.studentId,
      sourceEnrollmentId: st.enrollmentId,
      action: "PROMOTE" as const,
      targetClassId: customClassIds[st.studentId] || defaultDestinationClassId,
      note: "Class Teacher batch promotion",
    }));
    await executePromotions(
      "ALL:PROMOTE",
      items,
      true,
      (sessionName) =>
        `Promoted all ${items.length} student(s) from ${activeAssignment.schoolClass.name}${
          sessionName ? ` into ${sessionName}` : ""
        }.`,
    );
  };

  const handleGraduateAll = async () => {
    if (!activeAssignment || classStudents.length === 0) return;
    const items = classStudents.map((st) => ({
      studentId: st.studentId,
      sourceEnrollmentId: st.enrollmentId,
      action: "GRADUATE" as const,
      note: "Class Teacher batch graduation clearance",
    }));
    await executePromotions(
      "ALL:GRADUATE",
      items,
      false,
      () => `Graduated all ${items.length} student(s) from ${activeAssignment.schoolClass.name}.`,
    );
  };

  const allReadyForPromoteAll =
    classStudents.length > 0 &&
    classStudents.every((st) => Boolean(customClassIds[st.studentId] || defaultDestinationClassId));

  return (
    <AppShell activeNav="promotions" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Teacher Workspace", "Promotions"]}
        title="Class Promotions & Graduation"
        subtitle={
          activeAssignment
            ? `${activeAssignment.schoolClass.name} · ${activeAssignment.academicSession.name}`
            : "End-of-session student promotions and graduations."
        }
        meta={
          isPromotionTermActive && activeTerm ? (
            <StatusBadge tone="lime" dot>
              {activeTerm.name} (Promotion Term)
            </StatusBadge>
          ) : (
            <StatusBadge tone="neutral">Standard Term</StatusBadge>
          )
        }
      />

      {loading ? (
        <InlineLoadingState label="Loading class roster and cumulative averages..." />
      ) : (
        <div className="space-y-6">
          {carryOverSessions.length > 0 && !isHistoricalSession && (
            <div className="rounded-[var(--radius-md)] border border-amber-500/35 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div className="text-xs space-y-0.5">
                  <p className="font-semibold text-sm text-[var(--text-primary)]">
                    Pending Carry-Over Promotions from Completed Session
                  </p>
                  <p className="text-[var(--text-muted)]">
                    {carryOverSessions
                      .map(
                        (s) =>
                          `${s.sessionName} (${s.classNames.join(", ")} · ${s.pendingCount} student${
                            s.pendingCount === 1 ? "" : "s"
                          })`,
                      )
                      .join(" · ")}
                  </p>
                </div>
              </div>
              <PrimaryButton
                type="button"
                onClick={() => void handleSwitchSession(carryOverSessions[0].sessionId)}
                className="py-1.5 px-3 text-xs"
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>Resolve Carry-Over ({carryOverSessions[0].sessionName})</span>
              </PrimaryButton>
            </div>
          )}

          {isHistoricalSession && workspace?.branchActiveSessionId && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/70 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs space-y-0.5">
                <p className="font-semibold text-sm">
                  Carry-Over Mode: {activeAssignment?.academicSession.name ?? "Completed Session"} →{" "}
                  {nextSession?.name ?? "Active Session"}
                </p>
                <p className="text-[var(--text-muted)]">
                  Promoting or repeating students here places them directly into the current active
                  session.
                </p>
              </div>
              <SecondaryButton
                type="button"
                onClick={() => void handleSwitchSession(workspace.branchActiveSessionId!)}
                className="py-1.5 px-3 text-xs"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Active Session</span>
              </SecondaryButton>
            </div>
          )}

          {!activeAssignment ? (
            <EmptyState
              icon={<Layers className="w-5 h-5" />}
              title="No Class Teacher assignment"
              description="Only an active Class Teacher can promote or graduate students in their assigned class."
            />
          ) : !isPromotionTermActive ? (
            <EmptyState
              icon={<Calendar className="w-5 h-5" />}
              title="Promotions open only during a Promotion Term"
              description={
                activeTerm
                  ? `Current active term is ${activeTerm.name}. Promotions unlock automatically once Branch Administration activates the Promotion Term.`
                  : "No active academic term is currently running."
              }
            />
          ) : (
            <div className="space-y-6">
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="Assigned Class"
              value={activeAssignment.schoolClass.name}
              subtext={
                isGraduatingClass
                  ? allowNextClassPromotion
                    ? "Graduating + Can Promote"
                    : "Graduating Class"
                  : "Standard Class"
              }
              icon={<Layers className="w-4 h-4" />}
              tone="info"
            />
            <KpiCard
              label="Students"
              value={classStudents.length}
              subtext="Pending decision in class"
              icon={<GraduationCap className="w-4 h-4" />}
            />
            <KpiCard
              label="Promotion Term"
              value={activeTerm?.name ?? "Active"}
              subtext={activeAssignment.academicSession.name}
              icon={<ShieldAlert className="w-4 h-4" />}
              tone="success"
            />
            <KpiCard
              label="Next Session"
              value={nextSession ? nextSession.name : "Auto-Draft"}
              subtext={
                nextSession
                  ? `${nextSession.status} session ready`
                  : "Created automatically on promote"
              }
              icon={<TrendingUp className="w-4 h-4" />}
            />
          </section>

          <SectionCard
            title={`${activeAssignment.schoolClass.name} Students (${classStudents.length})`}
            description="Click Promote, Repeat, or Graduate on any student directly, or use the batch action to move the entire class."
            noPadding
            actions={
              classStudents.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  {canPromoteToNext && (
                    <>
                      <span className="text-xs text-[var(--text-muted)] font-medium">
                        Promote all to:
                      </span>
                      <select
                        aria-label="Promote all to"
                        value={defaultDestinationClassId}
                        onChange={(e) => setDefaultDestinationClassId(e.target.value)}
                        className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium min-w-[150px]"
                      >
                        <option value="">Select next class...</option>
                        {destinationClasses.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                      <PrimaryButton
                        type="button"
                        disabled={!allReadyForPromoteAll || Boolean(busyKey)}
                        onClick={() => void handlePromoteAll()}
                        className="py-1.5 px-3 text-xs"
                      >
                        <TrendingUp className="w-3.5 h-3.5" />
                        <span>
                          {busyKey === "ALL:PROMOTE"
                            ? "Promoting All..."
                            : `Promote All (${classStudents.length})`}
                        </span>
                      </PrimaryButton>
                    </>
                  )}
                  {canGraduate &&
                    (!canPromoteToNext ? (
                      <PrimaryButton
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => void handleGraduateAll()}
                        className="py-1.5 px-3 text-xs"
                      >
                        <GraduationCap className="w-3.5 h-3.5" />
                        <span>
                          {busyKey === "ALL:GRADUATE"
                            ? "Graduating All..."
                            : `Graduate All (${classStudents.length})`}
                        </span>
                      </PrimaryButton>
                    ) : (
                      <SecondaryButton
                        type="button"
                        disabled={Boolean(busyKey)}
                        onClick={() => void handleGraduateAll()}
                        className="py-1.5 px-3 text-xs"
                      >
                        <GraduationCap className="w-3.5 h-3.5" />
                        <span>
                          {busyKey === "ALL:GRADUATE"
                            ? "Graduating All..."
                            : `Graduate All (${classStudents.length})`}
                        </span>
                      </SecondaryButton>
                    ))}
                </div>
              ) : undefined
            }
          >
            {classStudents.length === 0 ? (
              <div className="p-6 text-xs text-[var(--text-muted)] space-y-1.5">
                <p>
                  All students in {activeAssignment.schoolClass.name} have been processed for{" "}
                  {activeAssignment.academicSession.name}.
                </p>
                {processedStudents.length > 0 && (
                  <p>
                    {processedStudents.filter((s) => s.promotionSummary?.action === "PROMOTED").length}{" "}
                    promoted,{" "}
                    {processedStudents.filter((s) => s.promotionSummary?.action === "REPEATED").length}{" "}
                    repeating, and{" "}
                    {processedStudents.filter((s) => s.promotionSummary?.action === "GRADUATED").length}{" "}
                    graduated. Next-session placements take effect when Branch Administration activates{" "}
                    <strong className="text-[var(--text-primary)]">
                      {nextSession?.name ?? "the next session"}
                    </strong>
                    , while {activeAssignment.academicSession.name} records remain viewable under My
                    Class and Reports.
                  </p>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="px-5 py-3">Student</th>
                      <th className="px-5 py-3 text-right">Cumulative Avg</th>
                      {canPromoteToNext && <th className="px-5 py-3">Next Class</th>}
                      <th className="px-5 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {classStudents.map((st) => {
                      const avg = computeStudentCumulativeAvg(st.authorizedResults);
                      const avgGrade =
                        avg !== null && (workspace?.gradingBands?.length ?? 0) > 0
                          ? (evaluateGradingScale(avg, workspace!.gradingBands!)?.gradeLabel ?? null)
                          : null;
                      const effectiveClassId =
                        customClassIds[st.studentId] || defaultDestinationClassId;
                      return (
                        <tr key={st.studentId} className="hover:bg-[var(--bg-surface-container)]/35">
                          <td className="px-5 py-3.5">
                            <p className="font-semibold">{st.fullName}</p>
                            <p className="font-mono-tabular text-xs text-[var(--text-muted)]">
                              {st.admissionNumber}
                            </p>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular font-semibold whitespace-nowrap">
                            {avg !== null ? (
                              <span className="inline-flex items-center justify-end gap-1.5">
                                <span>{avg.toFixed(1)}</span>
                                {avgGrade && (
                                  <span className="text-[10px] font-bold text-[var(--text-muted)]">
                                    {avgGrade}
                                  </span>
                                )}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                          {canPromoteToNext && (
                            <td className="px-5 py-3.5">
                              <select
                                aria-label={`Next Class for ${st.fullName}`}
                                value={effectiveClassId}
                                onChange={(e) =>
                                  setCustomClassIds((prev) => ({
                                    ...prev,
                                    [st.studentId]: e.target.value,
                                  }))
                                }
                                className="px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium min-w-[150px]"
                              >
                                <option value="">Select next class...</option>
                                {destinationClasses.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            </td>
                          )}
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex flex-wrap items-center justify-end gap-2">
                              {canPromoteToNext && (
                                <PrimaryButton
                                  type="button"
                                  disabled={!effectiveClassId || Boolean(busyKey)}
                                  onClick={() => void handleSingleStudent(st, "PROMOTE")}
                                  className="py-1 px-2.5 text-xs"
                                >
                                  <TrendingUp className="w-3 h-3" />
                                  <span>
                                    {busyKey === `${st.studentId}:PROMOTE`
                                      ? "Promoting..."
                                      : "Promote"}
                                  </span>
                                </PrimaryButton>
                              )}
                              {canGraduate &&
                                (!canPromoteToNext ? (
                                  <PrimaryButton
                                    type="button"
                                    disabled={Boolean(busyKey)}
                                    onClick={() => void handleSingleStudent(st, "GRADUATE")}
                                    className="py-1 px-2.5 text-xs"
                                  >
                                    <GraduationCap className="w-3 h-3" />
                                    <span>
                                      {busyKey === `${st.studentId}:GRADUATE`
                                        ? "Graduating..."
                                        : "Graduate"}
                                    </span>
                                  </PrimaryButton>
                                ) : (
                                  <SecondaryButton
                                    type="button"
                                    disabled={Boolean(busyKey)}
                                    onClick={() => void handleSingleStudent(st, "GRADUATE")}
                                    className="py-1 px-2.5 text-xs"
                                  >
                                    <GraduationCap className="w-3 h-3" />
                                    <span>
                                      {busyKey === `${st.studentId}:GRADUATE`
                                        ? "Graduating..."
                                        : "Graduate"}
                                    </span>
                                  </SecondaryButton>
                                ))}
                              <SecondaryButton
                                type="button"
                                disabled={Boolean(busyKey)}
                                onClick={() => void handleSingleStudent(st, "REPEAT")}
                                className="py-1 px-2.5 text-xs"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>
                                  {busyKey === `${st.studentId}:REPEAT`
                                    ? "Saving..."
                                    : "Repeat"}
                                </span>
                              </SecondaryButton>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}
