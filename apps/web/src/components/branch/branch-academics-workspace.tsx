"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { BookOpen, Calendar, Eye, GraduationCap, Layers, Plus, X } from "lucide-react";
import { resolveNextClassInfo } from "@bolxolve/utils";
import { AppShell } from "@/components/app-shell";
import {
  fetchSessionCompletionReadiness,
  SessionReadinessWarningModal,
  type SessionReadinessPromptState,
} from "@/components/academics/session-readiness-modal";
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
import { resolveDefaultTermStartDate } from "@/lib/academic-calendar";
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

export function BranchAcademicsWorkspace({ mode }: { mode: "sessions" | "classes" }) {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [classSubjects, setClassSubjects] = useState<ClassSubjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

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
  const [sessionReadinessPrompt, setSessionReadinessPrompt] =
    useState<SessionReadinessPromptState | null>(null);
  const [readinessBusy, setReadinessBusy] = useState(false);
  const [catchupCountBySession, setCatchupCountBySession] = useState<Record<string, number>>({});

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

  const [deleteClassTarget, setDeleteClassTarget] = useState<{
    id: string;
    name: string;
    code: string;
  } | null>(null);
  const [deleteClassBusy, setDeleteClassBusy] = useState(false);

  const [selectedSubjectModal, setSelectedSubjectModal] = useState<{
    classSubjectId?: string;
    subjectId: string;
    subjectName: string;
    className?: string;
  } | null>(null);
  const [editSubjectName, setEditSubjectName] = useState("");
  const [subjectModalBusy, setSubjectModalBusy] = useState(false);

  const refreshData = useCallback(async () => {
    const [sRes, cRes, subRes, csRes, catchupRes] = await Promise.all([
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
      apiFetch<{ subjects: SubjectItem[] }>("/api/v1/academics/subjects"),
      apiFetch<{ classSubjects: ClassSubjectItem[] }>("/api/v1/academics/class-subjects"),
      apiFetch<{ sessions: Array<{ sessionId: string; pendingCount: number }> }>(
        "/api/v1/students/catchup-promotions",
      ).catch(() => ({ sessions: [] })),
    ]);
    setSessions(sRes.sessions);
    setClasses(cRes.classes);
    setSubjects(subRes.subjects);
    setClassSubjects(csRes.classSubjects);
    const nextCatchup: Record<string, number> = {};
    for (const item of catchupRes.sessions ?? []) {
      nextCatchup[item.sessionId] = item.pendingCount;
    }
    setCatchupCountBySession(nextCatchup);
    const writableSesList = sRes.sessions.filter(
      (s) => s.status === "ACTIVE" || s.status === "DRAFT",
    );
    const activeSes =
      writableSesList.find((s) => s.status === "ACTIVE") ?? writableSesList[0];
    if (
      activeSes &&
      (!termSessionId || !writableSesList.some((s) => s.id === termSessionId))
    ) {
      setTermSessionId(activeSes.id);
      setTermStart(resolveDefaultTermStartDate(activeSes));
    }
    if (
      activeSes &&
      (!subjectSessionId || !writableSesList.some((s) => s.id === subjectSessionId))
    ) {
      setSubjectSessionId(activeSes.id);
    }
    if (!activeSes) {
      setTermSessionId("");
      setSubjectSessionId("");
    }
    return sRes.sessions;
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
      const created = await apiFetch<{ session: SessionItem }>("/api/v1/academics/sessions", {
        method: "POST",
        body: JSON.stringify({ name: sessionName, startDate: sessionStart, endDate: sessionEnd }),
      });
      setSessionName("");
      setSessionStart("");
      setSessionEnd("");
      setSessionModalOpen(false);
      setNotice("Academic session created.");
      const freshSessions = await refreshData();
      if (!termName && !termEnd) {
        const createdSession =
          freshSessions.find((s) => s.id === created.session.id) ?? created.session;
        setTermSessionId(createdSession.id);
        setTermStart(resolveDefaultTermStartDate(createdSession));
      }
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

  const executeCompleteSession = async (id: string) => {
    setError(null);
    await apiFetch(`/api/v1/academics/sessions/${id}/complete`, {
      method: "POST",
      body: JSON.stringify({}),
    });
    setNotice("Academic session marked as COMPLETED.");
    await refreshData();
  };

  const handleCompleteSession = async (id: string) => {
    setError(null);
    try {
      const readiness = await fetchSessionCompletionReadiness(id);
      if (readiness.totalPendingStudents > 0) {
        setSessionReadinessPrompt({
          readiness,
          actionTitle: "Complete Session With Pending Promotions?",
          confirmLabel: "Complete Anyway",
          onConfirm: async () => {
            setReadinessBusy(true);
            try {
              await executeCompleteSession(id);
              setSessionReadinessPrompt(null);
            } catch (err) {
              setError(err instanceof ApiClientError ? err.message : "Failed to complete session");
            } finally {
              setReadinessBusy(false);
            }
          },
        });
        return;
      }
      await executeCompleteSession(id);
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
      const freshSessions = await refreshData();
      if (!termName && !termEnd) {
        const selected = freshSessions.find((s) => s.id === termSessionId);
        setTermStart(resolveDefaultTermStartDate(selected));
      }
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
      const freshSessions = await refreshData();
      if (!termName && !termEnd) {
        const selected = freshSessions.find((s) => s.id === termSessionId);
        setTermStart(resolveDefaultTermStartDate(selected));
      }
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
      const deletedId = deleteSessionTarget.id;
      setNotice(`Deleted academic session ${deleteSessionTarget.name}.`);
      setDeleteSessionTarget(null);
      const freshSessions = await refreshData();
      if (termSessionId === deletedId) {
        const nextSes = freshSessions.find((s) => s.status === "ACTIVE") ?? freshSessions[0];
        setTermSessionId(nextSes?.id ?? "");
        setTermStart(resolveDefaultTermStartDate(nextSes));
      }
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
      setTermEnd("");
      setTermPromo(false);
      setNotice("Academic term added to session.");
      const freshSessions = await refreshData();
      const targetSes = freshSessions.find((s) => s.id === termSessionId);
      setTermStart(resolveDefaultTermStartDate(targetSes));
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
            !classIsGraduating || classAllowNextPromotion
              ? classDefaultNextClassId || null
              : null,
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
            !editClassIsGraduating || editClassAllowNextPromotion
              ? editClassDefaultNextClassId || null
              : null,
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

  const handleDeleteClass = async () => {
    if (!deleteClassTarget) return;
    setError(null);
    setNotice(null);
    setDeleteClassBusy(true);
    try {
      await apiFetch(`/api/v1/academics/classes/${deleteClassTarget.id}`, {
        method: "DELETE",
      });
      setNotice(`Deleted class ${deleteClassTarget.name}.`);
      setDeleteClassTarget(null);
      await refreshData();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : `Failed to delete class ${deleteClassTarget.name}`,
      );
    } finally {
      setDeleteClassBusy(false);
    }
  };

  const handleUpdateSubject = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSubjectModal) return;
    const trimmed = editSubjectName.trim();
    if (!trimmed || trimmed === selectedSubjectModal.subjectName.trim()) return;
    setError(null);
    setNotice(null);
    setSubjectModalBusy(true);
    try {
      await apiFetch(`/api/v1/academics/subjects/${selectedSubjectModal.subjectId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: trimmed }),
      });
      setNotice(`Updated subject to ${trimmed}.`);
      setSelectedSubjectModal(null);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update subject");
    } finally {
      setSubjectModalBusy(false);
    }
  };

  const handleDeleteCatalogSubject = async (subjectId: string, name: string) => {
    setError(null);
    setNotice(null);
    setSubjectModalBusy(true);
    try {
      await apiFetch(`/api/v1/academics/subjects/${subjectId}`, {
        method: "DELETE",
      });
      setNotice(`Deleted subject ${name}.`);
      setSelectedSubjectModal(null);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : `Failed to delete subject ${name}`);
    } finally {
      setSubjectModalBusy(false);
    }
  };

  const activeSession = sessions.find((s) => s.status === "ACTIVE");
  const writableSessions = sessions.filter((s) => s.status === "ACTIVE" || s.status === "DRAFT");
  const totalTerms = sessions.reduce((acc, s) => acc + s.terms.length, 0);
  const activeTerm = activeSession?.terms.find((t) => t.status === "ACTIVE");
  const graduatingCount = classes.filter((c) => c.isGraduatingClass).length;

  return (
    <AppShell activeNav={mode === "sessions" ? "sessions" : "academics"} account={account}>
      <PageHeader
        breadcrumbs={[
          account?.branchName ?? "Branch",
          mode === "sessions" ? "Sessions & Terms" : "Classes & Subjects",
        ]}
        title={mode === "sessions" ? "Sessions & Terms" : "Classes & Subjects"}
        subtitle={
          mode === "sessions"
            ? "Create and activate academic sessions and terms within this branch."
            : "Configure branch classes, graduation progression, and subject offerings."
        }
        meta={
          activeSession ? (
            <StatusBadge status="ACTIVE" dot>
              Active: {activeSession.name}
              {activeTerm ? ` · ${activeTerm.name}` : ""}
            </StatusBadge>
          ) : (
            <StatusBadge tone="warning">No Active Session</StatusBadge>
          )
        }
        actions={
          mode === "sessions" ? (
            <PrimaryButton type="button" onClick={() => setSessionModalOpen(true)}>
              <Plus className="w-3.5 h-3.5" />
              <span>New Session</span>
            </PrimaryButton>
          ) : undefined
        }
      />

      {mode === "sessions" ? (
        <section className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          <KpiCard
            label="Academic Sessions"
            value={sessions.length}
            subtext={activeSession ? `Active: ${activeSession.name}` : "None active"}
            icon={<Calendar className="w-4 h-4" />}
          />
          <KpiCard
            label="Configured Terms"
            value={totalTerms}
            subtext={activeTerm ? `Active: ${activeTerm.name}` : "No active term"}
            icon={<Layers className="w-4 h-4" />}
            tone="info"
          />
          <KpiCard
            label="Completed Sessions"
            value={sessions.filter((s) => s.status === "COMPLETED").length}
            subtext="Archived calendars"
            icon={<Calendar className="w-4 h-4" />}
            className="col-span-2 lg:col-span-1"
          />
        </section>
      ) : (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <KpiCard
            label="Branch Classes"
            value={classes.length}
            subtext="Configured levels"
            icon={<Layers className="w-4 h-4" />}
            tone="info"
          />
          <KpiCard
            label="Graduating Classes"
            value={graduatingCount}
            subtext="Final / transition levels"
            icon={<GraduationCap className="w-4 h-4" />}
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
            subtext="Authorized offerings"
            icon={<BookOpen className="w-4 h-4" />}
            tone="success"
          />
        </section>
      )}

      {loading ? (
        <InlineLoadingState
          label={mode === "sessions" ? "Loading sessions and terms..." : "Loading classes and subjects..."}
        />
      ) : (
        <>
          {mode === "sessions" && (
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
                      onChange={(e) => {
                        const nextId = e.target.value;
                        const selected = sessions.find((s) => s.id === nextId);
                        setTermSessionId(nextId);
                        setTermStart(resolveDefaultTermStartDate(selected));
                      }}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    >
                      <option value="">Select session...</option>
                      {writableSessions.map((s) => (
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
                    disabledReason={
                      sessions.length === 0
                        ? "Create an academic session first."
                        : "Select a session and enter the term name and dates."
                    }
                    className="w-full"
                  >
                    Add Term to Session
                  </PrimaryButton>
                </form>
              </SectionCard>

              <SectionCard
                title={`Sessions & Terms (${sessions.length})`}
                description="Manage and activate sessions and terms for this branch"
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
                      <div key={s.id} className="p-4 sm:p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <h3 className="text-sm font-semibold">{s.name}</h3>
                              <StatusBadge status={s.status} dot>
                                {s.status}
                              </StatusBadge>
                              {s.status === "COMPLETED" && (catchupCountBySession[s.id] ?? 0) > 0 && (
                                <Link
                                  href="/branch/students?catchup=1"
                                  className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/35 px-2 py-0.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25"
                                >
                                  {catchupCountBySession[s.id]} unpromoted · Resolve Catch-Up
                                </Link>
                              )}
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
                            ) : s.status === "DRAFT" ? (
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
                            ) : null}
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

          {mode === "classes" && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
              <div className="space-y-4">
                <SectionCard
                  title="Create Class"
                  description="Add a class and configure graduation rules if terminal."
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
                          if (!checked) {
                            setClassAllowNextPromotion(false);
                            setClassDefaultNextClassId("");
                          }
                        }}
                        className="w-4 h-4 rounded accent-[var(--brand-primary)]"
                      />
                      <span>Graduating Class (e.g. Primary 6, JSS 3, SS 3)</span>
                    </label>
                    {classIsGraduating && (
                      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 p-2.5 space-y-2.5">
                        <label className="flex items-center gap-2 font-medium cursor-pointer">
                          <input
                            type="checkbox"
                            checked={classAllowNextPromotion}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setClassAllowNextPromotion(checked);
                              if (!checked) setClassDefaultNextClassId("");
                            }}
                            className="w-4 h-4 rounded accent-[var(--brand-primary)]"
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
                          <option value="">Auto-detect (Name match / Class order)</option>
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
                      {writableSessions.length === 0 ? (
                        <option value="">No active or draft session available</option>
                      ) : (
                        writableSessions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({s.status})
                          </option>
                        ))
                      )}
                    </select>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold">Classes Offering This Subject</span>
                        {classes.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedSubjectClassIds(
                                selectedSubjectClassIds.length === classes.length
                                  ? []
                                  : classes.map((c) => c.id),
                              )
                            }
                            className="text-[11px] font-semibold text-[var(--brand-secondary)] hover:underline"
                          >
                            {selectedSubjectClassIds.length === classes.length
                              ? "Clear All"
                              : "Select All"}
                          </button>
                        )}
                      </div>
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
                    </div>
                    <PrimaryButton
                      type="submit"
                      disabled={
                        !subjectName.trim() ||
                        selectedSubjectClassIds.length === 0 ||
                        !subjectSessionId
                      }
                      disabledReason={
                        writableSessions.length === 0
                          ? "Create or keep an active or draft session first."
                          : classes.length === 0
                            ? "Add at least one class first."
                            : !subjectName.trim()
                              ? "Enter a subject name."
                              : selectedSubjectClassIds.length === 0
                                ? "Select at least one class."
                                : undefined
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
                description="Inspect class teachers, student rosters, progression rules, and subjects offered."
                className="lg:col-span-2"
                noPadding
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 sm:px-5 py-3">Class &amp; Progression</th>
                        <th className="px-4 sm:px-5 py-3">Subjects Offered</th>
                        <th className="px-4 sm:px-5 py-3 text-right">Actions</th>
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
                            <td className="px-4 sm:px-5 py-3.5 align-top">
                              <div className="font-semibold">{c.name}</div>
                              <div className="flex flex-wrap gap-1.5 mt-1">
                                {c.isGraduatingClass ? (
                                  <StatusBadge tone="warning">
                                    {c.allowNextClassPromotion
                                      ? "Graduating + Next Class"
                                      : "Graduating Only"}
                                  </StatusBadge>
                                ) : null}
                                {(() => {
                                  const nextInfo = resolveNextClassInfo(c, classes);
                                  if (!nextInfo.nextClassName) return null;
                                  return (
                                    <StatusBadge tone="neutral">
                                      {nextInfo.source === "CONFIGURED"
                                        ? `Next: ${nextInfo.nextClassName}`
                                        : `Auto Next: ${nextInfo.nextClassName}`}
                                    </StatusBadge>
                                  );
                                })()}
                              </div>
                            </td>
                            <td className="px-4 sm:px-5 py-3.5 align-top">
                              {classOfferings.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {classOfferings.map((cs) => (
                                    <StatusBadge
                                      key={cs.id}
                                      tone="info"
                                      className="cursor-pointer hover:brightness-110 transition [&_*]:cursor-pointer"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSelectedSubjectModal({
                                            classSubjectId: cs.id,
                                            subjectId: cs.subject.id,
                                            subjectName: cs.subject.name,
                                            className: c.name,
                                          });
                                          setEditSubjectName(cs.subject.name);
                                        }}
                                        title={`Click to edit or remove ${cs.subject.name}`}
                                        className="text-left focus:outline-none cursor-pointer"
                                      >
                                        {cs.subject.name}
                                      </button>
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
                            <td className="px-4 sm:px-5 py-3.5 text-right align-top">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <Link href={`/branch/academics/${encodeURIComponent(c.id)}`}>
                                  <SecondaryButton type="button" className="py-1.5 px-2.5 text-xs">
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>Details</span>
                                  </SecondaryButton>
                                </Link>
                                <SecondaryButton
                                  type="button"
                                  onClick={() => {
                                    const isGrad = Boolean(c.isGraduatingClass);
                                    const allowNext = isGrad && Boolean(c.allowNextClassPromotion);
                                    const nextId =
                                      !isGrad || allowNext ? (c.defaultNextClassId ?? "") : "";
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
                                <SecondaryButton
                                  type="button"
                                  onClick={() =>
                                    setDeleteClassTarget({
                                      id: c.id,
                                      name: c.name,
                                      code: c.code,
                                    })
                                  }
                                  className="py-1.5 px-2.5 text-xs text-[var(--status-error)] hover:border-[var(--status-error)]/40"
                                >
                                  Delete
                                </SecondaryButton>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </SectionCard>

              {subjects.length > 0 && (
                <SectionCard
                  title={`Branch Subject Catalog (${subjects.length})`}
                  description="Edit subject names or permanently delete unused subjects from the branch catalog."
                  className="lg:col-span-3"
                >
                  <div className="flex flex-wrap gap-2">
                    {subjects.map((sub) => {
                      const inUse = classSubjects.some((cs) => cs.subject.id === sub.id);
                      return (
                        <StatusBadge
                          key={sub.id}
                          tone={inUse ? "neutral" : "warning"}
                          className="cursor-pointer hover:brightness-110 transition [&_*]:cursor-pointer"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedSubjectModal({
                                subjectId: sub.id,
                                subjectName: sub.name,
                              });
                              setEditSubjectName(sub.name);
                            }}
                            title={`Edit${inUse ? "" : " or delete"} ${sub.name}`}
                            className="text-left focus:outline-none cursor-pointer"
                          >
                            {sub.name}
                          </button>
                        </StatusBadge>
                      );
                    })}
                  </div>
                </SectionCard>
              )}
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
        subtitle="Update class name and graduation progression rules."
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
                if (!checked) {
                  setEditClassAllowNextPromotion(false);
                  setEditClassDefaultNextClassId("");
                }
              }}
              className="w-4 h-4 rounded accent-[var(--brand-primary)]"
            />
            <span>Graduating Class (e.g. Primary 6, JSS 3, SS 3)</span>
          </label>
          {editClassIsGraduating && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 p-2.5 space-y-2.5">
              <label className="flex items-center gap-2 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={editClassAllowNextPromotion}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setEditClassAllowNextPromotion(checked);
                    if (!checked) setEditClassDefaultNextClassId("");
                  }}
                  className="w-4 h-4 rounded accent-[var(--brand-primary)]"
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
                <option value="">Auto-detect (Name match / Class order)</option>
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

      <SessionReadinessWarningModal
        prompt={sessionReadinessPrompt}
        busy={readinessBusy}
        onClose={() => setSessionReadinessPrompt(null)}
      />

      <ModalDialog
        open={Boolean(deleteClassTarget)}
        onClose={() => {
          if (!deleteClassBusy) setDeleteClassTarget(null);
        }}
        title="Delete Class"
        subtitle={deleteClassTarget?.name}
      >
        {deleteClassTarget && (
          <div className="space-y-4 text-xs">
            <p className="text-[var(--text-muted)] leading-relaxed">
              Delete <strong>{deleteClassTarget.name}</strong> ({deleteClassTarget.code})? Classes
              referenced by student placements, subjects, teacher assignments, or report records
              cannot be deleted.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <SecondaryButton
                type="button"
                disabled={deleteClassBusy}
                onClick={() => setDeleteClassTarget(null)}
              >
                Cancel
              </SecondaryButton>
              <PrimaryButton
                type="button"
                disabled={deleteClassBusy}
                onClick={() => void handleDeleteClass()}
              >
                {deleteClassBusy ? "Deleting..." : "Delete Class"}
              </PrimaryButton>
            </div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={Boolean(selectedSubjectModal)}
        onClose={() => {
          if (!subjectModalBusy) setSelectedSubjectModal(null);
        }}
        title={selectedSubjectModal?.subjectName ?? "Manage Subject"}
        subtitle={
          selectedSubjectModal?.className
            ? `Class Offering · ${selectedSubjectModal.className}`
            : "Branch Subject Catalog"
        }
      >
        {selectedSubjectModal && (
          <form onSubmit={handleUpdateSubject} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <label className="font-semibold block">Subject Name</label>
              <input
                type="text"
                required
                value={editSubjectName}
                onChange={(e) => setEditSubjectName(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
              <p className="text-[11px] text-[var(--text-muted)]">
                Renaming updates the subject across classes offering it.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {selectedSubjectModal.classSubjectId && selectedSubjectModal.className ? (
                <SecondaryButton
                  type="button"
                  disabled={subjectModalBusy}
                  onClick={async () => {
                    setSubjectModalBusy(true);
                    try {
                      await handleRemoveClassSubject(
                        selectedSubjectModal.classSubjectId!,
                        selectedSubjectModal.subjectName,
                        selectedSubjectModal.className!,
                      );
                      setSelectedSubjectModal(null);
                    } finally {
                      setSubjectModalBusy(false);
                    }
                  }}
                  className="text-[var(--status-error)] hover:border-[var(--status-error)]/40"
                >
                  Remove from {selectedSubjectModal.className}
                </SecondaryButton>
              ) : (
                <SecondaryButton
                  type="button"
                  disabled={subjectModalBusy}
                  onClick={() =>
                    void handleDeleteCatalogSubject(
                      selectedSubjectModal.subjectId,
                      selectedSubjectModal.subjectName,
                    )
                  }
                  className="text-[var(--status-error)] hover:border-[var(--status-error)]/40"
                >
                  Delete from Catalog
                </SecondaryButton>
              )}
              <div className="flex items-center gap-2 ml-auto">
                <SecondaryButton
                  type="button"
                  disabled={subjectModalBusy}
                  onClick={() => setSelectedSubjectModal(null)}
                >
                  Cancel
                </SecondaryButton>
                <PrimaryButton
                  type="submit"
                  disabled={
                    subjectModalBusy ||
                    !editSubjectName.trim() ||
                    editSubjectName.trim() === selectedSubjectModal.subjectName.trim()
                  }
                >
                  {subjectModalBusy ? "Saving..." : "Save Changes"}
                </PrimaryButton>
              </div>
            </div>
          </form>
        )}
      </ModalDialog>
    </AppShell>
  );
}
