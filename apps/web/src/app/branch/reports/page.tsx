"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  Ban,
  CheckCircle2,
  Download,
  FileText,
  Globe,
  MessageSquare,
  Search,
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
  reportScope: "TERM" | "ANNUAL";
  versionNumber: number;
  status: string;
  fileName: string | null;
  academicTerm?: { id: string; name: string } | null;
  academicSession?: { id: string; name: string } | null;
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
  terms: Array<{ id: string; name: string; status: string }>;
}

interface ClassItem {
  id: string;
  name: string;
}

export default function BranchReportsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [cards, setCards] = useState<ReportCardRow[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [portalEnabled, setPortalEnabled] = useState(false);

  const [scope, setScope] = useState<"TERM" | "ANNUAL">("TERM");
  const [sessionId, setSessionId] = useState("");
  const [termId, setTermId] = useState("");
  const [classId, setClassId] = useState("");

  const [search, setSearch] = useState("");
  const [scopeFilter, setScopeFilter] = useState<"ALL" | "TERM" | "ANNUAL">("ALL");
  const [classFilter, setClassFilter] = useState("ALL");

  const [revokeTarget, setRevokeTarget] = useState<ReportCardRow | null>(null);
  const [revokeReason, setRevokeReason] = useState("");
  const [noteTarget, setNoteTarget] = useState<ReportCardRow | null>(null);
  const [noteBody, setNoteBody] = useState("");
  const [loadingNote, setLoadingNote] = useState(false);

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
    const [cRes, sRes, clRes, psRes] = await Promise.all([
      apiFetch<{ cards: ReportCardRow[] }>("/api/v1/reports/cards"),
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
      canManagePortal
        ? apiFetch<{ settings: { portalEnabled: boolean } }>("/api/v1/portal/settings")
        : Promise.resolve(null),
    ]);
    setCards(cRes.cards);
    setSessions(sRes.sessions);
    setClasses(clRes.classes);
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

  const handleGenerateBatch = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ cards: ReportCardRow[] }>("/api/v1/reports/batches", {
        method: "POST",
        body: JSON.stringify({
          reportScope: scope,
          ...(scope === "TERM" ? { academicTermId: termId, allowPartial: true } : { academicSessionId: sessionId }),
          schoolClassId: classId,
          autoPublish: true,
        }),
      });
      setNotice(`Generated and published ${res.cards.length} report card PDF(s).`);
      await refreshData(account);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Batch generation blocked");
    } finally {
      setSubmitting(false);
    }
  };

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

  const handleRevokeCard = async (e: FormEvent) => {
    e.preventDefault();
    if (!revokeTarget) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/reports/cards/${revokeTarget.id}/revoke`, {
        method: "POST",
        body: JSON.stringify({ reason: revokeReason.trim() }),
      });
      setNotice(
        `Revoked ${revokeTarget.studentEnrollment.student.lastName} ${revokeTarget.studentEnrollment.student.firstName}'s report card.`,
      );
      setRevokeTarget(null);
      setRevokeReason("");
      await refreshData(account);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to revoke report card");
    } finally {
      setSubmitting(false);
    }
  };

  const allTerms = sessions.flatMap((s) =>
    s.terms.map((t) => ({ id: t.id, label: `${s.name} · ${t.name}` })),
  );
  const publishedCards = cards.filter((c) => c.status === "PUBLISHED").length;
  const revokedOrSuperseded = cards.filter(
    (c) => c.status === "REVOKED" || c.status === "SUPERSEDED",
  ).length;
  const canRevoke = Boolean(account?.permissions.includes("reports.revoke"));
  const canManagePortal = Boolean(account?.permissions.includes("portal.manage"));
  const canGenerateReports = Boolean(account?.permissions.includes("reports.generate"));

  const filteredCards = cards.filter((c) => {
    if (c.status === "SUPERSEDED") return false;
    const stu = c.studentEnrollment.student;
    const fullName = `${stu.lastName} ${stu.firstName}`.toLowerCase();
    const matchesSearch =
      !search.trim() ||
      fullName.includes(search.toLowerCase()) ||
      stu.admissionNumber.toLowerCase().includes(search.toLowerCase());
    const matchesScope = scopeFilter === "ALL" || c.reportScope === scopeFilter;
    const cardClassId = c.studentEnrollment.classPlacements?.[0]?.schoolClass.id ?? "";
    const matchesClass = classFilter === "ALL" || cardClassId === classFilter;
    return matchesSearch && matchesScope && matchesClass;
  });

  const cardsPagination = usePagination(filteredCards, 10);

  return (
    <AppShell activeNav="reports" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Report Cards"]}
        title="Report Cards"
        subtitle="Generate published term and annual PDF report cards per class and control student portal release."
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

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Generated Report Cards"
          value={cards.length}
          subtext="Total PDF snapshots"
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
          {canGenerateReports && (
            <SectionCard
              title="Release Partial or Annual Report Cards"
              description="Term report cards publish automatically once every offered subject in a class is published. Use this control to release available Term results early or publish Annual PDFs."
            >
            <form
              onSubmit={handleGenerateBatch}
              className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
            >
              <div className="space-y-1">
                <label className="text-xs font-semibold">Report Scope</label>
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as "TERM" | "ANNUAL")}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="TERM">Term Report Card</option>
                  <option value="ANNUAL">Annual Report Card</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">
                  {scope === "TERM" ? "Academic Term" : "Academic Session"}
                </label>
                {scope === "TERM" ? (
                  <select
                    required
                    value={termId}
                    onChange={(e) => setTermId(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    <option value="">Select term...</option>
                    {allTerms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    required
                    value={sessionId}
                    onChange={(e) => setSessionId(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    <option value="">Select session...</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">Class</label>
                <select
                  required
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="">Select class...</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <PrimaryButton
                type="submit"
                disabled={
                  submitting || (scope === "TERM" ? !termId : !sessionId) || !classId
                }
                className="w-full"
              >
                {submitting ? "Generating PDFs..." : "Generate & Publish PDFs"}
              </PrimaryButton>
            </form>
          </SectionCard>
          )}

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
                  description="Publish class subject results first, then generate and publish report card PDFs above."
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
                      <th className="px-5 py-3">Version</th>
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
                          ? (c.academicTerm?.name ?? c.academicSession?.name ?? "—")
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
                          <td className="px-5 py-3.5 font-mono-tabular text-xs">
                            v{c.versionNumber}
                          </td>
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
                              {canRevoke && c.status === "PUBLISHED" && (
                                <SecondaryButton
                                  type="button"
                                  onClick={() => {
                                    setRevokeTarget(c);
                                    setRevokeReason("");
                                  }}
                                  className="py-1 px-2.5 text-[11px]"
                                >
                                  <Ban className="w-3 h-3" />
                                  <span>Revoke</span>
                                </SecondaryButton>
                              )}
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
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        title="Revoke Published Report Card"
        subtitle={
          revokeTarget
            ? `${revokeTarget.studentEnrollment.student.lastName} ${revokeTarget.studentEnrollment.student.firstName}`
            : undefined
        }
      >
        <form onSubmit={handleRevokeCard} className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            Revoking removes this PDF from the Student Portal while keeping a permanent audit trail.
            Re-generate a new batch later to publish an updated version.
          </p>
          <div className="space-y-1">
            <label className="font-semibold block">Reason for Revocation</label>
            <input
              type="text"
              required
              minLength={3}
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
              placeholder="e.g. Result sheet reopened for score correction"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setRevokeTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={submitting || revokeReason.trim().length < 3}>
              {submitting ? "Revoking..." : "Confirm Revoke"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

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
                Principal / Head of School Remark (Appears on Official PDF)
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
