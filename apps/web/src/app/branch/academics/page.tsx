"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { BookOpen, Calendar, Layers, Link2, Plus } from "lucide-react";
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

interface SessionItem {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: string;
  terms: Array<{
    id: string;
    name: string;
    sequenceNumber: number;
    startDate: string;
    endDate: string;
    isPromotionTerm: boolean;
    status: string;
  }>;
}

interface ClassItem {
  id: string;
  name: string;
  code: string;
  arms: Array<{ id: string; name: string; code: string | null }>;
}

interface SubjectItem {
  id: string;
  name: string;
  code: string;
}

interface ClassSubjectItem {
  id: string;
  schoolClass: { id: string; name: string };
  subject: { id: string; name: string; code: string };
}

export default function BranchAcademicsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [classSubjects, setClassSubjects] = useState<ClassSubjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<"sessions" | "classes" | "subjects">("sessions");

  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [sessionName, setSessionName] = useState("");
  const [sessionStart, setSessionStart] = useState("2026-09-01");
  const [sessionEnd, setSessionEnd] = useState("2027-07-31");

  const [termSessionId, setTermSessionId] = useState("");
  const [termName, setTermName] = useState("");
  const [termSeq, setTermSeq] = useState("1");
  const [termStart, setTermStart] = useState("2026-09-01");
  const [termEnd, setTermEnd] = useState("2026-12-18");
  const [termPromo, setTermPromo] = useState(false);

  const [className, setClassName] = useState("");
  const [classCode, setClassCode] = useState("");
  const [armClassId, setArmClassId] = useState("");
  const [armName, setArmName] = useState("");

  const [subjectName, setSubjectName] = useState("");
  const [subjectCode, setSubjectCode] = useState("");
  const [linkClassId, setLinkClassId] = useState("");
  const [linkSubjectId, setLinkSubjectId] = useState("");

  const refreshData = useCallback(async () => {
    const [sRes, cRes, subRes, csRes] = await Promise.all([
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
      apiFetch<{ subjects: SubjectItem[] }>("/api/v1/academics/subjects"),
      apiFetch<{ classSubjects: ClassSubjectItem[] }>("/api/v1/academics/class-subjects"),
    ]);
    setSessions(sRes.sessions);
    setClasses(cRes.classes);
    setSubjects(subRes.subjects);
    setClassSubjects(csRes.classSubjects);
    if (!termSessionId && sRes.sessions[0]) setTermSessionId(sRes.sessions[0].id);
    if (!armClassId && cRes.classes[0]) setArmClassId(cRes.classes[0].id);
    if (!linkClassId && cRes.classes[0]) setLinkClassId(cRes.classes[0].id);
    if (!linkSubjectId && subRes.subjects[0]) setLinkSubjectId(subRes.subjects[0].id);
  }, [termSessionId, armClassId, linkClassId, linkSubjectId]);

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

  const handleCreateSession = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/academics/sessions", {
        method: "POST",
        body: JSON.stringify({ name: sessionName, startDate: sessionStart, endDate: sessionEnd }),
      });
      setSessionName("");
      setSessionModalOpen(false);
      setNotice("Academic session created.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create session");
    }
  };

  const handleActivateSession = async (id: string) => {
    setError(null);
    try {
      await apiFetch(`/api/v1/academics/sessions/${id}/activate`, {
        method: "POST",
        body: JSON.stringify({ completePreviousActive: true }),
      });
      setNotice("Academic session activated.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to activate session");
    }
  };

  const handleActivateTerm = async (termId: string) => {
    setError(null);
    try {
      await apiFetch(`/api/v1/academics/terms/${termId}/activate`, {
        method: "POST",
        body: JSON.stringify({ completePreviousActive: true }),
      });
      setNotice("Academic term activated.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to activate term");
    }
  };

  const handleCreateTerm = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/academics/sessions/${termSessionId}/terms`, {
        method: "POST",
        body: JSON.stringify({
          name: termName,
          sequenceNumber: Number(termSeq),
          startDate: termStart,
          endDate: termEnd,
          isPromotionTerm: termPromo,
        }),
      });
      setTermName("");
      setNotice("Academic term created.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create term");
    }
  };

  const handleCreateClass = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/academics/classes", {
        method: "POST",
        body: JSON.stringify({ name: className, code: classCode }),
      });
      setClassName("");
      setClassCode("");
      setNotice("Class added.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create class");
    }
  };

  const handleCreateArm = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch(`/api/v1/academics/classes/${armClassId}/arms`, {
        method: "POST",
        body: JSON.stringify({ name: armName }),
      });
      setArmName("");
      setNotice("Class arm added.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to add class arm");
    }
  };

  const handleCreateSubject = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/api/v1/academics/subjects", {
        method: "POST",
        body: JSON.stringify({ name: subjectName, code: subjectCode }),
      });
      setSubjectName("");
      setSubjectCode("");
      setNotice("Subject added.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to add subject");
    }
  };

  const handleAttachClassSubject = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/academics/class-subjects", {
        method: "POST",
        body: JSON.stringify({ schoolClassId: linkClassId, subjectId: linkSubjectId }),
      });
      setNotice("Class-subject mapping added.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to link class and subject");
    }
  };

  const activeSession = sessions.find((s) => s.status === "ACTIVE");
  const totalTerms = sessions.reduce((acc, s) => acc + s.terms.length, 0);

  return (
    <AppShell activeNav="academics" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Academics & Curriculum"]}
        title="Academics Configuration"
        subtitle="Configure branch academic sessions, terms, classes, optional arms, and class-subject offerings."
        meta={
          activeSession ? (
            <StatusBadge status="ACTIVE" dot>
              Active: {activeSession.name}
            </StatusBadge>
          ) : (
            <StatusBadge tone="warning">No Active Session</StatusBadge>
          )
        }
        actions={
          <PrimaryButton type="button" onClick={() => setSessionModalOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            <span>New Session</span>
          </PrimaryButton>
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
          label="Academic Sessions"
          value={sessions.length}
          subtext={`${totalTerms} configured term(s)`}
          icon={<Calendar className="w-4 h-4" />}
        />
        <KpiCard
          label="Branch Classes"
          value={classes.length}
          subtext={`${classes.reduce((acc, c) => acc + c.arms.length, 0)} class arm(s)`}
          icon={<Layers className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Subject Catalog"
          value={subjects.length}
          subtext="Branch curriculum subjects"
          icon={<BookOpen className="w-4 h-4" />}
        />
        <KpiCard
          label="Class-Subject Links"
          value={classSubjects.length}
          subtext="Authorized curriculum pairings"
          icon={<Link2 className="w-4 h-4" />}
          tone="success"
        />
      </section>

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
        {(
          [
            { id: "sessions", label: `Sessions & Terms (${sessions.length})` },
            { id: "classes", label: `Classes & Arms (${classes.length})` },
            { id: "subjects", label: `Subjects & Offerings (${subjects.length})` },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-1.5 rounded-[var(--radius-md)] text-xs font-semibold transition-colors ${
              tab === item.id
                ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
                : "bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading academic structure...</p>
      ) : (
        <>
          {tab === "sessions" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              <SectionCard
                title="Add Academic Term"
                description="Branch calendars support variable term counts"
              >
                <form onSubmit={handleCreateTerm} className="space-y-3">
                  <select
                    required
                    value={termSessionId}
                    onChange={(e) => setTermSessionId(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    <option value="">Select session...</option>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.status})
                      </option>
                    ))}
                  </select>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      value={termName}
                      onChange={(e) => setTermName(e.target.value)}
                      placeholder="First Term"
                      className="col-span-2 px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                    <input
                      type="number"
                      required
                      min={1}
                      value={termSeq}
                      onChange={(e) => setTermSeq(e.target.value)}
                      placeholder="1"
                      className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      required
                      value={termStart}
                      onChange={(e) => setTermStart(e.target.value)}
                      className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular"
                    />
                    <input
                      type="date"
                      required
                      value={termEnd}
                      onChange={(e) => setTermEnd(e.target.value)}
                      className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      checked={termPromo}
                      onChange={(e) => setTermPromo(e.target.checked)}
                    />
                    Promotion Term (Final Session Term)
                  </label>
                  <PrimaryButton type="submit" className="w-full">
                    Add Term to Session
                  </PrimaryButton>
                </form>
              </SectionCard>

              <SectionCard
                title={`Sessions & Terms (${sessions.length})`}
                description="Activate sessions and terms atomically within this branch"
                className="lg:col-span-2"
                noPadding
              >
                {sessions.length === 0 ? (
                  <div className="p-6">
                    <EmptyState
                      icon={<Calendar className="w-5 h-5" />}
                      title="No sessions configured"
                      description="Create your first academic session (e.g. 2026/2027) to begin."
                      action={
                        <PrimaryButton type="button" onClick={() => setSessionModalOpen(true)}>
                          Create Session
                        </PrimaryButton>
                      }
                    />
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {sessions.map((s) => (
                      <div key={s.id} className="p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-semibold">{s.name}</h3>
                              <StatusBadge status={s.status} dot>
                                {s.status}
                              </StatusBadge>
                            </div>
                            <p className="text-xs font-mono-tabular text-[var(--text-muted)] mt-0.5">
                              {s.startDate.slice(0, 10)} → {s.endDate.slice(0, 10)}
                            </p>
                          </div>
                          {s.status !== "ACTIVE" && (
                            <PrimaryButton
                              type="button"
                              onClick={() => void handleActivateSession(s.id)}
                            >
                              Activate Session
                            </PrimaryButton>
                          )}
                        </div>
                        {s.terms.length > 0 && (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            {s.terms.map((t) => (
                              <div
                                key={t.id}
                                className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 p-3 flex flex-col justify-between gap-2"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-xs font-semibold">
                                    #{t.sequenceNumber} {t.name}
                                  </span>
                                  <StatusBadge status={t.status}>{t.status}</StatusBadge>
                                </div>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                                    {t.isPromotionTerm ? "Promotion Term" : "Standard Term"}
                                  </span>
                                  {t.status !== "ACTIVE" && (
                                    <button
                                      type="button"
                                      onClick={() => void handleActivateTerm(t.id)}
                                      className="text-[11px] font-semibold underline hover:opacity-80"
                                    >
                                      Activate
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>
            </div>
          )}

          {tab === "classes" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              <div className="space-y-4">
                <SectionCard title="Create Class">
                  <form onSubmit={handleCreateClass} className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={className}
                        onChange={(e) => setClassName(e.target.value)}
                        placeholder="JSS 1"
                        className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      />
                      <input
                        type="text"
                        required
                        value={classCode}
                        onChange={(e) => setClassCode(e.target.value.toUpperCase())}
                        placeholder="JSS1"
                        className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                      />
                    </div>
                    <PrimaryButton type="submit" className="w-full">
                      Add Class
                    </PrimaryButton>
                  </form>
                </SectionCard>

                <SectionCard title="Add Optional Class Arm">
                  <form onSubmit={handleCreateArm} className="space-y-3">
                    <select
                      value={armClassId}
                      onChange={(e) => setArmClassId(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      value={armName}
                      onChange={(e) => setArmName(e.target.value)}
                      placeholder="Arm Name (e.g. Gold / A)"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                    <SecondaryButton type="submit" className="w-full">
                      + Add Arm
                    </SecondaryButton>
                  </form>
                </SectionCard>
              </div>

              <SectionCard
                title={`Configured Classes (${classes.length})`}
                className="lg:col-span-2"
                noPadding
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Class Name</th>
                        <th className="px-5 py-3">Code</th>
                        <th className="px-5 py-3">Arms</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {classes.map((c) => (
                        <tr key={c.id}>
                          <td className="px-5 py-3.5 font-semibold">{c.name}</td>
                          <td className="px-5 py-3.5 font-mono-tabular text-xs">{c.code}</td>
                          <td className="px-5 py-3.5">
                            {c.arms.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {c.arms.map((a) => (
                                  <StatusBadge key={a.id}>{a.name}</StatusBadge>
                                ))}
                              </div>
                            ) : (
                              <span className="text-xs text-[var(--text-muted)]">No arms (single track)</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SectionCard>
            </div>
          )}

          {tab === "subjects" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              <div className="space-y-4">
                <SectionCard title="Add Branch Subject">
                  <form onSubmit={handleCreateSubject} className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        required
                        value={subjectName}
                        onChange={(e) => setSubjectName(e.target.value)}
                        placeholder="Mathematics"
                        className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      />
                      <input
                        type="text"
                        required
                        value={subjectCode}
                        onChange={(e) => setSubjectCode(e.target.value.toUpperCase())}
                        placeholder="MTH"
                        className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                      />
                    </div>
                    <PrimaryButton type="submit" className="w-full">
                      Add Subject
                    </PrimaryButton>
                  </form>
                </SectionCard>

                <SectionCard title="Link Subject to Class">
                  <form onSubmit={handleAttachClassSubject} className="space-y-3">
                    <select
                      required
                      value={linkClassId}
                      onChange={(e) => setLinkClassId(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      required
                      value={linkSubjectId}
                      onChange={(e) => setLinkSubjectId(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    >
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} · {s.name}
                        </option>
                      ))}
                    </select>
                    <SecondaryButton type="submit" className="w-full">
                      Link Class-Subject
                    </SecondaryButton>
                  </form>
                </SectionCard>
              </div>

              <SectionCard
                title={`Class-Subject Offerings (${classSubjects.length})`}
                description="Pairings eligible for assessment structures and teaching assignments"
                className="lg:col-span-2"
                noPadding
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Class</th>
                        <th className="px-5 py-3">Subject</th>
                        <th className="px-5 py-3">Code</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {classSubjects.map((cs) => (
                        <tr key={cs.id}>
                          <td className="px-5 py-3.5 font-semibold">{cs.schoolClass.name}</td>
                          <td className="px-5 py-3.5">{cs.subject.name}</td>
                          <td className="px-5 py-3.5 font-mono-tabular text-xs">{cs.subject.code}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SectionCard>
            </div>
          )}
        </>
      )}

      <ModalDialog
        open={sessionModalOpen}
        onClose={() => setSessionModalOpen(false)}
        title="Create Academic Session"
        subtitle="Creates a branch-scoped academic calendar year."
      >
        <form onSubmit={handleCreateSession} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Session Name</label>
            <input
              type="text"
              required
              value={sessionName}
              onChange={(e) => setSessionName(e.target.value)}
              placeholder="e.g. 2026/2027 Session"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Start Date</label>
              <input
                type="date"
                required
                value={sessionStart}
                onChange={(e) => setSessionStart(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">End Date</label>
              <input
                type="date"
                required
                value={sessionEnd}
                onChange={(e) => setSessionEnd(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setSessionModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Save Session</PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
