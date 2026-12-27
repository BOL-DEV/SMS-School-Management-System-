"use client";

import { AlertTriangle, ArrowRight, CheckCircle2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import {
  ModalDialog,
  PrimaryButton,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";

export interface SessionCompletionReadiness {
  sessionId: string;
  sessionName: string;
  sessionStatus: string;
  totalPendingStudents: number;
  classes: Array<{
    schoolClassId: string;
    schoolClassName: string;
    displayOrder: number | null;
    isGraduatingClass: boolean;
    allowNextClassPromotion: boolean;
    pendingCount: number;
  }>;
}

export interface SessionReadinessPromptState {
  readiness: SessionCompletionReadiness;
  actionTitle: string;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
}

export async function fetchSessionCompletionReadiness(
  sessionId: string,
  branchId?: string,
): Promise<SessionCompletionReadiness> {
  const qs = branchId ? `?branchId=${encodeURIComponent(branchId)}` : "";
  return apiFetch<SessionCompletionReadiness>(
    `/api/v1/academics/sessions/${encodeURIComponent(sessionId)}/readiness${qs}`,
  );
}

interface SessionReadinessWarningModalProps {
  prompt: SessionReadinessPromptState | null;
  busy?: boolean;
  onClose: () => void;
}

/**
 * Shared confirmation modal shown when completing or superseding an academic session
 * that still has active, unpromoted students.
 */
export function SessionReadinessWarningModal({
  prompt,
  busy = false,
  onClose,
}: SessionReadinessWarningModalProps) {
  return (
    <ModalDialog
      open={Boolean(prompt)}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={prompt?.actionTitle ?? "Pending Promotions Detected"}
      subtitle={prompt ? `${prompt.readiness.sessionName} · Pre-Transition Check` : undefined}
    >
      {prompt && (
        <div className="space-y-4 text-xs">
          <div className="rounded-[var(--radius-md)] border border-amber-500/35 bg-amber-500/10 p-3 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-sm text-[var(--text-primary)]">
                {prompt.readiness.totalPendingStudents} student(s) have not been promoted, repeated,
                or graduated yet.
              </p>
              <p className="text-[var(--text-muted)] leading-relaxed">
                If you continue now, <strong>{prompt.readiness.sessionName}</strong> will be marked{" "}
                <strong>COMPLETED</strong> and these students will move into{" "}
                <strong>Carry-Over Promotions</strong> so Class Teachers or Branch Administration
                can still promote them into the active session afterward.
              </p>
            </div>
          </div>

          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] max-h-56 overflow-y-auto">
            {prompt.readiness.classes.map((cls) => (
              <div
                key={cls.schoolClassId}
                className="px-3.5 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm">{cls.schoolClassName}</span>
                  {cls.isGraduatingClass && !cls.allowNextClassPromotion && (
                    <StatusBadge tone="neutral">Graduating</StatusBadge>
                  )}
                </div>
                <StatusBadge tone="warning">
                  {cls.pendingCount} student{cls.pendingCount === 1 ? "" : "s"} pending
                </StatusBadge>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <SecondaryButton type="button" disabled={busy} onClick={onClose}>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Go Back &amp; Resolve First</span>
            </SecondaryButton>
            <PrimaryButton
              type="button"
              disabled={busy}
              onClick={() => void prompt.onConfirm()}
            >
              <span>{busy ? "Processing..." : prompt.confirmLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </PrimaryButton>
          </div>
        </div>
      )}
    </ModalDialog>
  );
}

