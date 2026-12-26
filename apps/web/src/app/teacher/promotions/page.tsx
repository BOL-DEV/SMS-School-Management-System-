"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { Calendar, Check, GraduationCap, Layers, ShieldAlert, TrendingUp } from "lucide-react";
import { evaluateGradingScale } from "@bolxolve/utils";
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

interface SessionItem {
  id: string;
  name: string;
  status: string;
}

interface ClassItem {
  id: string;
  name: string;
}

type RowMode = "PROMOTE" | "REPEAT" | "GRADUATE";

type StudentDecision = {
  mode: RowMode;
  customClassId?: string;
};

function computeStudentCumulativeAvg(
  results: TeacherWorkspaceDto["scopedStudents"][number]["authorizedResults"],
): number | null {
  const scored = results.filter((r) => r.percentage !== null);
  if (scored.length === 0) return null;
  return scored.reduce((sum, r) => sum + (r.percentage ?? 0), 0) / scored.length;
}

function suggestNextClassId(currentClassName: string, classes: ClassItem[]): string {
  const normalized = currentClassName.trim().toUpperCase();
  const transitions: Array<[RegExp, RegExp]> = [
    [/^PR(?:I)?MARY\s*1\b/, /^PR(?:I)?MARY\s*2\b/],
    [/^PR(?:I)?MARY\s*2\b/, /^PR(?:I)?MARY\s*3\b/],
    [/^PR(?:I)?MARY\s*3\b/, /^PR(?:I)?MARY\s*4\b/],
    [/^PR(?:I)?MARY\s*4\b/, /^PR(?:I)?MARY\s*5\b/],
    [/^PR(?:I)?MARY\s*5\b/, /^PR(?:I)?MARY\s*6\b/],
    [/^JSS\s*1\b/, /^JSS\s*2\b/],
    [/^JSS\s*2\b/, /^JSS\s*3\b/],
    [/^SS\s*1\b/, /^SS\s*2\b/],
    [/^SS\s*2\b/, /^SS\s*3\b/],
  ];
  for (const [currentPattern, nextPattern] of transitions) {
    if (currentPattern.test(normalized)) {
      const exact = classes.find((c) => nextPattern.test(c.name.trim().toUpperCase()));
      if (exact) return exact.id;
    }
  }
  return "";
}

export default function TeacherPromotionsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [workspace, setWorkspace] = useState<TeacherWorkspaceDto | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);

  const [defaultDestinationClassId, setDefaultDestinationClassId] = useState("");
  const [rowDecisions, setRowDecisions] = useState<Record<string, StudentDecision>>({});

  const [submitting, setSubmitting] = useState(false);
  const [applyingStudentId, setApplyingStudentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  const loadData = useCallback(async () => {
    const [ws, sRes, cRes] = await Promise.all([
      apiFetch<TeacherWorkspaceDto>("/api/v1/teachers/my-workspace"),
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
    ]);
    setWorkspace(ws);
    setSessions(sRes.sessions);
    setClasses(cRes.classes);

    const activeAssign = ws.profile.classTeacherAssignments[0] ?? null;
    if (activeAssign) {
      const isGrad = Boolean(activeAssign.schoolClass.isGraduatingClass);
      const allowNext = Boolean(activeAssign.schoolClass.allowNextClassPromotion);
      const canPromoteNext = !isGrad || allowNext;
      const defaultMode: RowMode = isGrad && !allowNext ? "GRADUATE" : "PROMOTE";
      const configuredNextId = activeAssign.schoolClass.defaultNextClassId ?? "";
      const suggestedId =
        configuredNextId ||
        (canPromoteNext ? suggestNextClassId(activeAssign.schoolClass.name, cRes.classes) : "");

      setDefaultDestinationClassId((prev) => prev || suggestedId);

      const classStudents = ws.scopedStudents.filter(
        (st) => st.schoolClassId === activeAssign.schoolClass.id,
      );
      setRowDecisions((prev) => {
        const next: Record<string, StudentDecision> = {};
        for (const st of classStudents) {
          next[st.studentId] = prev[st.studentId] ?? { mode: defaultMode };
        }
        return next;
      });
    }
  }, []);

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

  const activeAssignment = workspace?.profile.classTeacherAssignments[0] ?? null;
  const activeTerm = workspace?.activeTerm ?? null;
  const isPromotionTermActive = Boolean(activeTerm?.isPromotionTerm);

  const isGraduatingClass = Boolean(activeAssignment?.schoolClass.isGraduatingClass);
  const allowNextClassPromotion = Boolean(activeAssignment?.schoolClass.allowNextClassPromotion);
  const canPromoteToNext = !isGraduatingClass || allowNextClassPromotion;
  const canGraduate = isGraduatingClass;
  const defaultMode: RowMode =
    isGraduatingClass && !allowNextClassPromotion ? "GRADUATE" : "PROMOTE";

  const actionButtons: Array<{ mode: RowMode; label: string }> = useMemo(() => {
    const items: Array<{ mode: RowMode; label: string }> = [];
    if (canPromoteToNext) items.push({ mode: "PROMOTE", label: "Promote" });
    if (canGraduate) items.push({ mode: "GRADUATE", label: "Graduate" });
    items.push({ mode: "REPEAT", label: "Repeat" });
    return items;
  }, [canPromoteToNext, canGraduate]);

  const destinationClasses = useMemo(() => {
    if (!activeAssignment) return classes;
    return classes.filter((c) => c.id !== activeAssignment.schoolClass.id);
  }, [classes, activeAssignment]);

  const classStudents = useMemo(() => {
    if (!workspace || !activeAssignment) return [];
    return workspace.scopedStudents.filter(
      (st) => st.schoolClassId === activeAssignment.schoolClass.id,
    );
  }, [workspace, activeAssignment]);

  const nextSession = useMemo(() => {
    if (!activeAssignment) return null;
    return sessions.find((s) => s.id !== activeAssignment.academicSession.id) ?? null;
  }, [sessions, activeAssignment]);

  const summary = useMemo(() => {
    let promote = 0;
    let graduate = 0;
    let repeat = 0;
    let missingDestination = false;

    for (const st of classStudents) {
      const dec = rowDecisions[st.studentId] ?? { mode: defaultMode };
      if (dec.mode === "PROMOTE") {
        promote += 1;
        if (!(dec.customClassId || defaultDestinationClassId)) {
          missingDestination = true;
        }
      } else if (dec.mode === "GRADUATE") {
        graduate += 1;
      } else {
        repeat += 1;
      }
    }

    return {
      promote,
      graduate,
      repeat,
      activeCount: promote + graduate + repeat,
      needsNextSession: promote > 0 || repeat > 0,
      missingDestination,
    };
  }, [classStudents, rowDecisions, defaultMode, defaultDestinationClassId]);

  const buildPayloadItem = (st: TeacherWorkspaceDto["scopedStudents"][number]) => {
    if (!activeAssignment) return null;
    const dec = rowDecisions[st.studentId] ?? { mode: defaultMode };
    if (dec.mode === "GRADUATE") {
      return {
        studentId: st.studentId,
        sourceEnrollmentId: st.enrollmentId,
        action: "GRADUATE" as const,
        note: "Class Teacher graduation clearance",
      };
    }
    if (dec.mode === "REPEAT") {
      return {
        studentId: st.studentId,
        sourceEnrollmentId: st.enrollmentId,
        action: "PROMOTE" as const,
        targetClassId: activeAssignment.schoolClass.id,
        note: "Repeating current class in next session",
      };
    }
    return {
      studentId: st.studentId,
      sourceEnrollmentId: st.enrollmentId,
      action: "PROMOTE" as const,
      targetClassId: dec.customClassId || defaultDestinationClassId,
      note: "Class Teacher promotion",
    };
  };

  const handleApplySingleStudent = async (st: TeacherWorkspaceDto["scopedStudents"][number]) => {
    if (!activeAssignment || !activeTerm || !isPromotionTermActive) return;
    const dec = rowDecisions[st.studentId] ?? { mode: defaultMode };
    if (dec.mode === "PROMOTE" && !(dec.customClassId || defaultDestinationClassId)) {
      setError(`Select a next class for ${st.fullName} before promoting.`);
      return;
    }
    const item = buildPayloadItem(st);
    if (!item) return;

    setApplyingStudentId(st.studentId);
    setError(null);
    setNotice(null);
    try {
      const needsNext = dec.mode !== "GRADUATE";
      const res = await apiFetch<{
        promotions: unknown[];
        graduated: unknown[];
        targetAcademicSession?: { id: string; name: string } | null;
      }>("/api/v1/students/promotions", {
        method: "POST",
        body: JSON.stringify({
          promotionTermId: activeTerm.id,
          ...(needsNext
            ? nextSession
              ? { targetAcademicSessionId: nextSession.id }
              : { autoCreateNextSession: true }
            : {}),
          items: [item],
        }),
      });
      const sessionText = res.targetAcademicSession
        ? ` into ${res.targetAcademicSession.name}`
        : "";
      const actionVerb =
        dec.mode === "GRADUATE" ? "Graduated" : dec.mode === "REPEAT" ? "Repeated" : "Promoted";
      setNotice(`${actionVerb} ${st.fullName}${sessionText}.`);
      setRowDecisions((prev) => {
        const next = { ...prev };
        delete next[st.studentId];
        return next;
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to apply promotion");
    } finally {
      setApplyingStudentId(null);
    }
  };

  const isReadyToSubmit =
    Boolean(activeTerm?.id && isPromotionTermActive) &&
    summary.activeCount > 0 &&
    !summary.missingDestination;

  const setStudentMode = (studentId: string, mode: RowMode) => {
    setRowDecisions((prev) => ({
      ...prev,
      [studentId]: { ...prev[studentId], mode },
    }));
  };

  const setStudentClass = (studentId: string, classId: string) => {
    setRowDecisions((prev) => ({
      ...prev,
      [studentId]: { mode: "PROMOTE", customClassId: classId },
    }));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isReadyToSubmit || !activeAssignment || !activeTerm) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const items = classStudents
        .map((st) => buildPayloadItem(st))
        .filter((item): item is NonNullable<typeof item> => item !== null);

      const res = await apiFetch<{
        promotions: unknown[];
        graduated: unknown[];
        targetAcademicSession?: { id: string; name: string } | null;
      }>("/api/v1/students/promotions", {
        method: "POST",
        body: JSON.stringify({
          promotionTermId: activeTerm.id,
          ...(summary.needsNextSession
            ? nextSession
              ? { targetAcademicSessionId: nextSession.id }
              : { autoCreateNextSession: true }
            : {}),
          items,
        }),
      });

      const sessionText = res.targetAcademicSession
        ? ` into ${res.targetAcademicSession.name}`
        : "";
      setNotice(
        `Saved ${res.promotions.length} promotion/repeat update(s)${sessionText} and ${res.graduated.length} graduation(s).`,
      );
      setRowDecisions({});
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save promotions");
    } finally {
      setSubmitting(false);
    }
  };

  const buttonToneClasses = (active: boolean, mode: RowMode) => {
    if (!active) {
      return "border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-[var(--text-primary)]";
    }
    if (mode === "PROMOTE") {
      return "border border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] font-semibold";
    }
    if (mode === "GRADUATE") {
      return "border border-emerald-500/50 bg-emerald-500/15 text-emerald-500 font-semibold";
    }
    return "border border-amber-500/50 bg-amber-500/15 text-amber-500 font-semibold";
  };

  const summaryParts = [
    summary.promote > 0 ? `${summary.promote} Promote` : null,
    summary.graduate > 0 ? `${summary.graduate} Graduate` : null,
    summary.repeat > 0 ? `${summary.repeat} Repeat` : null,
  ].filter(Boolean);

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
      ) : !activeAssignment ? (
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
        <form onSubmit={handleSubmit} className="space-y-6">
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
              subtext={`${summary.activeCount} ready to submit`}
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
                  : "Created automatically on save"
              }
              icon={<TrendingUp className="w-4 h-4" />}
            />
          </section>

          <SectionCard
            title={`${activeAssignment.schoolClass.name} Students (${classStudents.length})`}
            description="Choose Promote, Graduate, or Repeat for each student, then apply individually or save all at once."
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
                    </>
                  )}
                  <PrimaryButton
                    type="submit"
                    disabled={!isReadyToSubmit || submitting || Boolean(applyingStudentId)}
                    className="py-1.5 px-3 text-xs"
                  >
                    <TrendingUp className="w-3.5 h-3.5" />
                    <span>
                      {submitting
                        ? "Saving..."
                        : `Save All (${summary.activeCount})`}
                    </span>
                  </PrimaryButton>
                </div>
              ) : undefined
            }
          >
            {classStudents.length === 0 ? (
              <div className="p-6 text-xs text-[var(--text-muted)]">
                No active students remaining in {activeAssignment.schoolClass.name}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="px-5 py-3">Student</th>
                      <th className="px-5 py-3 text-right">Cumulative Avg</th>
                      <th className="px-5 py-3">Decision</th>
                      <th className="px-5 py-3">Next Placement</th>
                      <th className="px-5 py-3 text-right">Apply</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {classStudents.map((st) => {
                      const avg = computeStudentCumulativeAvg(st.authorizedResults);
                      const avgGrade =
                        avg !== null && (workspace?.gradingBands?.length ?? 0) > 0
                          ? (evaluateGradingScale(avg, workspace!.gradingBands!)?.gradeLabel ?? null)
                          : null;
                      const dec = rowDecisions[st.studentId] ?? { mode: defaultMode };
                      const effectiveClassId = dec.customClassId || defaultDestinationClassId;
                      const rowReady =
                        dec.mode !== "PROMOTE" || Boolean(effectiveClassId);
                      const isRowApplying = applyingStudentId === st.studentId;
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
                          <td className="px-5 py-3.5">
                            <div
                              className="inline-flex flex-wrap items-center gap-1.5"
                              role="group"
                              aria-label={`Action for ${st.fullName}`}
                            >
                              {actionButtons.map((btn) => (
                                <button
                                  key={btn.mode}
                                  type="button"
                                  onClick={() => setStudentMode(st.studentId, btn.mode)}
                                  className={`px-2.5 py-1 rounded-[var(--radius-sm)] text-xs transition-colors ${buttonToneClasses(
                                    dec.mode === btn.mode,
                                    btn.mode,
                                  )}`}
                                >
                                  {btn.label}
                                </button>
                              ))}
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            {dec.mode === "GRADUATE" ? (
                              <StatusBadge tone="success" dot>
                                Graduating (Leaving School)
                              </StatusBadge>
                            ) : dec.mode === "REPEAT" ? (
                              <StatusBadge tone="warning" dot>
                                Repeating {activeAssignment.schoolClass.name}
                              </StatusBadge>
                            ) : (
                              <select
                                aria-label={`Next Class for ${st.fullName}`}
                                value={effectiveClassId}
                                onChange={(e) => setStudentClass(st.studentId, e.target.value)}
                                className="px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium min-w-[160px]"
                              >
                                <option value="">Select next class...</option>
                                {destinationClasses.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <SecondaryButton
                              type="button"
                              disabled={!rowReady || submitting || Boolean(applyingStudentId)}
                              onClick={() => void handleApplySingleStudent(st)}
                              className="py-1 px-2.5 text-[11px]"
                            >
                              <Check className="w-3 h-3" />
                              <span>{isRowApplying ? "Applying..." : "Apply"}</span>
                            </SecondaryButton>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>

          {classStudents.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-[var(--text-muted)]">
                {summaryParts.length > 0 ? summaryParts.join(" · ") : "No students selected"}
                {summary.missingDestination
                  ? " — choose a next class at top right or per student."
                  : ""}
              </p>
              <PrimaryButton type="submit" disabled={!isReadyToSubmit || submitting}>
                <TrendingUp className="w-3.5 h-3.5" />
                <span>
                  {submitting
                    ? "Saving Promotions..."
                    : `Save Promotions (${summary.activeCount})`}
                </span>
              </PrimaryButton>
            </div>
          )}
        </form>
      )}
    </AppShell>
  );
}
