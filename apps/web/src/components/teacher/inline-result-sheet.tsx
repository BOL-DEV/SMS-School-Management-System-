"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Lock, RefreshCw, RotateCcw, Send } from "lucide-react";
import {
  computeCompetitionPositions,
  evaluateGradingScale,
} from "@bolxolve/utils";
import {
  EmptyState,
  InlineLoadingState,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

type CellEntryStatus = "SCORED" | "ABSENT" | "MISSING" | "EXEMPTED" | "NOT_APPLICABLE";

export interface ResultSheetDetail {
  id: string;
  status: string;
  currentVersion: number;
  classSubject?: {
    id?: string;
    schoolClass: { name: string };
    subject: { name: string; code: string };
  };
  academicTerm?: { name: string; status?: string };
  assessmentStructure: {
    components: Array<{ id: string; code: string; name: string; maxScore: string }>;
    gradingScale?: {
      bands: Array<{
        minPercentage: number | string;
        maxPercentage: number | string;
        gradeLabel: string;
        remark?: string | null;
      }>;
    } | null;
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
  versions?: Array<{
    id: string;
    versionNumber: number;
    publishedAt: string;
  }>;
}

interface CellDraft {
  entryStatus: CellEntryStatus;
  score: string;
}

interface InlineResultSheetProps {
  sheetId: string | null;
  classSubjectId?: string;
  subjectLabel?: string;
  allowEdit: boolean;
  canOpenIfMissing?: boolean;
  uploadWindowOpen?: boolean;
  onSheetOpened?: (newSheetId: string) => void | Promise<void>;
  onMutated?: () => void | Promise<void>;
}

export function InlineResultSheet({
  sheetId,
  classSubjectId,
  subjectLabel,
  allowEdit,
  canOpenIfMissing = false,
  uploadWindowOpen = true,
  onSheetOpened,
  onMutated,
}: InlineResultSheetProps) {
  const [sheet, setSheet] = useState<ResultSheetDetail | null>(null);
  const [cellDrafts, setCellDrafts] = useState<Record<string, CellDraft>>({});
  const [loading, setLoading] = useState(false);
  const [opening, setOpening] = useState(false);
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [draftState, setDraftState] = useState<"idle" | "dirty" | "saving" | "saved" | "error">(
    "idle",
  );
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const latestDraftsRef = useRef<Record<string, CellDraft>>({});
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSaveSeqRef = useRef(0);
  const { setError, setNotice } = useFeedback();

  latestDraftsRef.current = cellDrafts;

  const hydrate = (detail: ResultSheetDetail) => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const next: Record<string, CellDraft> = {};
    for (const row of detail.studentSubjectResults) {
      for (const comp of detail.assessmentStructure.components) {
        const existing = row.assessmentScores.find((s) => s.assessmentComponentId === comp.id);
        next[`${row.id}:${comp.id}`] = {
          entryStatus: (existing?.entryStatus ?? "MISSING") as CellEntryStatus,
          score:
            existing?.score !== null && existing?.score !== undefined
              ? String(existing.score)
              : "",
        };
      }
    }
    latestDraftsRef.current = next;
    setCellDrafts(next);
    setDraftState("idle");
  };

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, []);

  const fetchSheet = useCallback(async (id: string) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ sheet: ResultSheetDetail }>(`/api/v1/results/sheets/${id}`);
      setSheet(res.sheet);
      hydrate(res.sheet);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load result sheet");
      setSheet(null);
    } finally {
      setLoading(false);
    }
  }, [setError]);

  useEffect(() => {
    if (sheetId) {
      void fetchSheet(sheetId);
    } else {
      setSheet(null);
      setCellDrafts({});
    }
  }, [sheetId, fetchSheet]);

  const handleOpenMissingSheet = async () => {
    if (!classSubjectId) return;
    setOpening(true);
    setError(null);
    try {
      const res = await apiFetch<{ sheet: ResultSheetDetail }>("/api/v1/results/sheets/open", {
        method: "POST",
        body: JSON.stringify({ classSubjectId }),
      });
      setSheet(res.sheet);
      hydrate(res.sheet);
      await onSheetOpened?.(res.sheet.id);
      await onMutated?.();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to open score sheet");
    } finally {
      setOpening(false);
    }
  };

  const buildDraftEntriesFrom = (
    targetSheet: ResultSheetDetail,
    draftsMap: Record<string, CellDraft>,
  ) => {
    const entries: Array<{
      studentSubjectResultId: string;
      assessmentComponentId: string;
      entryStatus: CellEntryStatus;
      score: number | null;
    }> = [];

    for (const row of targetSheet.studentSubjectResults) {
      for (const comp of targetSheet.assessmentStructure.components) {
        const draft = draftsMap[`${row.id}:${comp.id}`];
        if (!draft) continue;
        const isScored = draft.entryStatus === "SCORED" && draft.score.trim() !== "";
        const numericScore = isScored ? Number(draft.score) : null;
        if (
          isScored &&
          (numericScore === null ||
            Number.isNaN(numericScore) ||
            numericScore < 0 ||
            numericScore > Number(comp.maxScore))
        ) {
          throw new Error(
            `Score for ${row.studentEnrollment.student.lastName} (${comp.code}) must be between 0 and ${comp.maxScore}`,
          );
        }
        entries.push({
          studentSubjectResultId: row.id,
          assessmentComponentId: comp.id,
          entryStatus: isScored ? "SCORED" : "MISSING",
          score: numericScore,
        });
      }
    }
    return entries;
  };

  const buildDraftEntries = () => {
    if (!sheet) return [];
    return buildDraftEntriesFrom(sheet, latestDraftsRef.current);
  };

  const triggerAutoSave = useCallback(
    async (targetSheet: ResultSheetDetail, seq: number) => {
      try {
        const entries = buildDraftEntriesFrom(targetSheet, latestDraftsRef.current);
        if (entries.length === 0) return;
        setDraftState("saving");
        await apiFetch(`/api/v1/results/sheets/${targetSheet.id}/scores`, {
          method: "PUT",
          body: JSON.stringify({ entries }),
        });
        if (autoSaveSeqRef.current !== seq) return;
        setSheet((prev) =>
          prev && prev.id === targetSheet.id && prev.status === "PUBLISHED"
            ? { ...prev, status: "REOPENED" }
            : prev,
        );
        setDraftState("saved");
        setLastSavedAt(
          new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
        );
        await onMutated?.();
      } catch (err) {
        if (autoSaveSeqRef.current !== seq) return;
        setDraftState("error");
        setError(
          err instanceof ApiClientError
            ? err.message
            : err instanceof Error
              ? err.message
              : "Auto-save failed",
        );
      }
    },
    [onMutated, setError],
  );

  const updateCell = (ssrId: string, componentId: string, score: string) => {
    const nextDrafts: Record<string, CellDraft> = {
      ...latestDraftsRef.current,
      [`${ssrId}:${componentId}`]: {
        entryStatus: score.trim() !== "" ? "SCORED" : "MISSING",
        score,
      },
    };
    latestDraftsRef.current = nextDrafts;
    setCellDrafts(nextDrafts);

    if (!sheet) return;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }
    const seq = ++autoSaveSeqRef.current;
    setDraftState("dirty");
    const targetSheet = sheet;
    autoSaveTimerRef.current = setTimeout(() => {
      void triggerAutoSave(targetSheet, seq);
    }, 1000);
  };

  const handleSaveScores = async () => {
    if (!sheet) return;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    autoSaveSeqRef.current += 1;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const entries = buildDraftEntries();
      await apiFetch(`/api/v1/results/sheets/${sheet.id}/scores`, {
        method: "PUT",
        body: JSON.stringify({ entries }),
      });
      setDraftState("saved");
      setLastSavedAt(
        new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      );
      setNotice("Draft scores saved and percentages calculated.");
      await fetchSheet(sheet.id);
      await onMutated?.();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to save scores",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleTransition = async (
    path: string,
    label: string,
    payload: Record<string, unknown> = {},
    saveBeforeSubmit = false,
  ) => {
    if (!sheet) return;
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    autoSaveSeqRef.current += 1;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      if (saveBeforeSubmit) {
        const entries = buildDraftEntries();
        if (entries.length > 0) {
          await apiFetch(`/api/v1/results/sheets/${sheet.id}/scores`, {
            method: "PUT",
            body: JSON.stringify({ entries }),
          });
        }
      }
      await apiFetch(path, { method: "POST", body: JSON.stringify(payload) });
      setNotice(`${label} succeeded.`);
      await fetchSheet(sheet.id);
      await onMutated?.();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : `${label} failed`,
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <InlineLoadingState label="Loading result sheet..." />;
  }

  if (!sheet) {
    return (
      <SectionCard title={subjectLabel ?? "Score Sheet"}>
        <EmptyState
          title="Score sheet not opened for active term"
          description={
            !uploadWindowOpen
              ? "The result upload window is currently closed by Branch Administration."
              : canOpenIfMissing
                ? "Open the term score sheet to start entering student assessment marks."
                : "Scores have not been opened or entered for this term yet."
          }
          action={
            uploadWindowOpen && canOpenIfMissing && classSubjectId ? (
              <PrimaryButton
                type="button"
                disabled={opening}
                onClick={() => void handleOpenMissingSheet()}
              >
                {opening ? "Opening Sheet..." : "Open Score Sheet"}
              </PrimaryButton>
            ) : undefined
          }
        />
      </SectionCard>
    );
  }

  const isStatusEditable =
    sheet.status === "DRAFT" ||
    sheet.status === "RETURNED_FOR_CORRECTION" ||
    sheet.status === "REOPENED" ||
    (sheet.status === "PUBLISHED" && sheet.academicTerm?.status !== "COMPLETED");
  const isSubmittedPendingReview = sheet.status === "UNDER_BRANCH_REVIEW";
  const canActuallyEdit = allowEdit && uploadWindowOpen && isStatusEditable;
  const totalMax = sheet.assessmentStructure.components.reduce(
    (acc, c) => acc + Number(c.maxScore),
    0,
  );
  const subjectPositions = computeCompetitionPositions(
    sheet.studentSubjectResults.flatMap((row) => {
      if (canActuallyEdit) {
        let hasAny = false;
        let sum = 0;
        for (const comp of sheet.assessmentStructure.components) {
          const draft = cellDrafts[`${row.id}:${comp.id}`];
          if (draft?.entryStatus === "SCORED" && draft.score.trim() !== "") {
            const num = Number(draft.score);
            if (!Number.isNaN(num)) {
              sum += num;
              hasAny = true;
            }
          }
        }
        return hasAny
          ? [
              {
                key: row.id,
                score: totalMax > 0 ? Number(((sum / totalMax) * 100).toFixed(4)) : sum,
              },
            ]
          : [];
      }
      if (row.percentage !== null) {
        return [{ key: row.id, score: Number(Number(row.percentage).toFixed(4)) }];
      }
      if (row.totalScore !== null) {
        return [
          {
            key: row.id,
            score:
              totalMax > 0
                ? Number(((Number(row.totalScore) / totalMax) * 100).toFixed(4))
                : Number(row.totalScore),
          },
        ];
      }
      return [];
    }),
  );

  return (
    <SectionCard
      title={`${sheet.classSubject?.schoolClass.name ?? ""} · ${
        sheet.classSubject?.subject.name ?? subjectLabel ?? "Score Sheet"
      }`}
      description={
        canActuallyEdit
          ? `${sheet.academicTerm?.name ?? "Active Term"} · Enter scores directly. Leave cells blank if not graded.`
          : `${sheet.academicTerm?.name ?? "Active Term"} · ${sheet.studentSubjectResults.length} student(s)`
      }
      noPadding
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {canActuallyEdit && draftState !== "idle" && (
            <span
              className={`text-[11px] font-medium ${
                draftState === "error"
                  ? "text-rose-400"
                  : draftState === "saved"
                    ? "text-emerald-400"
                    : "text-[var(--text-muted)]"
              }`}
            >
              {draftState === "dirty"
                ? "Unsaved changes..."
                : draftState === "saving"
                  ? "Saving draft..."
                  : draftState === "saved"
                    ? `Draft saved${lastSavedAt ? ` (${lastSavedAt})` : ""}`
                    : "Fix invalid score to auto-save"}
            </span>
          )}
          <StatusBadge status={sheet.status} dot>
            {sheet.status}
          </StatusBadge>
          {allowEdit && uploadWindowOpen && isSubmittedPendingReview && (
            <PrimaryButton
              type="button"
              disabled={submitting}
              onClick={() =>
                void handleTransition(
                  `/api/v1/results/sheets/${sheet.id}/withdraw`,
                  "Withdraw & Unlock Sheet",
                )
              }
              className="py-1.5 px-3 text-xs"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{submitting ? "Withdrawing..." : "Withdraw & Edit Scores"}</span>
            </PrimaryButton>
          )}
          {canActuallyEdit && (
            <>
              <SecondaryButton
                type="button"
                disabled={submitting}
                onClick={() =>
                  void handleTransition(
                    `/api/v1/results/sheets/${sheet.id}/sync-roster`,
                    "Sync Roster",
                  )
                }
                className="py-1.5 px-2.5 text-xs"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Sync Roster</span>
              </SecondaryButton>
              <SecondaryButton
                type="button"
                disabled={saving || submitting}
                onClick={() => void handleSaveScores()}
                className="py-1.5 px-2.5 text-xs"
              >
                {saving ? "Saving..." : "Save Draft Scores"}
              </SecondaryButton>
              <PrimaryButton
                type="button"
                disabled={saving || submitting}
                onClick={() =>
                  void handleTransition(
                    `/api/v1/results/sheets/${sheet.id}/submit`,
                    "Submit Result Sheet",
                    {},
                    true,
                  )
                }
                className="py-1.5 px-3 text-xs"
              >
                <Send className="w-3 h-3" />
                <span>{submitting ? "Submitting..." : "Submit Sheet"}</span>
              </PrimaryButton>
            </>
          )}
        </div>
      }
    >
      {allowEdit && !uploadWindowOpen && (
        <div className="px-5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--status-warning-bg)] text-[var(--status-warning)] text-xs flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>
            <strong>Result Upload Window is CLOSED</strong> by Branch Administration — score
            entry, edits, and submissions are currently locked.
          </span>
        </div>
      )}

      {allowEdit && uploadWindowOpen && !isStatusEditable && (
        <div className="px-5 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--status-info-bg)] text-[var(--status-info)] text-xs flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>
            {sheet.status === "PUBLISHED" ? (
              <>
                This sheet belongs to a <strong className="font-mono-tabular">COMPLETED</strong>{" "}
                term and is locked against edits.
              </>
            ) : (
              <>
                Status is <strong className="font-mono-tabular">{sheet.status}</strong> — awaiting
                Branch approval. While the upload window is open, click{" "}
                <strong>Withdraw &amp; Edit Scores</strong> to add or adjust scores.
              </>
            )}
          </span>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-sm">
          <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
            <tr>
              <th className="px-4 py-3">Student</th>
              <th className="px-4 py-3">Admission #</th>
              {sheet.assessmentStructure.components.map((comp) => (
                <th key={comp.id} className="px-4 py-3">
                  {comp.code} (Max {comp.maxScore})
                </th>
              ))}
              <th className="px-4 py-3 text-right">Total</th>
              <th className="px-4 py-3">Grade</th>
              <th className="px-4 py-3 text-right">Subject Pos</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {sheet.studentSubjectResults.map((row) => {
              let hasAnyScored = false;
              const liveSum = sheet.assessmentStructure.components.reduce((sum, comp) => {
                const draft = cellDrafts[`${row.id}:${comp.id}`];
                if (draft?.entryStatus === "SCORED" && draft.score.trim() !== "") {
                  const num = Number(draft.score);
                  if (!Number.isNaN(num)) {
                    hasAnyScored = true;
                    return sum + num;
                  }
                }
                return sum;
              }, 0);
              const liveTotalDisplay = hasAnyScored ? Number(liveSum.toFixed(2)) : "—";
              const gradingBands = (sheet.assessmentStructure.gradingScale?.bands ?? []).map((b) => ({
                minPercentage: Number(b.minPercentage),
                maxPercentage: Number(b.maxPercentage),
                gradeLabel: b.gradeLabel,
                remark: b.remark ?? null,
              }));
              const livePct = totalMax > 0 ? (liveSum / totalMax) * 100 : 0;
              const liveGrade =
                hasAnyScored && gradingBands.length > 0
                  ? (evaluateGradingScale(livePct, gradingBands)?.gradeLabel ?? "—")
                  : "—";
              return (
                <tr key={row.id} className="hover:bg-[var(--bg-surface-container)]/30">
                  <td className="px-4 py-3 font-semibold">
                    {row.studentEnrollment.student.firstName}{" "}
                    {row.studentEnrollment.student.lastName}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-xs text-[var(--text-muted)]">
                    {row.studentEnrollment.student.admissionNumber}
                  </td>
                  {sheet.assessmentStructure.components.map((comp) => {
                    const draft = cellDrafts[`${row.id}:${comp.id}`] ?? {
                      entryStatus: "MISSING" as CellEntryStatus,
                      score: "",
                    };
                    return (
                      <td key={comp.id} className="px-4 py-2.5">
                        {canActuallyEdit ? (
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            max={Number(comp.maxScore)}
                            value={draft.score}
                            onChange={(e) => updateCell(row.id, comp.id, e.target.value)}
                            placeholder="—"
                            aria-label={`${row.studentEnrollment.student.lastName} ${comp.code} score`}
                            className="w-24 px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular"
                          />
                        ) : (
                          <span className="font-mono-tabular text-xs">
                            {draft.score !== "" ? draft.score : "—"}
                          </span>
                        )}
                      </td>
                    );
                  })}
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs font-semibold">
                    {canActuallyEdit ? liveTotalDisplay : row.totalScore ?? "—"}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular font-bold">
                    {canActuallyEdit ? liveGrade : row.gradeLabel ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs font-semibold">
                    {subjectPositions.get(row.id)?.ordinal ?? "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </SectionCard>
  );
}
