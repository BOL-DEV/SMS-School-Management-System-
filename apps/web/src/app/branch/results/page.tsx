"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { computeCompetitionPositions } from "@bolxolve/utils";
import {
  Calculator,
  CheckCircle2,
  Clock,
  FileCheck2,
  RefreshCw,
  Search,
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
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

interface SheetSummary {
  id: string;
  status: string;
  resultEntryModeSnapshot: string;
  approvalModeSnapshot: string;
  currentVersion: number;
  teacherName?: string | null;
  classSubject: { schoolClass: { name: string }; subject: { name: string; code: string } };
  academicTerm: {
    id: string;
    name: string;
    status?: string;
    academicSession?: { id: string; name: string; status: string };
  };
}

interface SheetDetail {
  id: string;
  status: string;
  currentVersion: number;
  teacherName?: string | null;
  resultEntryModeSnapshot?: string;
  approvalModeSnapshot?: string;
  classSubject?: { schoolClass: { name: string }; subject: { name: string; code: string } };
  academicTerm?: {
    id: string;
    name: string;
    status?: string;
    academicSession?: { id: string; name: string; status: string };
  };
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

const EDITABLE_STATUSES = new Set(["DRAFT", "RETURNED_FOR_CORRECTION", "REOPENED"]);

function statusLabel(status: string): string {
  switch (status) {
    case "DRAFT":
      return "Draft";
    case "UNDER_BRANCH_REVIEW":
      return "Awaiting Approval";
    case "RETURNED_FOR_CORRECTION":
      return "Returned";
    case "APPROVED":
      return "Approved";
    case "PUBLISHED":
      return "Published";
    case "REOPENED":
      return "Edited";
    default:
      return status;
  }
}

export default function ResultsConsolePage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [sheets, setSheets] = useState<SheetSummary[]>([]);
  const [selected, setSelected] = useState<SheetDetail | null>(null);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sessionFilter, setSessionFilter] = useState("ALL");
  const [termFilter, setTermFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [returnNote, setReturnNote] = useState("");
  const [returnModalOpen, setReturnModalOpen] = useState(false);

  const [loading, setLoading] = useState(true);
  const initializedTermRef = useRef(false);
  const { setError, setNotice } = useFeedback();

  const loadSheets = useCallback(async () => {
    const res = await apiFetch<{ sheets: SheetSummary[] }>("/api/v1/results/sheets");
    setSheets(res.sheets);
    const activeTermSheet = res.sheets.find((s) => s.academicTerm.status === "ACTIVE");
    if (!initializedTermRef.current) {
      initializedTermRef.current = true;
      if (activeTermSheet) {
        if (activeTermSheet.academicTerm.academicSession?.id) {
          setSessionFilter(activeTermSheet.academicTerm.academicSession.id);
        }
        setTermFilter(activeTermSheet.academicTerm.id);
      }
    }
    const defaultSheet = activeTermSheet ?? res.sheets[0];
    if (defaultSheet && !selected) {
      const detail = await apiFetch<{ sheet: SheetDetail }>(
        `/api/v1/results/sheets/${defaultSheet.id}`,
      );
      setSelected(detail.sheet);
    }
  }, [selected]);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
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

  const uniqueSessions = Array.from(
    new Map(
      sheets
        .filter((s) => s.academicTerm.academicSession)
        .map((s) => [
          s.academicTerm.academicSession!.id,
          s.academicTerm.academicSession!,
        ]),
    ).values(),
  );

  const sessionScopedSheets = sheets.filter(
    (s) =>
      sessionFilter === "ALL" ||
      s.academicTerm.academicSession?.id === sessionFilter,
  );

  const draftCount = sessionScopedSheets.filter(
    (s) => s.status === "DRAFT" || s.status === "RETURNED_FOR_CORRECTION",
  ).length;
  const branchApprovalCount = sessionScopedSheets.filter(
    (s) => s.status === "UNDER_BRANCH_REVIEW",
  ).length;
  const publishedCount = sessionScopedSheets.filter((s) => s.status === "PUBLISHED").length;

  const canApproveResults = Boolean(
    account?.permissions.includes("results.approve") ||
      account?.permissions.includes("platform.organizations.manage"),
  );
  const canPublishResults = Boolean(
    account?.permissions.includes("results.publish") ||
      account?.permissions.includes("platform.organizations.manage"),
  );
  const canSyncRoster = Boolean(
    account?.permissions.includes("results.sync_roster") ||
      account?.permissions.includes("results.approve") ||
      account?.permissions.includes("platform.organizations.manage"),
  );

  const uniqueTerms = Array.from(
    new Map(
      sessionScopedSheets.map((s) => [
        s.academicTerm.id,
        s.academicTerm.academicSession
          ? `${s.academicTerm.academicSession.name} · ${s.academicTerm.name}`
          : s.academicTerm.name,
      ]),
    ).entries(),
  );

  const visibleSheets = sessionScopedSheets.filter((s) => {
    const matchesStatus = statusFilter === "ALL" || s.status === statusFilter;
    const matchesTerm = termFilter === "ALL" || s.academicTerm.id === termFilter;
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      s.classSubject.schoolClass.name.toLowerCase().includes(q) ||
      s.classSubject.subject.name.toLowerCase().includes(q) ||
      s.classSubject.subject.code.toLowerCase().includes(q) ||
      (s.teacherName ?? "").toLowerCase().includes(q);
    return matchesStatus && matchesTerm && matchesSearch;
  });

  const sheetsPagination = usePagination(visibleSheets, 10);

  return (
    <AppShell activeNav="results" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Results Console"]}
        title="Results Monitoring & Publication"
        subtitle="Monitor subject score submissions, verify scores, and publish official results."
      />

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Sheets"
          value={sessionScopedSheets.length}
          subtext={
            sessionFilter === "ALL"
              ? "Across all sessions"
              : uniqueSessions.find((s) => s.id === sessionFilter)?.name ?? "Selected session"
          }
          icon={<Calculator className="w-4 h-4" />}
        />
        <KpiCard
          label="Waiting for Entry"
          value={draftCount}
          subtext="In draft or returned"
          icon={<Clock className="w-4 h-4" />}
          tone="warning"
        />
        <KpiCard
          label="Awaiting Approval"
          value={branchApprovalCount}
          subtext="Submitted for branch review"
          icon={<FileCheck2 className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Published"
          value={publishedCount}
          subtext="Official & published"
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="success"
        />
      </section>

      {loading ? (
        <InlineLoadingState label="Loading result sheets..." />
      ) : sheets.length === 0 ? (
        <EmptyState
          icon={<Calculator className="w-5 h-5" />}
          title="No result sheets open yet"
          description="Apply your Branch Assessment Standard under Scales & Assessments to open term sheets automatically, or teachers can open their subject sheet directly from Teacher Workspace."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <SectionCard
            title={`Result Sheets (${visibleSheets.length})`}
            noPadding
            actions={
              <div className="flex flex-wrap items-center gap-1.5">
                {uniqueSessions.length > 0 && (
                  <select
                    aria-label="Filter by session"
                    value={sessionFilter}
                    onChange={(e) => {
                      setSessionFilter(e.target.value);
                      setTermFilter("ALL");
                    }}
                    className="px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] font-medium"
                  >
                    <option value="ALL">Session: All</option>
                    {uniqueSessions.map((ses) => (
                      <option key={ses.id} value={ses.id}>
                        {ses.name} ({ses.status})
                      </option>
                    ))}
                  </select>
                )}
                {uniqueTerms.length > 1 && (
                  <select
                    aria-label="Filter by term"
                    value={termFilter}
                    onChange={(e) => setTermFilter(e.target.value)}
                    className="px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] font-medium"
                  >
                    <option value="ALL">Term: All</option>
                    {uniqueTerms.map(([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[11px] font-medium"
                >
                  <option value="ALL">Status: All</option>
                  <option value="UNDER_BRANCH_REVIEW">Awaiting Approval</option>
                  <option value="DRAFT">Draft</option>
                  <option value="RETURNED_FOR_CORRECTION">Returned</option>
                  <option value="PUBLISHED">Published</option>
                </select>
              </div>
            }
          >
            <div className="p-3 border-b border-[var(--border-subtle)]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter class, subject, or teacher..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                />
              </div>
            </div>
            <div className="divide-y divide-[var(--border-subtle)]">
              {sheetsPagination.paginatedItems.map((s) => (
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
                      {s.classSubject.schoolClass.name} · {s.classSubject.subject.name}
                    </span>
                    <StatusBadge status={s.status}>{statusLabel(s.status)}</StatusBadge>
                  </div>
                  <p className="mt-1 text-[11px] font-mono-tabular text-[var(--text-muted)]">
                    {s.academicTerm.academicSession
                      ? `${s.academicTerm.academicSession.name} · `
                      : ""}
                    {s.academicTerm.name} · {s.teacherName ?? "Unassigned"}
                  </p>
                </button>
              ))}
            </div>
            <TablePagination
              page={sheetsPagination.page}
              pageSize={sheetsPagination.pageSize}
              totalItems={sheetsPagination.totalItems}
              totalPages={sheetsPagination.totalPages}
              startItem={sheetsPagination.startItem}
              endItem={sheetsPagination.endItem}
              onPageChange={sheetsPagination.setPage}
              onPageSizeChange={sheetsPagination.setPageSize}
            />
          </SectionCard>

          <SectionCard
            title={
              selected ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">
                    {selected.classSubject
                      ? `${selected.classSubject.schoolClass.name} · ${selected.classSubject.subject.name}`
                      : "Result Sheet"}
                  </span>
                  <StatusBadge status={selected.status} dot>
                    {statusLabel(selected.status)}
                  </StatusBadge>
                </div>
              ) : (
                "Result Sheet Inspector"
              )
            }
            description={
              selected
                ? `${selected.academicTerm?.name ?? ""} · Teacher: ${selected.teacherName ?? "Unassigned"} · ${selected.studentSubjectResults.length} student row(s)`
                : "Select a result sheet on the left to inspect scores and approve or publish."
            }
            className="lg:col-span-2"
            noPadding
            actions={
              selected ? (
                <div className="flex flex-wrap gap-1.5">
                  {canSyncRoster && EDITABLE_STATUSES.has(selected.status) && (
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
                  )}
                  {canApproveResults && selected.status === "UNDER_BRANCH_REVIEW" && (
                    <>
                      <SecondaryButton
                        type="button"
                        onClick={() => {
                          setReturnNote("");
                          setReturnModalOpen(true);
                        }}
                        className="py-1.5 px-2.5 text-[11px]"
                      >
                        Return for Correction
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
                    </>
                  )}
                  {canPublishResults && selected.status === "APPROVED" && (
                    <PrimaryButton
                      type="button"
                      onClick={() =>
                        void handleAction(
                          `/api/v1/results/sheets/${selected.id}/publish`,
                          {},
                          "Publish Results",
                        )
                      }
                      className="py-1.5 px-2.5 text-[11px]"
                    >
                      Publish Results
                    </PrimaryButton>
                  )}
                </div>
              ) : undefined
            }
          >
            {selected ? (
              <div>
                {EDITABLE_STATUSES.has(selected.status) && (
                  <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 text-xs text-[var(--text-muted)]">
                    Awaiting teacher score entry and submission from the Teacher Workspace before publication or Branch approval.
                  </div>
                )}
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
                        <th className="px-4 py-3">Grade</th>
                        <th className="px-4 py-3 text-right">Subject Pos</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {(() => {
                        const subjectPositions = computeCompetitionPositions(
                          selected.studentSubjectResults.flatMap((row) =>
                            row.percentage !== null
                              ? [{ key: row.id, score: Number(row.percentage) }]
                              : row.totalScore !== null
                                ? [{ key: row.id, score: Number(row.totalScore) }]
                                : [],
                          ),
                        );
                        return selected.studentSubjectResults.map((r) => (
                        <tr key={r.id} className="hover:bg-[var(--bg-surface-container)]/40">
                          <td className="px-4 py-3">
                            <p className="font-semibold">
                              {r.studentEnrollment.student.firstName}{" "}
                              {r.studentEnrollment.student.lastName}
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
                                {cell?.score ?? cell?.entryStatus ?? "—"}
                              </td>
                            );
                          })}
                          <td className="px-4 py-3">
                            <StatusBadge status={r.subjectTermStatus}>
                              {r.subjectTermStatus}
                            </StatusBadge>
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular font-semibold">
                            {r.totalScore ?? "—"}
                          </td>
                          <td className="px-4 py-3 font-mono-tabular font-bold">
                            {r.gradeLabel ?? "—"}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular text-xs font-semibold">
                            {subjectPositions.get(r.id)?.ordinal ?? "—"}
                          </td>
                        </tr>
                        ));
                      })()}
                    </tbody>
                  </table>
                </div>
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
        open={returnModalOpen}
        onClose={() => setReturnModalOpen(false)}
        title="Return Result Sheet for Correction"
        subtitle="Sends the sheet back to the responsible teacher with your review note."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setReturnModalOpen(false);
            if (selected) {
              void handleAction(
                `/api/v1/results/sheets/${selected.id}/branch-decision`,
                {
                  decision: "RETURNED_FOR_CORRECTION",
                  publishImmediately: false,
                  reviewNote: returnNote.trim() || "Returned from Branch Results Console",
                },
                "Return for Correction",
              );
              setReturnNote("");
            }
          }}
          className="space-y-4"
        >
          <div className="space-y-1">
            <label className="text-xs font-semibold">Review Note (Optional)</label>
            <input
              type="text"
              value={returnNote}
              onChange={(e) => setReturnNote(e.target.value)}
              placeholder="Explain what needs correction before publication"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setReturnModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Return Sheet</PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
