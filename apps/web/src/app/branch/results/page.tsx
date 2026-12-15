"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  Calculator,
  CheckCircle2,
  Clock,
  FileCheck2,
  Plus,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  KpiCard,
  ModalDialog,
  PageHeader,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";

interface SheetSummary {
  id: string;
  status: string;
  resultEntryModeSnapshot: string;
  approvalModeSnapshot: string;
  currentVersion: number;
  classSubject: { schoolClass: { name: string }; subject: { name: string; code: string } };
  academicTerm: { name: string };
  classArm: { name: string } | null;
}

interface SheetDetail {
  id: string;
  status: string;
  currentVersion: number;
  resultEntryModeSnapshot?: string;
  approvalModeSnapshot?: string;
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
      entryStatus: string;
      score: string | null;
    }>;
  }>;
}

interface AssessmentStructureOption {
  id: string;
  status: string;
  classSubject: { id: string; schoolClass: { id: string; name: string }; subject: { name: string; code: string } };
  academicTerm: { id: string; name: string };
}

export default function ResultsConsolePage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [sheets, setSheets] = useState<SheetSummary[]>([]);
  const [selected, setSelected] = useState<SheetDetail | null>(null);
  const [structures, setStructures] = useState<AssessmentStructureOption[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [initModalOpen, setInitModalOpen] = useState(false);
  const [selectedStructureId, setSelectedStructureId] = useState("");
  const [reopenReason, setReopenReason] = useState("");
  const [reopenModalOpen, setReopenModalOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadSheets = useCallback(async () => {
    const [res, stRes] = await Promise.all([
      apiFetch<{ sheets: SheetSummary[] }>("/api/v1/results/sheets"),
      apiFetch<{ structures: AssessmentStructureOption[] }>("/api/v1/assessments/structures").catch(
        () => ({ structures: [] }),
      ),
    ]);
    setSheets(res.sheets);
    const activeStructures = stRes.structures.filter((s) => s.status === "ACTIVE");
    setStructures(activeStructures);
    if (!selectedStructureId && activeStructures[0]) {
      setSelectedStructureId(activeStructures[0].id);
    }
    if (res.sheets[0] && !selected) {
      const detail = await apiFetch<{ sheet: SheetDetail }>(
        `/api/v1/results/sheets/${res.sheets[0].id}`,
      );
      setSelected(detail.sheet);
    }
  }, [selected, selectedStructureId]);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        if (res.account.mustChangePassword) {
          router.replace("/change-password");
          return;
        }
        setAccount(res.account);
        await loadSheets();
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, loadSheets]);

  const selectSheet = async (sheetId: string) => {
    setError(null);
    const detail = await apiFetch<{ sheet: SheetDetail }>(`/api/v1/results/sheets/${sheetId}`);
    setSelected(detail.sheet);
  };

  const handleAction = async (path: string, body: Record<string, unknown>, label: string) => {
    if (!selected) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(path, { method: "POST", body: JSON.stringify(body) });
      setNotice(`${label} succeeded.`);
      const detail = await apiFetch<{ sheet: SheetDetail }>(
        `/api/v1/results/sheets/${selected.id}`,
      );
      setSelected(detail.sheet);
      await loadSheets();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : `${label} failed`);
    }
  };

  const handleInitializeSheet = async (e: FormEvent) => {
    e.preventDefault();
    const struct = structures.find((s) => s.id === selectedStructureId);
    if (!struct) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ sheet: SheetDetail }>("/api/v1/results/sheets/initialize", {
        method: "POST",
        body: JSON.stringify({
          academicTermId: struct.academicTerm.id,
          classSubjectId: struct.classSubject.id,
          assessmentStructureId: struct.id,
        }),
      });
      setInitModalOpen(false);
      setNotice("Result sheet initialized cleanly.");
      setSelected(res.sheet);
      await loadSheets();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to initialize sheet");
    }
  };

  const draftCount = sheets.filter((s) => s.status === "DRAFT").length;
  const reviewCount = sheets.filter(
    (s) => s.status === "SUBMITTED" || s.status === "CLASS_TEACHER_REVIEWED",
  ).length;
  const publishedCount = sheets.filter((s) => s.status === "PUBLISHED").length;
  const reopenedCount = sheets.filter((s) => s.status === "REOPENED_FOR_CORRECTION").length;

  const visibleSheets = sheets.filter(
    (s) => statusFilter === "ALL" || s.status === statusFilter,
  );

  return (
    <AppShell activeNav="results" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Results Console"]}
        title="Results Monitoring & Publication"
        subtitle="Inspect class-subject result sheets, monitor Class Teacher reviews, approve, publish, and audit reopenings."
        actions={
          structures.length > 0 ? (
            <PrimaryButton type="button" onClick={() => setInitModalOpen(true)}>
              <Plus className="w-3.5 h-3.5" />
              <span>Initialize Result Sheet</span>
            </PrimaryButton>
          ) : undefined
        }
      />

      {error && (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-error)]/40 bg-[var(--status-error-bg)] px-4 py-3 text-xs font-medium text-[var(--status-error)]">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/40 bg-[var(--status-success-bg)] px-4 py-3 text-xs font-medium text-[var(--status-success)]">
          {notice}
        </div>
      )}

      {/* Stitch 5-Metric Row */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
        <KpiCard
          label="Total Sheets"
          value={sheets.length}
          icon={<Calculator className="w-4 h-4" />}
        />
        <KpiCard
          label="Draft / Entry"
          value={draftCount}
          icon={<Clock className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Awaiting Review"
          value={reviewCount}
          icon={<FileCheck2 className="w-4 h-4" />}
          tone={reviewCount > 0 ? "warning" : "default"}
        />
        <KpiCard
          label="Published"
          value={publishedCount}
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Reopened"
          value={reopenedCount}
          icon={<RotateCcw className="w-4 h-4" />}
          tone={reopenedCount > 0 ? "warning" : "default"}
        />
      </section>

      {loading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading result sheets...</p>
      ) : sheets.length === 0 ? (
        <EmptyState
          icon={<Calculator className="w-5 h-5" />}
          title="No result sheets initialized yet"
          description="Activate an assessment structure, then initialize a term result sheet for score entry."
          action={
            structures.length > 0 ? (
              <PrimaryButton type="button" onClick={() => setInitModalOpen(true)}>
                Initialize First Result Sheet
              </PrimaryButton>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <SectionCard
            title={`Result Sheets (${visibleSheets.length})`}
            noPadding
            actions={
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] font-medium"
              >
                <option value="ALL">All</option>
                <option value="DRAFT">Draft</option>
                <option value="SUBMITTED">Submitted</option>
                <option value="CLASS_TEACHER_REVIEWED">CT Reviewed</option>
                <option value="PUBLISHED">Published</option>
                <option value="REOPENED_FOR_CORRECTION">Reopened</option>
              </select>
            }
          >
            <div className="divide-y divide-[var(--border-subtle)] max-h-[540px] overflow-y-auto">
              {visibleSheets.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void selectSheet(s.id)}
                  className={`w-full text-left px-4 py-3 transition-colors ${
                    selected?.id === s.id
                      ? "bg-[var(--bg-surface-container)] border-l-2 border-l-[var(--brand-primary)]"
                      : "hover:bg-[var(--bg-surface-container)]/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold">
                      {s.classSubject.schoolClass.name} · {s.classSubject.subject.code}
                      {s.classArm ? ` (${s.classArm.name})` : ""}
                    </span>
                    <StatusBadge status={s.status}>{s.status}</StatusBadge>
                  </div>
                  <p className="mt-1 text-[11px] font-mono-tabular text-[var(--text-muted)]">
                    {s.academicTerm.name} · {s.resultEntryModeSnapshot} · v{s.currentVersion}
                  </p>
                </button>
              ))}
            </div>
          </SectionCard>

          <SectionCard
            title={
              selected ? (
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">
                    Sheet Inspector · v{selected.currentVersion}
                  </span>
                  <StatusBadge status={selected.status} dot>
                    {selected.status}
                  </StatusBadge>
                </div>
              ) : (
                "Sheet Inspector"
              )
            }
            description={
              selected
                ? `${selected.studentSubjectResults.length} enrolled student row(s) · 2dp display with unrounded internal precision`
                : "Select a result sheet to inspect scores and perform workflow transitions."
            }
            className="lg:col-span-2"
            noPadding
            actions={
              selected ? (
                <div className="flex flex-wrap gap-1.5">
                  <SecondaryButton
                    type="button"
                    onClick={() =>
                      void handleAction(
                        `/api/v1/results/sheets/${selected.id}/sync-roster`,
                        {},
                        "Sync Roster",
                      )
                    }
                    className="py-1.5 px-2.5 text-[11px]"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Sync Roster</span>
                  </SecondaryButton>
                  <SecondaryButton
                    type="button"
                    onClick={() =>
                      void handleAction(`/api/v1/results/sheets/${selected.id}/submit`, {}, "Submit")
                    }
                    className="py-1.5 px-2.5 text-[11px]"
                  >
                    Submit
                  </SecondaryButton>
                  <SecondaryButton
                    type="button"
                    onClick={() =>
                      void handleAction(
                        `/api/v1/results/sheets/${selected.id}/class-teacher-review`,
                        { decision: "APPROVED" },
                        "Class Teacher Approve",
                      )
                    }
                    className="py-1.5 px-2.5 text-[11px]"
                  >
                    CT Approve
                  </SecondaryButton>
                  <PrimaryButton
                    type="button"
                    onClick={() =>
                      void handleAction(
                        `/api/v1/results/sheets/${selected.id}/branch-decision`,
                        { decision: "APPROVED", publishImmediately: true },
                        "Approve & Publish",
                      )
                    }
                    className="py-1.5 px-2.5 text-[11px]"
                  >
                    Approve &amp; Publish
                  </PrimaryButton>
                  <SecondaryButton
                    type="button"
                    onClick={() => setReopenModalOpen(true)}
                    className="py-1.5 px-2.5 text-[11px]"
                  >
                    Reopen
                  </SecondaryButton>
                </div>
              ) : undefined
            }
          >
            {selected ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="px-4 py-3">Student</th>
                      {selected.assessmentStructure.components.map((c) => (
                        <th key={c.id} className="px-4 py-3 text-right">
                          {c.code} ({c.maxScore})
                        </th>
                      ))}
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3 text-right">% (2dp)</th>
                      <th className="px-4 py-3">Grade</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {selected.studentSubjectResults.map((r) => (
                      <tr key={r.id} className="hover:bg-[var(--bg-surface-container)]/40">
                        <td className="px-4 py-3">
                          <p className="font-semibold">
                            {r.studentEnrollment.student.lastName},{" "}
                            {r.studentEnrollment.student.firstName}
                          </p>
                          <p className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                            {r.studentEnrollment.student.admissionNumber}
                          </p>
                        </td>
                        {selected.assessmentStructure.components.map((comp) => {
                          const cell = r.assessmentScores.find(
                            (sc) => sc.assessmentComponentId === comp.id,
                          );
                          return (
                            <td
                              key={comp.id}
                              className="px-4 py-3 text-right font-mono-tabular text-xs"
                            >
                              {cell?.score ?? (cell?.entryStatus === "MISSING" ? "MISSING" : "—")}
                            </td>
                          );
                        })}
                        <td className="px-4 py-3">
                          <StatusBadge status={r.subjectTermStatus}>{r.subjectTermStatus}</StatusBadge>
                        </td>
                        <td className="px-4 py-3 text-right font-mono-tabular font-semibold">
                          {r.totalScore ?? "—"}
                        </td>
                        <td className="px-4 py-3 text-right font-mono-tabular">
                          {r.percentage !== null ? Number(r.percentage).toFixed(2) : "—"}
                        </td>
                        <td className="px-4 py-3 font-mono-tabular font-bold">
                          {r.gradeLabel ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="p-6 text-sm text-[var(--text-muted)]">
                Select a result sheet on the left to inspect its student scores.
              </div>
            )}
          </SectionCard>
        </div>
      )}

      <ModalDialog
        open={initModalOpen}
        onClose={() => setInitModalOpen(false)}
        title="Initialize Result Sheet"
        subtitle="Creates a versioned term sheet bound to an active assessment structure."
      >
        <form onSubmit={handleInitializeSheet} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Active Assessment Structure</label>
            <select
              required
              value={selectedStructureId}
              onChange={(e) => setSelectedStructureId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              {structures.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.classSubject.schoolClass.name} · {st.classSubject.subject.code} (
                  {st.academicTerm.name})
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setInitModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Initialize Sheet</PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={reopenModalOpen}
        onClose={() => setReopenModalOpen(false)}
        title="Reopen Result Sheet for Correction"
        subtitle="Preserves immutable snapshot history and increments version upon re-publication."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setReopenModalOpen(false);
            if (selected) {
              void handleAction(
                `/api/v1/results/sheets/${selected.id}/reopen`,
                { reason: reopenReason || "Requested correction from console" },
                "Reopen",
              );
              setReopenReason("");
            }
          }}
          className="space-y-4"
        >
          <div className="space-y-1">
            <label className="text-xs font-semibold">Mandatory Audit Reason</label>
            <input
              type="text"
              required
              minLength={5}
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="Explain why this submitted or published sheet is reopening"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setReopenModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Confirm Reopen</PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
