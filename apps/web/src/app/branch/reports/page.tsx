"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  CheckCircle2,
  Download,
  FileText,
  Globe,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Search,
  Trash2,
  XCircle,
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
import { ApiClientError, apiFetch, downloadFileFromUrl } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";
import { BranchReportTemplateStudio } from "@/components/reports/branch-template-studio";

interface ReportCardRow {
  id: string;
  studentEnrollmentId: string;
  academicTermId: string | null;
  academicSessionId?: string | null;
  reportScope: "TERM" | "ANNUAL";
  status: string;
  fileName: string | null;
  academicTerm?: { id: string; name: string } | null;
  academicSession?: { id: string; name: string; status?: string } | null;
  studentEnrollment: {
    student: { admissionNumber: string; firstName: string; lastName: string };
    classPlacements?: Array<{
      schoolClass: { id: string; name: string };
    }>;
  };
}

interface SessionItem {
  id: string;
  name: string;
  status: string;
  terms: Array<{ id: string; name: string; sequenceNumber: number; status: string }>;
}

interface PrincipalCommentRuleRow {
  gradeLabel: string;
  minPercentage: string;
  maxPercentage: string;
  comment: string;
}

interface ActiveGradingScaleDto {
  id: string;
  name: string;
  version: number;
  bands: Array<{
    gradeLabel: string;
    minPercentage: number;
    maxPercentage: number;
    remark?: string | null;
  }>;
}

function starterPrincipalCommentForBand(gradeLabel: string, minPct: number): string {
  const g = gradeLabel.toUpperCase();
  if (g === "A1" || g === "A" || minPct >= 75) {
    return "An excellent result. Keep up the high standard!";
  }
  if (g === "B2" || g === "B3" || g === "B" || minPct >= 65) {
    return "Very good performance. Strive for even greater heights.";
  }
  if (g.startsWith("C") || minPct >= 50) {
    return "A good effort. With more consistency you can achieve distinction.";
  }
  if (g === "D7" || g === "D" || g === "E8" || g === "E" || minPct >= 40) {
    return "Fair result. More dedication and focused study are encouraged next term.";
  }
  return "Performance is below expectation. Needs serious improvement and closer guidance.";
}

interface ClassItem {
  id: string;
  name: string;
}

export default function BranchReportsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [cards, setCards] = useState<ReportCardRow[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [portalEnabled, setPortalEnabled] = useState(false);

  const [search, setSearch] = useState("");
  const [sessionFilter, setSessionFilter] = useState("ALL");
  const [termFilter, setTermFilter] = useState("ALL");
  const [scopeFilter, setScopeFilter] = useState<"ALL" | "TERM" | "ANNUAL">("ALL");
  const [classFilter, setClassFilter] = useState("ALL");

  const [noteTarget, setNoteTarget] = useState<ReportCardRow | null>(null);
  const [noteBody, setNoteBody] = useState("");
  const [loadingNote, setLoadingNote] = useState(false);

  const [commentRules, setCommentRules] = useState<PrincipalCommentRuleRow[]>([]);
  const [savedRulesJson, setSavedRulesJson] = useState("[]");
  const [activeGradingScale, setActiveGradingScale] = useState<ActiveGradingScaleDto | null>(null);
  const [savingRules, setSavingRules] = useState(false);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const { setError, setNotice } = useFeedback();

  const handleOpenBranchNote = async (card: ReportCardRow) => {
    if (!card.academicTermId) {
      setError("Notes can only be attached to a specific academic term report card.");
      return;
    }
    setNoteTarget(card);
    setNoteBody("");
    setLoadingNote(true);
    try {
      const res = await apiFetch<{ comments: Array<{ commentType: string; body: string }> }>(
        `/api/v1/reports/comments?academicTermId=${encodeURIComponent(card.academicTermId)}&studentEnrollmentId=${encodeURIComponent(card.studentEnrollmentId)}`,
      );
      const existing = res.comments.find((c) => c.commentType === "BRANCH_HEAD");
      setNoteBody(existing?.body ?? "");
    } catch {
      // ignore initial error
    } finally {
      setLoadingNote(false);
    }
  };

  const handleSaveBranchNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!noteTarget?.academicTermId || !noteBody.trim()) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/reports/comments", {
        method: "PUT",
        body: JSON.stringify({
          studentEnrollmentId: noteTarget.studentEnrollmentId,
          academicTermId: noteTarget.academicTermId,
          commentType: "BRANCH_HEAD",
          body: noteBody.trim(),
        }),
      });
      setNotice(
        `Saved Branch Manager / Principal note for ${noteTarget.studentEnrollment.student.lastName} ${noteTarget.studentEnrollment.student.firstName}.`,
      );
      setNoteTarget(null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save branch note");
    } finally {
      setSubmitting(false);
    }
  };

  const refreshData = useCallback(async (acct?: AuthAccountDto | null) => {
    const canManagePortal = Boolean(acct?.permissions.includes("portal.manage"));
    const [cRes, clRes, sesRes, rulesRes, psRes] = await Promise.all([
      apiFetch<{ cards: ReportCardRow[] }>("/api/v1/reports/cards"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{
        rules: Array<{
          gradeLabel?: string | null;
          minPercentage: number;
          maxPercentage: number;
          comment: string;
        }>;
        activeGradingScale: ActiveGradingScaleDto | null;
      }>("/api/v1/reports/principal-comment-rules").catch(() => null),
      canManagePortal
        ? apiFetch<{ settings: { portalEnabled: boolean } }>("/api/v1/portal/settings")
        : Promise.resolve(null),
    ]);
    setCards(cRes.cards);
    setClasses(clRes.classes);
    setSessions(sesRes.sessions);
    if (rulesRes) {
      const normalized = rulesRes.rules.map((r) => ({
        gradeLabel: r.gradeLabel ?? "",
        minPercentage: String(r.minPercentage),
        maxPercentage: String(r.maxPercentage),
        comment: r.comment,
      }));
      setCommentRules(normalized);
      setSavedRulesJson(JSON.stringify(normalized));
      setActiveGradingScale(rulesRes.activeGradingScale);
    }
    if (psRes) setPortalEnabled(psRes.settings.portalEnabled);
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        try {
          await refreshData(res.account);
        } catch (err) {
          if (active) {
            setError(err instanceof ApiClientError ? err.message : "Failed to load report cards");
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
  }, [router, refreshData, setError]);

  const handleTogglePortal = async () => {
    setError(null);
    try {
      const next = !portalEnabled;
      await apiFetch("/api/v1/portal/settings", {
        method: "PUT",
        body: JSON.stringify({ portalEnabled: next }),
      });
      setPortalEnabled(next);
      setNotice(`Student Portal is now ${next ? "OPEN" : "CLOSED"}.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update portal settings");
    }
  };

  const handleDownloadCard = async (cardId: string) => {
    setError(null);
    try {
      const res = await apiFetch<{ downloadPath?: string; downloadUrl?: string; fileName?: string }>(
        `/api/v1/reports/cards/${cardId}/download-url`,
      );
      const targetUrl = res.downloadPath ?? res.downloadUrl;
      if (!targetUrl) {
        throw new Error("Download URL missing from server response");
      }
      await downloadFileFromUrl(targetUrl, res.fileName ?? `report-card-${cardId}.pdf`);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to download report card PDF",
      );
    }
  };

  const publishedCards = cards.filter((c) => c.status === "PUBLISHED").length;
  const revokedOrSuperseded = cards.filter(
    (c) => c.status === "REVOKED" || c.status === "SUPERSEDED",
  ).length;
  const canManagePortal = Boolean(account?.permissions.includes("portal.manage"));
  const canManageCommentRules = Boolean(
    account?.permissions.includes("reports.comments.manage") ||
      account?.permissions.includes("reports.generate") ||
      account?.permissions.includes("reports.publish") ||
      account?.permissions.includes("branch_settings.manage") ||
      account?.permissions.includes("platform.organizations.manage"),
  );
  const isRulesDirty = JSON.stringify(commentRules) !== savedRulesJson;
  const areRulesValid = commentRules.every((r) => {
    const min = Number(r.minPercentage);
    const max = Number(r.maxPercentage);
    return (
      r.comment.trim().length > 0 &&
      Number.isFinite(min) &&
      Number.isFinite(max) &&
      min >= 0 &&
      max <= 100 &&
      min <= max
    );
  });

  const handleSyncRulesFromScale = () => {
    if (!activeGradingScale || activeGradingScale.bands.length === 0) return;
    const synced: PrincipalCommentRuleRow[] = activeGradingScale.bands.map((band) => {
      const existing = commentRules.find(
        (r) =>
          (r.gradeLabel.trim().toUpperCase() &&
            r.gradeLabel.trim().toUpperCase() === band.gradeLabel.trim().toUpperCase()) ||
          (Number(r.minPercentage) === band.minPercentage &&
            Number(r.maxPercentage) === band.maxPercentage),
      );
      return {
        gradeLabel: band.gradeLabel,
        minPercentage: String(band.minPercentage),
        maxPercentage: String(band.maxPercentage),
        comment:
          existing?.comment.trim() ||
          starterPrincipalCommentForBand(band.gradeLabel, band.minPercentage),
      };
    });
    setCommentRules(synced);
    setNotice(
      `Loaded ${synced.length} band(s) from ${activeGradingScale.name}. Customize remarks and click Save Comment Rules.`,
    );
  };

  const handleSaveCommentRules = async (e: FormEvent) => {
    e.preventDefault();
    if (!areRulesValid) return;
    setSavingRules(true);
    setError(null);
    setNotice(null);
    try {
      const payload = commentRules.map((r) => ({
        gradeLabel: r.gradeLabel.trim() || null,
        minPercentage: Number(r.minPercentage),
        maxPercentage: Number(r.maxPercentage),
        comment: r.comment.trim(),
      }));
      const res = await apiFetch<{
        rules: Array<{
          gradeLabel?: string | null;
          minPercentage: number;
          maxPercentage: number;
          comment: string;
        }>;
      }>("/api/v1/reports/principal-comment-rules", {
        method: "PUT",
        body: JSON.stringify({ rules: payload }),
      });
      const normalized = res.rules.map((r) => ({
        gradeLabel: r.gradeLabel ?? "",
        minPercentage: String(r.minPercentage),
        maxPercentage: String(r.maxPercentage),
        comment: r.comment,
      }));
      setCommentRules(normalized);
      setSavedRulesJson(JSON.stringify(normalized));
      setNotice(
        `Saved ${normalized.length} Principal ranged comment rule(s). Applied automatically on report cards without an individual override.`,
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to save Principal comment rules",
      );
    } finally {
      setSavingRules(false);
    }
  };

  const selectedSessionObj =
    sessionFilter === "ALL" ? null : sessions.find((s) => s.id === sessionFilter) ?? null;

  const availableTermOptions = selectedSessionObj
    ? selectedSessionObj.terms.map((t) => ({ id: t.id, label: t.name }))
    : sessions.flatMap((s) =>
        s.terms.map((t) => ({ id: t.id, label: `${s.name} · ${t.name}` })),
      );

  const filteredCards = cards.filter((c) => {
    if (c.status === "SUPERSEDED") return false;
    const stu = c.studentEnrollment.student;
    const fullName = `${stu.lastName} ${stu.firstName}`.toLowerCase();
    const matchesSearch =
      !search.trim() ||
      fullName.includes(search.toLowerCase()) ||
      stu.admissionNumber.toLowerCase().includes(search.toLowerCase());
    const cardSessionId = c.academicSession?.id ?? c.academicSessionId ?? "";
    const matchesSession = sessionFilter === "ALL" || cardSessionId === sessionFilter;
    const matchesTerm = termFilter === "ALL" || c.academicTermId === termFilter;
    const matchesScope = scopeFilter === "ALL" || c.reportScope === scopeFilter;
    const cardClassId = c.studentEnrollment.classPlacements?.[0]?.schoolClass.id ?? "";
    const matchesClass = classFilter === "ALL" || cardClassId === classFilter;
    return matchesSearch && matchesSession && matchesTerm && matchesScope && matchesClass;
  });

  const cardsPagination = usePagination(filteredCards, 10);

  return (
    <AppShell activeNav="reports" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Report Cards"]}
        title="Report Cards"
        subtitle="Manage issued student report cards, attach branch notes, customize templates, and control portal release."
        meta={
          canManagePortal ? (
            <StatusBadge status={portalEnabled ? "ACTIVE" : "SUSPENDED"} dot>
              Student Portal: {portalEnabled ? "OPEN" : "CLOSED"}
            </StatusBadge>
          ) : undefined
        }
        actions={
          canManagePortal ? (
            <SecondaryButton type="button" onClick={() => void handleTogglePortal()}>
              <Globe className="w-3.5 h-3.5" />
              <span>{portalEnabled ? "Close Student Portal" : "Open Student Portal"}</span>
            </SecondaryButton>
          ) : undefined
        }
      />

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <KpiCard
          label="Generated Report Cards"
          value={cards.length}
          subtext="Total issued report cards"
          icon={<FileText className="w-4 h-4" />}
        />
        <KpiCard
          label="Published PDFs"
          value={publishedCards}
          subtext="Visible on Student Portal"
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Revoked / Superseded"
          value={revokedOrSuperseded}
          subtext="Replaced or withdrawn"
          icon={<XCircle className="w-4 h-4" />}
        />
        <KpiCard
          label="Student Portal Gate"
          value={portalEnabled ? "OPEN" : "CLOSED"}
          subtext="Manage student logins in Students"
          icon={<Globe className="w-4 h-4" />}
          tone={portalEnabled ? "success" : "warning"}
        />
      </section>

      {loading ? (
        <InlineLoadingState label="Loading report cards..." />
      ) : (
        <div className="space-y-6">
          <SectionCard
            title={`Issued Report Cards (${filteredCards.length})`}
            noPadding
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-56">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search student or admission #..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                  />
                </div>
                {sessions.length > 0 && (
                  <select
                    aria-label="Filter by session"
                    value={sessionFilter}
                    onChange={(e) => {
                      setSessionFilter(e.target.value);
                      setTermFilter("ALL");
                    }}
                    className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                  >
                    <option value="ALL">Session: All</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.status})
                      </option>
                    ))}
                  </select>
                )}
                {availableTermOptions.length > 0 && (
                  <select
                    aria-label="Filter by term"
                    value={termFilter}
                    onChange={(e) => setTermFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                  >
                    <option value="ALL">Term: All</option>
                    {availableTermOptions.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  value={scopeFilter}
                  onChange={(e) => setScopeFilter(e.target.value as "ALL" | "TERM" | "ANNUAL")}
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                >
                  <option value="ALL">Scope: All</option>
                  <option value="TERM">Term</option>
                  <option value="ANNUAL">Annual</option>
                </select>
                <select
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                >
                  <option value="ALL">Class: All</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            }
          >
            {filteredCards.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<FileText className="w-5 h-5" />}
                  title="No matching report cards"
                  description="Issued student report cards appear here once subject results are published or released."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="px-5 py-3">Student</th>
                      <th className="px-5 py-3">Class</th>
                      <th className="px-5 py-3">Period</th>
                      <th className="px-5 py-3">Scope</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {cardsPagination.paginatedItems.map((c) => {
                      const className =
                        c.studentEnrollment.classPlacements?.[0]?.schoolClass.name ?? "—";
                      const periodLabel =
                        c.reportScope === "TERM"
                          ? `${c.academicSession?.name ? `${c.academicSession.name} · ` : ""}${c.academicTerm?.name ?? "—"}`
                          : (c.academicSession?.name ?? "—");
                      return (
                        <tr key={c.id} className="hover:bg-[var(--bg-surface-container)]/50">
                          <td className="px-5 py-3.5 font-semibold">
                            {c.studentEnrollment.student.lastName}{" "}
                            {c.studentEnrollment.student.firstName}
                            <span className="ml-2 text-xs font-mono-tabular font-normal text-[var(--text-muted)]">
                              {c.studentEnrollment.student.admissionNumber}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-xs">{className}</td>
                          <td className="px-5 py-3.5 text-xs text-[var(--text-muted)]">
                            {periodLabel}
                          </td>
                          <td className="px-5 py-3.5 font-mono-tabular text-xs">{c.reportScope}</td>
                          <td className="px-5 py-3.5">
                            <StatusBadge status={c.status} dot>
                              {c.status}
                            </StatusBadge>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {c.reportScope === "TERM" && c.academicTermId && (
                                <SecondaryButton
                                  type="button"
                                  onClick={() => void handleOpenBranchNote(c)}
                                  className="py-1 px-2.5 text-[11px]"
                                >
                                  <MessageSquare className="w-3 h-3" />
                                  <span>Note</span>
                                </SecondaryButton>
                              )}
                              <SecondaryButton
                                type="button"
                                onClick={() => void handleDownloadCard(c.id)}
                                className="py-1 px-2.5 text-[11px]"
                              >
                                <Download className="w-3 h-3" />
                                <span>PDF</span>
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
            <TablePagination
              page={cardsPagination.page}
              pageSize={cardsPagination.pageSize}
              totalItems={cardsPagination.totalItems}
              totalPages={cardsPagination.totalPages}
              startItem={cardsPagination.startItem}
              endItem={cardsPagination.endItem}
              onPageChange={cardsPagination.setPage}
              onPageSizeChange={cardsPagination.setPageSize}
            />
          </SectionCard>

          <SectionCard
            title="Principal Comment Rules (Grading-Aligned)"
            description="Automatically apply Principal / Head of School remarks based on each student's overall average. Any manual student Note overrides these defaults."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                {activeGradingScale ? (
                  <StatusBadge status="ACTIVE" dot>
                    Scale: {activeGradingScale.name}
                  </StatusBadge>
                ) : (
                  <StatusBadge tone="warning">No Active Grading Scale</StatusBadge>
                )}
                {canManageCommentRules && activeGradingScale && (
                  <SecondaryButton
                    type="button"
                    disabled={savingRules}
                    onClick={handleSyncRulesFromScale}
                    className="py-1.5 px-2.5 text-xs"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Sync from Grading Scale</span>
                  </SecondaryButton>
                )}
                {canManageCommentRules && (
                  <SecondaryButton
                    type="button"
                    disabled={savingRules || commentRules.length >= 30}
                    onClick={() =>
                      setCommentRules((prev) => [
                        ...prev,
                        { gradeLabel: "", minPercentage: "0", maxPercentage: "100", comment: "" },
                      ])
                    }
                    className="py-1.5 px-2.5 text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Range</span>
                  </SecondaryButton>
                )}
              </div>
            }
          >
            <form onSubmit={handleSaveCommentRules} className="space-y-4 text-xs">
              {commentRules.length === 0 ? (
                <div className="p-4 rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-center space-y-2">
                  <p className="font-semibold text-sm">No ranged Principal comments configured yet</p>
                  <p className="text-[var(--text-muted)] max-w-xl mx-auto">
                    {activeGradingScale
                      ? `Click "Sync from Grading Scale" to load bands from ${activeGradingScale.name}, or add custom score ranges so every report card automatically displays the appropriate remark.`
                      : "Activate a Grading Scale under Scales & Assessments or add custom percentage ranges below."}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="hidden md:grid md:grid-cols-12 gap-2.5 px-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <span className="col-span-2">Grade Label</span>
                    <span className="col-span-1">Min %</span>
                    <span className="col-span-1">Max %</span>
                    <span className="col-span-7">Principal / Head of School Remark</span>
                    <span className="col-span-1 text-right">Remove</span>
                  </div>
                  {commentRules.map((rule, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center p-2.5 md:p-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] md:border-0 bg-[var(--bg-canvas)] md:bg-transparent"
                    >
                      <div className="md:col-span-2">
                        <input
                          type="text"
                          maxLength={20}
                          disabled={!canManageCommentRules}
                          aria-label={`Grade label row ${idx + 1}`}
                          value={rule.gradeLabel}
                          onChange={(e) =>
                            setCommentRules((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, gradeLabel: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="e.g. A1"
                          className="w-full px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono-tabular font-semibold"
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2 md:contents">
                        <div className="md:col-span-1">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max="100"
                            required
                            disabled={!canManageCommentRules}
                            aria-label={`Min percentage row ${idx + 1}`}
                            value={rule.minPercentage}
                            onChange={(e) =>
                              setCommentRules((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, minPercentage: e.target.value } : item,
                                ),
                              )
                            }
                            className="w-full px-2 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono-tabular"
                          />
                        </div>
                        <div className="md:col-span-1">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            max="100"
                            required
                            disabled={!canManageCommentRules}
                            aria-label={`Max percentage row ${idx + 1}`}
                            value={rule.maxPercentage}
                            onChange={(e) =>
                              setCommentRules((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, maxPercentage: e.target.value } : item,
                                ),
                              )
                            }
                            className="w-full px-2 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono-tabular"
                          />
                        </div>
                      </div>
                      <div className="md:col-span-7">
                        <input
                          type="text"
                          required
                          maxLength={1000}
                          disabled={!canManageCommentRules}
                          aria-label={`Principal remark row ${idx + 1}`}
                          value={rule.comment}
                          onChange={(e) =>
                            setCommentRules((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, comment: e.target.value } : item,
                              ),
                            )
                          }
                          placeholder="e.g. Very excellent result, keep it up!"
                          className="w-full px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                        />
                      </div>
                      <div className="md:col-span-1 flex justify-end">
                        {canManageCommentRules && (
                          <button
                            type="button"
                            aria-label={`Remove range row ${idx + 1}`}
                            onClick={() =>
                              setCommentRules((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1.5 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--status-error)] hover:bg-[var(--status-error-bg)] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {canManageCommentRules && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                  <span className="text-[11px] text-[var(--text-muted)]">
                    Term, Annual, and Student Portal PDFs resolve this remark automatically whenever
                    no manual per-student Note is saved.
                  </span>
                  <PrimaryButton
                    type="submit"
                    disabled={savingRules || !isRulesDirty || !areRulesValid}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingRules ? "Saving Rules..." : "Save Comment Rules"}</span>
                  </PrimaryButton>
                </div>
              )}
            </form>
          </SectionCard>

          <BranchReportTemplateStudio
            mode="branch"
            branchName={account?.branchName ?? undefined}
            canEdit={
              Boolean(account?.permissions.includes("reports.manage-templates")) ||
              Boolean(account?.permissions.includes("reports.activate-templates"))
            }
          />
        </div>
      )}

      <ModalDialog
        open={Boolean(noteTarget)}
        onClose={() => setNoteTarget(null)}
        title="Principal / Branch Manager Report Note"
        subtitle={
          noteTarget
            ? `${noteTarget.studentEnrollment.student.lastName} ${noteTarget.studentEnrollment.student.firstName} · ${noteTarget.academicTerm?.name ?? ""}`
            : undefined
        }
      >
        <form onSubmit={handleSaveBranchNote} className="space-y-4 text-xs">
          {loadingNote ? (
            <InlineLoadingState label="Loading existing note..." />
          ) : (
            <div className="space-y-1.5">
              <label className="font-semibold block">
                Individual Student Override Remark (Overrides Ranged Rules)
              </label>
              <textarea
                required
                rows={4}
                maxLength={1000}
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder="e.g. Commendable academic effort and good conduct this term."
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setNoteTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={submitting || loadingNote || !noteBody.trim()}>
              {submitting ? "Saving..." : "Save Principal Note"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
