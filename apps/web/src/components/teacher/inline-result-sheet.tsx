"use client";

import { useCallback, useEffect, useState } from "react";
import { Lock, RefreshCw, RotateCcw, Send } from "lucide-react";
import { computeCompetitionPositions } from "@bolxolve/utils";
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
  const { setError, setNotice } = useFeedback();

  const hydrate = (detail: ResultSheetDetail) => {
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
    setCellDrafts(next);
  };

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

  const updateCell = (ssrId: string, componentId: string, score: string) => {
    setCellDrafts((prev) => ({
      ...prev,
      [`${ssrId}:${componentId}`]: {
        entryStatus: score.trim() !== "" ? "SCORED" : "MISSING",
        score,
      },
    }));
  };

  const handleSaveScores = async () => {
    if (!sheet) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const entries: Array<{
        studentSubjectResultId: string;
        assessmentComponentId: string;
        entryStatus: CellEntryStatus;
        score: number | null;
      }> = [];

      for (const row of sheet.studentSubjectResults) {
        for (const comp of sheet.assessmentStructure.components) {
          const draft = cellDrafts[`${row.id}:${comp.id}`];
          if (!draft) continue;
          const isScored = draft.entryStatus === "SCORED" && draft.score.trim() !== "";
          const numericScore = isScored ? Number(draft.score) : null;
          if (isScored && (numericScore === null || Number.isNaN(numericScore))) {
            throw new Error(
              `Invalid score for ${row.studentEnrollment.student.lastName} (${comp.code})`,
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

      await apiFetch(`/api/v1/results/sheets/${sheet.id}/scores`, {
        method: "PUT",
        body: JSON.stringify({ entries }),
      });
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
  ) => {
    if (!sheet) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(path, { method: "POST", body: JSON.stringify(payload) });
      setNotice(`${label} succeeded.`);
      await fetchSheet(sheet.id);
      await onMutated?.();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : `${label} failed`);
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
                : "The subject teacher has not opened this term's score sheet yet."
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
    sheet.status === "REOPENED";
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
          <StatusBadge status={sheet.status} dot>
            {sheet.status}
          </StatusBadge>
          {allowEdit && uploadWindowOpen && sheet.status === "PUBLISHED" && (
            <PrimaryButton
              type="button"
              disabled={submitting}
              onClick={() =>
                void handleTransition(
                  `/api/v1/results/sheets/${sheet.id}/reopen`,
                  "Reopen & Sync Score Sheet",
                  { reason: "Teacher reopened score sheet to enter or update student scores" },
                )
              }
              className="py-1.5 px-3 text-xs"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{submitting ? "Reopening..." : "Reopen & Edit Scores"}</span>
            </PrimaryButton>
          )}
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
                This sheet is currently <strong className="font-mono-tabular">PUBLISHED</strong>.
                Click <strong>Reopen &amp; Edit Scores</strong> to enter scores for newly enrolled
                students or update marks while keeping previous versions intact.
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
              <th className="px-4 py-3 text-right">% (2dp)</th>
              <th className="px-4 py-3">Grade</th>
              <th className="px-4 py-3 text-right">Subject Pos</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {sheet.studentSubjectResults.map((row) => {
              const liveSum = sheet.assessmentStructure.components.reduce((sum, comp) => {
                const draft = cellDrafts[`${row.id}:${comp.id}`];
                if (draft?.entryStatus === "SCORED" && draft.score.trim() !== "") {
                  const num = Number(draft.score);
                  return sum + (Number.isNaN(num) ? 0 : num);
                }
                return sum;
              }, 0);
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
                    {canActuallyEdit
                      ? `${liveSum} / ${totalMax}`
                      : row.totalScore !== null
                        ? `${row.totalScore} / ${totalMax}`
                        : "—"}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs">
                    {row.percentage !== null ? `${Number(row.percentage).toFixed(2)}%` : "—"}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular font-bold">
                    {row.gradeLabel ?? "—"}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs font-semibold">
                    {subjectPositions.get(row.id)?.label ?? "—"}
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
