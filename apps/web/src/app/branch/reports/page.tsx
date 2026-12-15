"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { CheckCircle2, Download, FileText, Globe, ShieldCheck, UserPlus } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  KpiCard,
  PageHeader,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";

interface TemplateRow {
  id: string;
  name: string;
  versions: Array<{ id: string; versionNumber: number; status: string }>;
}

interface ReportCardRow {
  id: string;
  reportScope: "TERM" | "ANNUAL";
  versionNumber: number;
  status: string;
  fileName: string | null;
  studentEnrollment: {
    student: { admissionNumber: string; firstName: string; lastName: string };
  };
}

interface SessionItem {
  id: string;
  name: string;
  terms: Array<{ id: string; name: string }>;
}

interface ClassItem {
  id: string;
  name: string;
}

interface StudentItem {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
}

export default function BranchReportsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [templates, setTemplates] = useState<TemplateRow[]>([]);
  const [cards, setCards] = useState<ReportCardRow[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [students, setStudents] = useState<StudentItem[]>([]);
  const [portalEnabled, setPortalEnabled] = useState(false);

  const [tmplName, setTmplName] = useState("Standard Term & Annual Report");
  const [scope, setScope] = useState<"TERM" | "ANNUAL">("TERM");
  const [sessionId, setSessionId] = useState("");
  const [termId, setTermId] = useState("");
  const [classId, setClassId] = useState("");
  const [templateVerId, setTemplateVerId] = useState("");
  const [portalStudentId, setPortalStudentId] = useState("");
  const [portalTempPass, setPortalTempPass] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refreshData = useCallback(async () => {
    const [tRes, cRes, sRes, clRes, stRes, psRes] = await Promise.all([
      apiFetch<{ templates: TemplateRow[] }>("/api/v1/reports/templates"),
      apiFetch<{ cards: ReportCardRow[] }>("/api/v1/reports/cards"),
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
      apiFetch<{ students: StudentItem[] }>("/api/v1/students"),
      apiFetch<{ settings: { portalEnabled: boolean } }>("/api/v1/portal/settings"),
    ]);
    setTemplates(tRes.templates);
    setCards(cRes.cards);
    setSessions(sRes.sessions);
    setClasses(clRes.classes);
    setStudents(stRes.students);
    setPortalEnabled(psRes.settings.portalEnabled);

    const activeVer = tRes.templates.flatMap((t) => t.versions).find((v) => v.status === "ACTIVE");
    if (!templateVerId && activeVer) setTemplateVerId(activeVer.id);
    if (!sessionId && sRes.sessions[0]) setSessionId(sRes.sessions[0].id);
    if (!termId && sRes.sessions[0]?.terms[0]) setTermId(sRes.sessions[0].terms[0].id);
    if (!classId && clRes.classes[0]) setClassId(clRes.classes[0].id);
    if (!portalStudentId && stRes.students[0]) setPortalStudentId(stRes.students[0].id);
  }, [templateVerId, sessionId, termId, classId, portalStudentId]);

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
        await refreshData();
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, refreshData]);

  const handleCreateTemplate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const created = await apiFetch<{ template: { id: string }; version: { id: string } }>(
        "/api/v1/reports/templates",
        {
          method: "POST",
          body: JSON.stringify({ name: tmplName }),
        },
      );
      await apiFetch(
        `/api/v1/reports/templates/${created.template.id}/versions/${created.version.id}/activate`,
        { method: "POST" },
      );
      setNotice("Report template created & activated.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create template");
    }
  };

  const handleGenerateBatch = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ cards: ReportCardRow[] }>("/api/v1/reports/batches", {
        method: "POST",
        body: JSON.stringify({
          reportScope: scope,
          ...(scope === "TERM" ? { academicTermId: termId } : { academicSessionId: sessionId }),
          schoolClassId: classId,
          templateVersionId: templateVerId,
          autoPublish: true,
        }),
      });
      setNotice(`Generated and published ${res.cards.length} report card PDF(s).`);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Batch generation blocked");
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
      setNotice(`Student Portal is now ${next ? "ENABLED" : "DISABLED"}.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update portal settings");
    }
  };

  const handleProvisionStudentPortal = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ account: { username: string } }>("/api/v1/portal/accounts/provision", {
        method: "POST",
        body: JSON.stringify({
          studentId: portalStudentId,
          temporaryPassword: portalTempPass,
        }),
      });
      setPortalTempPass("");
      setNotice(`Provisioned Student Portal account @${res.account.username}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Provisioning failed");
    }
  };

  const handleDownloadCard = async (cardId: string) => {
    setError(null);
    try {
      const res = await apiFetch<{ downloadUrl: string }>(
        `/api/v1/reports/cards/${cardId}/download-url`,
      );
      window.open(res.downloadUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to get signed download URL");
    }
  };

  const activeVersions = templates.flatMap((t) =>
    t.versions
      .filter((v) => v.status === "ACTIVE")
      .map((v) => ({ id: v.id, label: `${t.name} v${v.versionNumber}` })),
  );
  const allTerms = sessions.flatMap((s) => s.terms);
  const publishedCards = cards.filter((c) => c.status === "PUBLISHED").length;
  const cardsPagination = usePagination(cards, 10);

  return (
    <AppShell activeNav="reports" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Report Cards & Portal"]}
        title="Report Cards & Student Portal Control"
        subtitle="Create versioned PDF templates, publish class batches, toggle self-service portal access, and provision student accounts."
        meta={
          <StatusBadge status={portalEnabled ? "ACTIVE" : "SUSPENDED"} dot>
            Student Portal: {portalEnabled ? "ENABLED" : "DISABLED"}
          </StatusBadge>
        }
        actions={
          <SecondaryButton type="button" onClick={() => void handleTogglePortal()}>
            <Globe className="w-3.5 h-3.5" />
            <span>{portalEnabled ? "Disable Student Portal" : "Enable Student Portal"}</span>
          </SecondaryButton>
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

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Report Templates"
          value={templates.length}
          subtext={`${activeVersions.length} active version(s)`}
          icon={<FileText className="w-4 h-4" />}
        />
        <KpiCard
          label="Generated Report Cards"
          value={cards.length}
          subtext={`${publishedCards} published PDFs`}
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Portal Gate"
          value={portalEnabled ? "OPEN" : "CLOSED"}
          icon={<Globe className="w-4 h-4" />}
          tone={portalEnabled ? "success" : "warning"}
        />
        <KpiCard
          label="Branch Students"
          value={students.length}
          subtext="Eligible for portal onboarding"
          icon={<ShieldCheck className="w-4 h-4" />}
          tone="info"
        />
      </section>

      {loading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading reports &amp; portal setup...</p>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <SectionCard title="1. Report Card Template">
              <form onSubmit={handleCreateTemplate} className="space-y-3">
                <input
                  type="text"
                  required
                  value={tmplName}
                  onChange={(e) => setTmplName(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
                <SecondaryButton type="submit" className="w-full">
                  Create &amp; Activate Template
                </SecondaryButton>
                <div className="pt-2 space-y-1 text-xs text-[var(--text-muted)]">
                  {activeVersions.map((v) => (
                    <div
                      key={v.id}
                      className="px-2.5 py-1.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] font-mono-tabular"
                    >
                      {v.label}
                    </div>
                  ))}
                </div>
              </form>
            </SectionCard>

            <SectionCard title="2. Generate Batch Report Cards">
              <form onSubmit={handleGenerateBatch} className="space-y-3">
                <select
                  value={scope}
                  onChange={(e) => setScope(e.target.value as "TERM" | "ANNUAL")}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="TERM">Term Report Card</option>
                  <option value="ANNUAL">Annual Report Card</option>
                </select>
                {scope === "TERM" ? (
                  <select
                    value={termId}
                    onChange={(e) => setTermId(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    {allTerms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    value={sessionId}
                    onChange={(e) => setSessionId(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  value={classId}
                  onChange={(e) => setClassId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={templateVerId}
                  onChange={(e) => setTemplateVerId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  {activeVersions.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
                <PrimaryButton type="submit" className="w-full">
                  Generate &amp; Publish PDFs
                </PrimaryButton>
              </form>
            </SectionCard>

            <SectionCard
              title="3. Provision Student Login"
              actions={<UserPlus className="w-4 h-4 text-[var(--text-muted)]" />}
            >
              <form onSubmit={handleProvisionStudentPortal} className="space-y-3">
                <select
                  required
                  value={portalStudentId}
                  onChange={(e) => setPortalStudentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.lastName}, {s.firstName} ({s.admissionNumber})
                    </option>
                  ))}
                </select>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={portalTempPass}
                  onChange={(e) => setPortalTempPass(e.target.value)}
                  placeholder="Temporary Password (min 8 chars)"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
                <SecondaryButton type="submit" className="w-full">
                  Issue Student Portal Account
                </SecondaryButton>
              </form>
            </SectionCard>
          </div>

          <SectionCard title={`Issued Report Cards (${cards.length})`} noPadding>
            {cards.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<FileText className="w-5 h-5" />}
                  title="No report cards generated yet"
                  description="Publish term or annual results first, then run a batch generation above."
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="px-5 py-3">Student</th>
                      <th className="px-5 py-3">Scope</th>
                      <th className="px-5 py-3">Version</th>
                      <th className="px-5 py-3">Status</th>
                      <th className="px-5 py-3">PDF Artifact</th>
                      <th className="px-5 py-3 text-right">Download</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {cardsPagination.paginatedItems.map((c) => (
                      <tr key={c.id} className="hover:bg-[var(--bg-surface-container)]/50">
                        <td className="px-5 py-3.5 font-semibold">
                          {c.studentEnrollment.student.lastName},{" "}
                          {c.studentEnrollment.student.firstName}
                          <span className="ml-2 text-xs font-mono-tabular font-normal text-[var(--text-muted)]">
                            ({c.studentEnrollment.student.admissionNumber})
                          </span>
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
                        <td className="px-5 py-3.5 text-xs font-mono-tabular text-[var(--text-muted)]">
                          {c.fileName ?? "—"}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <SecondaryButton
                            type="button"
                            onClick={() => void handleDownloadCard(c.id)}
                            className="py-1 px-2.5 text-[11px]"
                          >
                            <Download className="w-3 h-3" />
                            <span>Signed PDF</span>
                          </SecondaryButton>
                        </td>
                      </tr>
                    ))}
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
        </div>
      )}
    </AppShell>
  );
}
