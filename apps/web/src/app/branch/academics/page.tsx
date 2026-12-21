"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { BookOpen, Calendar, Layers, Plus, X } from "lucide-react";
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
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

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
  isGraduatingClass?: boolean;
  allowNextClassPromotion?: boolean;
  defaultNextClassId?: string | null;
  defaultNextClass?: { id: string; name: string; code: string } | null;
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
  academicSession?: { id: string; name: string; status: string };
}

function deriveClassCode(name: string): string {
  return (
    name
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "")
      .slice(0, 40) || "CLASS"
  );
}

export default function BranchAcademicsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [classSubjects, setClassSubjects] = useState<ClassSubjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();
  const [tab, setTab] = useState<"sessions" | "classes">("sessions");

  const [sessionModalOpen, setSessionModalOpen] = useState(false);
  const [sessionName, setSessionName] = useState("");
  const [sessionStart, setSessionStart] = useState("");
  const [sessionEnd, setSessionEnd] = useState("");

  const [editSessionId, setEditSessionId] = useState<string | null>(null);
  const [editSessionName, setEditSessionName] = useState("");
  const [editSessionStart, setEditSessionStart] = useState("");
  const [editSessionEnd, setEditSessionEnd] = useState("");
  const [editSessionInitial, setEditSessionInitial] = useState<{
    name: string;
    startDate: string;
    endDate: string;
  } | null>(null);

  const [editTermId, setEditTermId] = useState<string | null>(null);
  const [editTermName, setEditTermName] = useState("");
  const [editTermSeq, setEditTermSeq] = useState("");
  const [editTermStart, setEditTermStart] = useState("");
  const [editTermEnd, setEditTermEnd] = useState("");
  const [editTermPromo, setEditTermPromo] = useState(false);
  const [editTermInitial, setEditTermInitial] = useState<{
    name: string;
    seq: string;
    startDate: string;
    endDate: string;
    promo: boolean;
  } | null>(null);

  const [deleteSessionTarget, setDeleteSessionTarget] = useState<{
    id: string;
    name: string;
    termCount: number;
  } | null>(null);

  const [termSessionId, setTermSessionId] = useState("");
  const [termName, setTermName] = useState("");
  const [termStart, setTermStart] = useState("");
  const [termEnd, setTermEnd] = useState("");
  const [termPromo, setTermPromo] = useState(false);

  const [className, setClassName] = useState("");
  const [classIsGraduating, setClassIsGraduating] = useState(false);
  const [classAllowNextPromotion, setClassAllowNextPromotion] = useState(false);
  const [classDefaultNextClassId, setClassDefaultNextClassId] = useState("");

  const [editClassId, setEditClassId] = useState<string | null>(null);
  const [editClassName, setEditClassName] = useState("");
  const [editClassIsGraduating, setEditClassIsGraduating] = useState(false);
  const [editClassAllowNextPromotion, setEditClassAllowNextPromotion] = useState(false);
  const [editClassDefaultNextClassId, setEditClassDefaultNextClassId] = useState("");
  const [editClassInitial, setEditClassInitial] = useState<{
    name: string;
    isGraduatingClass: boolean;
    allowNextClassPromotion: boolean;
    defaultNextClassId: string;
  } | null>(null);

  const [subjectName, setSubjectName] = useState("");
  const [subjectSessionId, setSubjectSessionId] = useState("");
  const [selectedSubjectClassIds, setSelectedSubjectClassIds] = useState<string[]>([]);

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
    const activeSes = sRes.sessions.find((s) => s.status === "ACTIVE") ?? sRes.sessions[0];
    if (!termSessionId && activeSes) setTermSessionId(activeSes.id);
    if (!subjectSessionId && activeSes) setSubjectSessionId(activeSes.id);
  }, [termSessionId, subjectSessionId]);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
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
        body: JSON.stringify({ completePreviousActive: false }),
      });
      setNotice("Academic session activated.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to activate session");
    }
  };

  const handleCompleteSession = async (id: string) => {
    setError(null);
    try {
      await apiFetch(`/api/v1/academics/sessions/${id}/complete`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setNotice("Academic session marked as COMPLETED.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to complete session");
    }
  };

  const handleUpdateSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!editSessionId) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/academics/sessions/${editSessionId}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editSessionName.trim(),
          startDate: editSessionStart,
          endDate: editSessionEnd,
        }),
      });
      setEditSessionId(null);
      setNotice("Academic session updated.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update session");
    }
  };

  const handleUpdateTerm = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTermId) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/academics/terms/${editTermId}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: editTermName.trim(),
          sequenceNumber: Number(editTermSeq) || 1,
          startDate: editTermStart,
          endDate: editTermEnd,
          isPromotionTerm: editTermPromo,
        }),
      });
      setEditTermId(null);
      setNotice("Academic term updated.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update term");
    }
  };

  const handleDeleteSession = async () => {
    if (!deleteSessionTarget) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/academics/sessions/${deleteSessionTarget.id}`, {
        method: "DELETE",
      });
      setNotice(`Deleted academic session ${deleteSessionTarget.name}.`);
      setDeleteSessionTarget(null);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to delete academic session");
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
          name: termName.trim(),
          startDate: termStart,
          endDate: termEnd,
          isPromotionTerm: termPromo,
        }),
      });
      setTermName("");
      setTermStart("");
      setTermEnd("");
      setTermPromo(false);
      setNotice("Academic term added to session.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create term");
    }
  };

  const handleCreateClass = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = className.trim();
    if (!trimmed) return;
    try {
      await apiFetch("/api/v1/academics/classes", {
        method: "POST",
        body: JSON.stringify({
          name: trimmed,
          code: deriveClassCode(trimmed),
          isGraduatingClass: classIsGraduating,
          allowNextClassPromotion: classIsGraduating ? classAllowNextPromotion : false,
          defaultNextClassId:
            classIsGraduating && !classAllowNextPromotion
              ? null
              : classDefaultNextClassId || null,
        }),
      });
      setClassName("");
      setClassIsGraduating(false);
      setClassAllowNextPromotion(false);
      setClassDefaultNextClassId("");
      setNotice("Class added.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create class");
    }
  };

  const handleUpdateClass = async (e: FormEvent) => {
    e.preventDefault();
    if (!editClassId) return;
    setError(null);
    setNotice(null);
    const trimmed = editClassName.trim();
    if (!trimmed) return;
    try {
      await apiFetch(`/api/v1/academics/classes/${editClassId}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: trimmed,
          isGraduatingClass: editClassIsGraduating,
          allowNextClassPromotion: editClassIsGraduating ? editClassAllowNextPromotion : false,
          defaultNextClassId:
            editClassIsGraduating && !editClassAllowNextPromotion
              ? null
              : editClassDefaultNextClassId || null,
        }),
      });
      setEditClassId(null);
      setNotice(`Updated class ${trimmed}.`);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update class");
    }
  };

  const toggleSubjectClass = (classId: string) => {
    setSelectedSubjectClassIds((prev) =>
      prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId],
    );
  };

  const handleAddSubjectToClasses = async (e: FormEvent) => {
    e.preventDefault();
    if (!subjectSessionId || selectedSubjectClassIds.length === 0) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        subject: { id: string; name: string; code: string };
        createdOfferings: Array<{ id: string }>;
        skippedCount: number;
      }>("/api/v1/academics/classes/subjects", {
        method: "POST",
        body: JSON.stringify({
          subjectName: subjectName.trim(),
          academicSessionId: subjectSessionId,
          schoolClassIds: selectedSubjectClassIds,
        }),
      });
      setSubjectName("");
      const classWord = res.createdOfferings.length === 1 ? "class" : "classes";
      setNotice(
        res.skippedCount > 0
          ? `Added ${res.subject.name} to ${res.createdOfferings.length} ${classWord} (${res.skippedCount} already assigned).`
          : `Added ${res.subject.name} to ${res.createdOfferings.length} ${classWord}.`,
      );
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to add subject to class");
    }
  };

  const handleRemoveClassSubject = async (
    classSubjectId: string,
    subName: string,
    clsName: string,
  ) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/academics/class-subjects/${classSubjectId}`, {
        method: "DELETE",
      });
      setNotice(`Removed ${subName} from ${clsName}.`);
      await refreshData();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : `Failed to remove ${subName} from ${clsName}`,
      );
    }
  };

  const activeSession = sessions.find((s) => s.status === "ACTIVE");
  const totalTerms = sessions.reduce((acc, s) => acc + s.terms.length, 0);

  return (
    <AppShell activeNav="academics" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Academics & Curriculum"]}
        title="Academics Configuration"
        subtitle="Configure branch academic sessions, terms, classes, and class-subject offerings."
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
          subtext="Configured branch classes"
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
          icon={<BookOpen className="w-4 h-4" />}
          tone="success"
        />
      </section>

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
        {(
          [
            { id: "sessions", label: `Sessions & Terms (${sessions.length})` },
            { id: "classes", label: `Classes & Subjects (${classes.length})` },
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
        <InlineLoadingState label="Loading academic structure..." />
      ) : (
        <>
          {tab === "sessions" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              <SectionCard
                title="Add Academic Term"
                description="Branch calendars support variable term counts"
              >
                <form onSubmit={handleCreateTerm} className="space-y-3 text-xs">
                  <div className="space-y-1">
                    <label className="font-semibold block">Academic Session</label>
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
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold block">Term Name</label>
                    <input
                      type="text"
                      required
                      value={termName}
                      onChange={(e) => setTermName(e.target.value)}
                      placeholder="e.g. Third Term"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="font-semibold block">Start Date</label>
                      <input
                        type="date"
                        required
                        value={termStart}
                        onChange={(e) => setTermStart(e.target.value)}
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold block">End Date</label>
                      <input
                        type="date"
                        required
                        value={termEnd}
                        onChange={(e) => setTermEnd(e.target.value)}
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      checked={termPromo}
                      onChange={(e) => setTermPromo(e.target.checked)}
                    />
                    Promotion Term (Final Session Term)
                  </label>
                  <PrimaryButton
                    type="submit"
                    disabled={!termSessionId || !termName.trim() || !termStart || !termEnd}
                    className="w-full"
                  >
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
                          <div className="flex flex-wrap items-center gap-2">
                            <SecondaryButton
                              type="button"
                              onClick={() => {
                                const start = s.startDate.slice(0, 10);
                                const end = s.endDate.slice(0, 10);
                                setEditSessionId(s.id);
                                setEditSessionName(s.name);
                                setEditSessionStart(start);
                                setEditSessionEnd(end);
                                setEditSessionInitial({
                                  name: s.name.trim(),
                                  startDate: start,
                                  endDate: end,
                                });
                              }}
                              className="py-1.5 px-2.5 text-xs"
                            >
                              Edit
                            </SecondaryButton>
                            {s.status === "ACTIVE" ? (
                              <SecondaryButton
                                type="button"
                                onClick={() => void handleCompleteSession(s.id)}
                                className="py-1.5 px-2.5 text-xs"
                              >
                                Complete
                              </SecondaryButton>
                            ) : (
                              <>
                                <PrimaryButton
                                  type="button"
                                  onClick={() => void handleActivateSession(s.id)}
                                >
                                  Activate Session
                                </PrimaryButton>
                                <SecondaryButton
                                  type="button"
                                  onClick={() =>
                                    setDeleteSessionTarget({
                                      id: s.id,
                                      name: s.name,
                                      termCount: s.terms.length,
                                    })
                                  }
                                  className="py-1.5 px-2.5 text-xs text-[var(--status-error)] hover:border-[var(--status-error)]/40"
                                >
                                  Delete
                                </SecondaryButton>
                              </>
                            )}
                          </div>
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
                                <p className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                                  {t.startDate.slice(0, 10)} → {t.endDate.slice(0, 10)}
                                </p>
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                                    {t.isPromotionTerm ? "Promotion Term" : "Standard Term"}
                                  </span>
                                  {t.status !== "COMPLETED" && (
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const seq = String(t.sequenceNumber);
                                          const start = t.startDate.slice(0, 10);
                                          const end = t.endDate.slice(0, 10);
                                          setEditTermId(t.id);
                                          setEditTermName(t.name);
                                          setEditTermSeq(seq);
                                          setEditTermStart(start);
                                          setEditTermEnd(end);
                                          setEditTermPromo(t.isPromotionTerm);
                                          setEditTermInitial({
                                            name: t.name.trim(),
                                            seq,
                                            startDate: start,
                                            endDate: end,
                                            promo: t.isPromotionTerm,
                                          });
                                        }}
                                        className="text-[11px] font-semibold underline hover:opacity-80"
                                      >
                                        Edit
                                      </button>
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
                <SectionCard
                  title="Create Class"
                  description="Set graduation behavior and optional default next class."
                >
                  <form onSubmit={handleCreateClass} className="space-y-3 text-xs">
                    <div className="space-y-1">
                      <label className="font-semibold block">Class Name</label>
                      <input
                        type="text"
                        required
                        value={className}
                        onChange={(e) => setClassName(e.target.value)}
                        placeholder="e.g. JSS 1, JSS 3, SS 3"
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      />
                    </div>
                    <label className="flex items-center gap-2 font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={classIsGraduating}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setClassIsGraduating(checked);
                          if (!checked) setClassAllowNextPromotion(false);
                        }}
                      />
                      <span>Graduating Class (e.g. Primary 6, JSS 3, SS 3)</span>
                    </label>
                    {classIsGraduating && (
                      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 p-2.5 space-y-1.5">
                        <label className="flex items-center gap-2 font-medium cursor-pointer">
                          <input
                            type="checkbox"
                            checked={classAllowNextPromotion}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setClassAllowNextPromotion(checked);
                              if (!checked) setClassDefaultNextClassId("");
                            }}
                          />
                          <span>Also allow moving to next class (e.g. JSS 3 → SS 1)</span>
                        </label>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {classAllowNextPromotion
                            ? "Teachers can either graduate students or promote them to the next class."
                            : "Terminal class (e.g. Primary 6, SS 3): students graduate or repeat only."}
                        </p>
                      </div>
                    )}
                    {(!classIsGraduating || classAllowNextPromotion) && classes.length > 0 && (
                      <div className="space-y-1">
                        <label className="font-semibold block">Default Next Class (Optional)</label>
                        <select
                          value={classDefaultNextClassId}
                          onChange={(e) => setClassDefaultNextClassId(e.target.value)}
                          className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                        >
                          <option value="">None (pick during promotion)</option>
                          {classes.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                    <PrimaryButton type="submit" disabled={!className.trim()} className="w-full">
                      Add Class
                    </PrimaryButton>
                  </form>
                </SectionCard>

                <SectionCard
                  title="Add Subject to Class"
                  description="Subject code is generated automatically."
                >
                  <form onSubmit={handleAddSubjectToClasses} className="space-y-3">
                    <input
                      type="text"
                      required
                      list="academics-subject-suggestions"
                      value={subjectName}
                      onChange={(e) => setSubjectName(e.target.value)}
                      placeholder="Subject Name (e.g. Mathematics)"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                    <datalist id="academics-subject-suggestions">
                      {subjects.map((s) => (
                        <option key={s.id} value={s.name} />
                      ))}
                    </datalist>
                    <select
                      required
                      value={subjectSessionId}
                      onChange={(e) => setSubjectSessionId(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    >
                      {sessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.status})
                        </option>
                      ))}
                    </select>
                    <div className="max-h-36 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2 space-y-1">
                      {classes.map((c) => {
                        const checked = selectedSubjectClassIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className="flex items-center gap-2 px-2 py-1 rounded-[var(--radius-sm)] cursor-pointer text-xs hover:bg-[var(--bg-surface-container)]"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSubjectClass(c.id)}
                            />
                            <span>{c.name}</span>
                          </label>
                        );
                      })}
                    </div>
                    <PrimaryButton
                      type="submit"
                      disabled={
                        !subjectName.trim() ||
                        selectedSubjectClassIds.length === 0 ||
                        !subjectSessionId
                      }
                      className="w-full"
                    >
                      Add Subject to Selected Classes
                    </PrimaryButton>
                  </form>
                </SectionCard>
              </div>

              <SectionCard
                title={`Configured Classes (${classes.length})`}
                description="Progression setup and subjects offered. Subjects carry forward automatically to new sessions."
                className="lg:col-span-2"
                noPadding
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Class &amp; Progression</th>
                        <th className="px-5 py-3">Subjects Offered</th>
                        <th className="px-5 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {classes.map((c) => {
                        const classOfferings = classSubjects.filter(
                          (cs) =>
                            cs.schoolClass.id === c.id &&
                            (!subjectSessionId ||
                              !cs.academicSession?.id ||
                              cs.academicSession.id === subjectSessionId),
                        );
                        return (
                          <tr key={c.id}>
                            <td className="px-5 py-3.5 align-top">
                              <div className="font-semibold">{c.name}</div>
                              <div className="flex flex-wrap gap-1.5 mt-1">
                                {c.isGraduatingClass ? (
                                  <StatusBadge tone="warning">
                                    {c.allowNextClassPromotion
                                      ? "Graduating + Next Class"
                                      : "Graduating Only"}
                                  </StatusBadge>
                                ) : null}
                                {c.defaultNextClass && (!c.isGraduatingClass || c.allowNextClassPromotion) ? (
                                  <StatusBadge tone="neutral">
                                    Next: {c.defaultNextClass.name}
                                  </StatusBadge>
                                ) : null}
                              </div>
                            </td>
                            <td className="px-5 py-3.5 align-top">
                              {classOfferings.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {classOfferings.map((cs) => (
                                    <StatusBadge key={cs.id} tone="info">
                                      <span>{cs.subject.name}</span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleRemoveClassSubject(
                                            cs.id,
                                            cs.subject.name,
                                            c.name,
                                          )
                                        }
                                        title={`Remove ${cs.subject.name} from ${c.name}`}
                                        aria-label={`Remove ${cs.subject.name} from ${c.name}`}
                                        className="ml-1 inline-flex items-center justify-center rounded-full hover:bg-black/15 dark:hover:bg-white/15 p-0.5"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    </StatusBadge>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-xs text-[var(--text-muted)]">No subjects added</span>
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-right align-top">
                              <SecondaryButton
                                type="button"
                                onClick={() => {
                                  const isGrad = Boolean(c.isGraduatingClass);
                                  const allowNext = Boolean(c.allowNextClassPromotion);
                                  const nextId = c.defaultNextClassId ?? "";
                                  setEditClassId(c.id);
                                  setEditClassName(c.name);
                                  setEditClassIsGraduating(isGrad);
                                  setEditClassAllowNextPromotion(allowNext);
                                  setEditClassDefaultNextClassId(nextId);
                                  setEditClassInitial({
                                    name: c.name.trim(),
                                    isGraduatingClass: isGrad,
                                    allowNextClassPromotion: allowNext,
                                    defaultNextClassId: nextId,
                                  });
                                }}
                                className="py-1.5 px-2.5 text-xs"
                              >
                                Edit
                              </SecondaryButton>
                            </td>
                          </tr>
                        );
                      })}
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
            <PrimaryButton
              type="submit"
              disabled={!sessionName.trim() || !sessionStart || !sessionEnd}
            >
              Save Session
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(editSessionId)}
        onClose={() => setEditSessionId(null)}
        title="Edit Academic Session"
        subtitle="Adjust the session name or extend/shorten its start and end dates."
      >
        <form onSubmit={handleUpdateSession} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Session Name</label>
            <input
              type="text"
              required
              value={editSessionName}
              onChange={(e) => setEditSessionName(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Start Date</label>
              <input
                type="date"
                required
                value={editSessionStart}
                onChange={(e) => setEditSessionStart(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">End Date</label>
              <input
                type="date"
                required
                value={editSessionEnd}
                onChange={(e) => setEditSessionEnd(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditSessionId(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                !editSessionInitial ||
                (editSessionName.trim() === editSessionInitial.name &&
                  editSessionStart === editSessionInitial.startDate &&
                  editSessionEnd === editSessionInitial.endDate)
              }
            >
              Save Changes
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(editTermId)}
        onClose={() => setEditTermId(null)}
        title="Edit Academic Term"
        subtitle="Adjust term dates, sequence order, or promotion designation."
      >
        <form onSubmit={handleUpdateTerm} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Term Name</label>
              <input
                type="text"
                required
                value={editTermName}
                onChange={(e) => setEditTermName(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Sequence #</label>
              <input
                type="number"
                required
                min={1}
                max={12}
                value={editTermSeq}
                onChange={(e) => setEditTermSeq(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Start Date</label>
              <input
                type="date"
                required
                value={editTermStart}
                onChange={(e) => setEditTermStart(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">End Date</label>
              <input
                type="date"
                required
                value={editTermEnd}
                onChange={(e) => setEditTermEnd(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs font-medium">
            <input
              type="checkbox"
              checked={editTermPromo}
              onChange={(e) => setEditTermPromo(e.target.checked)}
            />
            Promotion Term (Final Session Term)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditTermId(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                !editTermInitial ||
                (editTermName.trim() === editTermInitial.name &&
                  editTermSeq === editTermInitial.seq &&
                  editTermStart === editTermInitial.startDate &&
                  editTermEnd === editTermInitial.endDate &&
                  editTermPromo === editTermInitial.promo)
              }
            >
              Save Changes
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(editClassId)}
        onClose={() => setEditClassId(null)}
        title="Edit Class"
        subtitle="Update class name, graduation rules, and default next class."
      >
        <form onSubmit={handleUpdateClass} className="space-y-4 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Class Name</label>
            <input
              type="text"
              required
              value={editClassName}
              onChange={(e) => setEditClassName(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <label className="flex items-center gap-2 font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={editClassIsGraduating}
              onChange={(e) => {
                const checked = e.target.checked;
                setEditClassIsGraduating(checked);
                if (!checked) setEditClassAllowNextPromotion(false);
              }}
            />
            <span>Graduating Class (e.g. Primary 6, JSS 3, SS 3)</span>
          </label>
          {editClassIsGraduating && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 p-2.5 space-y-1.5">
              <label className="flex items-center gap-2 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={editClassAllowNextPromotion}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setEditClassAllowNextPromotion(checked);
                    if (!checked) setEditClassDefaultNextClassId("");
                  }}
                />
                <span>Also allow moving to next class (e.g. JSS 3 → SS 1)</span>
              </label>
              <p className="text-[11px] text-[var(--text-muted)]">
                {editClassAllowNextPromotion
                  ? "Teachers can either graduate students or promote them to the next class."
                  : "Terminal class (e.g. Primary 6, SS 3): students graduate or repeat only."}
              </p>
            </div>
          )}
          {(!editClassIsGraduating || editClassAllowNextPromotion) && (
            <div className="space-y-1">
              <label className="font-semibold block">Default Next Class (Optional)</label>
              <select
                value={editClassDefaultNextClassId}
                onChange={(e) => setEditClassDefaultNextClassId(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="">None (pick during promotion)</option>
                {classes
                  .filter((cls) => cls.id !== editClassId)
                  .map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditClassId(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                !editClassInitial ||
                !editClassName.trim() ||
                (editClassName.trim() === editClassInitial.name &&
                  editClassIsGraduating === editClassInitial.isGraduatingClass &&
                  editClassAllowNextPromotion === editClassInitial.allowNextClassPromotion &&
                  editClassDefaultNextClassId === editClassInitial.defaultNextClassId)
              }
            >
              Save Changes
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(deleteSessionTarget)}
        onClose={() => setDeleteSessionTarget(null)}
        title="Delete Academic Session"
        subtitle={deleteSessionTarget?.name}
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            Remove academic session <strong>{deleteSessionTarget?.name}</strong>
            {deleteSessionTarget && deleteSessionTarget.termCount > 0
              ? ` and its ${deleteSessionTarget.termCount} unused term(s)`
              : ""}
            ? Sessions referenced by student enrollments, class subjects, teacher assignments,
            results, report cards, or billing charges cannot be deleted.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setDeleteSessionTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="button" onClick={() => void handleDeleteSession()}>
              Delete Session
            </PrimaryButton>
          </div>
        </div>
      </ModalDialog>
    </AppShell>
  );
}
