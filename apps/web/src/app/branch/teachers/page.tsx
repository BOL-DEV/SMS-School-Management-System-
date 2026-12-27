"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  BookOpen,
  CheckCircle2,
  KeyRound,
  Plus,
  Search,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  InlineLoadingState,
  KpiCard,
  ModalDialog,
  PageHeader,
  PasswordInput,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import { UsernameInput } from "@/components/ui/username-input";
import { RowActionMenu, type RowActionItem } from "@/components/ui/row-action-menu";
import { useToast } from "@/components/ui/toast";
import { ApiClientError, apiFetch } from "@/lib/api-client";

interface TeacherRow {
  id: string;
  account: {
    id: string;
    username: string;
    fullName: string;
    email: string | null;
    status: string;
    accountRoles: Array<{ role: { id: string; name: string } }>;
  };
  classTeacherAssignments: Array<{
    id: string;
    schoolClass: { id: string; name: string };
    academicSession: { id: string; name: string; status?: string };
  }>;
  teachingAssignments: Array<{
    id: string;
    classSubject: {
      id: string;
      schoolClass: { id: string; name: string };
      subject: { id: string; name: string; code: string };
      academicSession: { id: string; name: string; status?: string };
    };
  }>;
}

interface SessionItem {
  id: string;
  name: string;
  status: string;
}

interface ClassItem {
  id: string;
  name: string;
}

interface ClassSubjectItem {
  id: string;
  schoolClass: { id: string; name: string };
  subject: { id: string; name: string; code: string };
  academicSession: { id: string; name: string; status: string };
}

export default function BranchTeachersPage() {
  const router = useRouter();
  const feedback = useToast();

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [classSubjects, setClassSubjects] = useState<ClassSubjectItem[]>([]);
  const [resultEntryMode, setResultEntryMode] = useState<
    "CLASS_TEACHER" | "SUBJECT_TEACHER" | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [showPastAllocations, setShowPastAllocations] = useState(false);
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});

  // Create Teacher modal (unified teacher account — responsibilities assigned independently)
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [teacherUsername, setTeacherUsername] = useState("");
  const [teacherUsernameValid, setTeacherUsernameValid] = useState(true);
  const [teacherEmail, setTeacherEmail] = useState("");
  const [tempPass, setTempPass] = useState("");

  // Assign Class Teacher state (no pre-selected defaults, no Class Arm)
  const [ctaTeacherId, setCtaTeacherId] = useState("");
  const [ctaSessionId, setCtaSessionId] = useState("");
  const [ctaClassId, setCtaClassId] = useState("");

  // Assign Subject Teacher state (no pre-selected defaults)
  const [stTeacherId, setStTeacherId] = useState("");
  const [stClassSubjectId, setStClassSubjectId] = useState("");

  // Reset Password modal
  const [resetTarget, setResetTarget] = useState<{
    accountId: string;
    fullName: string;
    username: string;
  } | null>(null);
  const [resetPassword, setResetPassword] = useState("");

  const refreshData = useCallback(async (branchId?: string | null) => {
    const [tRes, sRes, cRes, csRes, settingsRes] = await Promise.all([
      apiFetch<{ teachers: TeacherRow[] }>("/api/v1/teachers"),
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
      apiFetch<{ classSubjects: ClassSubjectItem[] }>("/api/v1/academics/class-subjects"),
      branchId
        ? apiFetch<{ settings: { resultEntryMode: "CLASS_TEACHER" | "SUBJECT_TEACHER" } }>(
            `/api/v1/branches/${branchId}/settings`,
          ).catch(() => null)
        : Promise.resolve(null),
    ]);
    setTeachers(tRes.teachers);
    setSessions(sRes.sessions);
    setClasses(cRes.classes);
    setClassSubjects(csRes.classSubjects);
    const activeSessions = sRes.sessions.filter((s) => s.status === "ACTIVE");
    const defaultSessionId = activeSessions[0]?.id ?? sRes.sessions[0]?.id ?? "";
    setCtaSessionId((prev) =>
      prev && (activeSessions.length > 0 ? activeSessions : sRes.sessions).some((s) => s.id === prev)
        ? prev
        : defaultSessionId,
    );
    if (settingsRes?.settings) {
      setResultEntryMode(settingsRes.settings.resultEntryMode);
    }
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        await refreshData(res.account.branchId);
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, refreshData]);

  const handleCreateTeacher = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{ account: { username: string } }>("/api/v1/teachers", {
        method: "POST",
        body: JSON.stringify({
          fullName: fullName.trim(),
          ...(teacherUsername.trim() ? { username: teacherUsername.trim() } : {}),
          ...(teacherEmail.trim() ? { email: teacherEmail.trim() } : {}),
          password: tempPass,
          roleNames: ["Class Teacher", "Subject Teacher"],
        }),
      });
      setFullName("");
      setTeacherUsername("");
      setTeacherEmail("");
      setTempPass("");
      setAddModalOpen(false);
      feedback.success(`Teacher onboarded cleanly (${res.account.username}).`);
      await refreshData(account?.branchId);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to create teacher");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignClassTeacher = async (e: FormEvent) => {
    e.preventDefault();
    if (!ctaTeacherId || !ctaSessionId || !ctaClassId) return;
    setSubmitting(true);
    try {
      await apiFetch("/api/v1/teachers/class-assignments", {
        method: "POST",
        body: JSON.stringify({
          teacherProfileId: ctaTeacherId,
          academicSessionId: ctaSessionId,
          schoolClassId: ctaClassId,
          classArmId: null,
          effectiveFrom: new Date().toISOString().slice(0, 10),
        }),
      });
      const teacherName = teachers.find((t) => t.id === ctaTeacherId)?.account.fullName ?? "Teacher";
      const className = classes.find((c) => c.id === ctaClassId)?.name ?? "class";
      feedback.success(`Assigned ${teacherName} as Class Teacher for ${className}.`);
      setCtaTeacherId("");
      setCtaClassId("");
      await refreshData(account?.branchId);
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to assign Class Teacher",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignSubjectTeacher = async (e: FormEvent) => {
    e.preventDefault();
    if (!stTeacherId || !stClassSubjectId) return;
    setSubmitting(true);
    try {
      await apiFetch("/api/v1/teachers/teaching-assignments", {
        method: "POST",
        body: JSON.stringify({
          teacherProfileId: stTeacherId,
          classSubjectId: stClassSubjectId,
          effectiveFrom: new Date().toISOString().slice(0, 10),
        }),
      });
      const teacherName = teachers.find((t) => t.id === stTeacherId)?.account.fullName ?? "Teacher";
      const cs = classSubjects.find((item) => item.id === stClassSubjectId);
      feedback.success(
        `Assigned ${teacherName} to ${
          cs ? `${cs.schoolClass.name} · ${cs.subject.name}` : "subject"
        }.`,
      );
      setStTeacherId("");
      setStClassSubjectId("");
      await refreshData(account?.branchId);
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to assign Subject Teacher",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleEndClassAssignment = async (assignmentId: string, label: string) => {
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/teachers/class-assignments/${assignmentId}/end`, {
        method: "POST",
        body: JSON.stringify({
          effectiveTo: new Date().toISOString().slice(0, 10),
        }),
      });
      feedback.success(`Ended Class Teacher assignment (${label}).`);
      await refreshData(account?.branchId);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to end assignment");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEndSubjectAssignment = async (assignmentId: string, label: string) => {
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/teachers/teaching-assignments/${assignmentId}/end`, {
        method: "POST",
        body: JSON.stringify({
          effectiveTo: new Date().toISOString().slice(0, 10),
        }),
      });
      feedback.success(`Ended subject assignment (${label}).`);
      await refreshData(account?.branchId);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to end assignment");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleTeacherStatus = async (accountId: string, name: string, current: string) => {
    const nextStatus = current === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/accounts/${accountId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      feedback.success(`${name} is now ${nextStatus}.`);
      await refreshData(account?.branchId);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to update status");
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetTeacherPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget || resetPassword.length < 8) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/accounts/${resetTarget.accountId}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ password: resetPassword }),
      });
      feedback.success(`Password updated for ${resetTarget.fullName}.`);
      setResetTarget(null);
      setResetPassword("");
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to reset password");
    } finally {
      setSubmitting(false);
    }
  };

  const classAssignmentHolders = new Map<
    string,
    { assignmentId: string; teacherId: string; teacherName: string }
  >();
  for (const t of teachers) {
    for (const a of t.classTeacherAssignments) {
      classAssignmentHolders.set(`${a.academicSession.id}:${a.schoolClass.id}`, {
        assignmentId: a.id,
        teacherId: t.id,
        teacherName: t.account.fullName,
      });
    }
  }

  const subjectAssignmentHolders = new Map<
    string,
    { assignmentId: string; teacherId: string; teacherName: string }
  >();
  for (const t of teachers) {
    for (const a of t.teachingAssignments) {
      subjectAssignmentHolders.set(a.classSubject.id, {
        assignmentId: a.id,
        teacherId: t.id,
        teacherName: t.account.fullName,
      });
    }
  }

  const effectiveEntryMode =
    resultEntryMode ?? account?.branchResultEntryMode ?? "SUBJECT_TEACHER";
  const isSubjectTeacherMode = effectiveEntryMode === "SUBJECT_TEACHER";

  const selectedClassHolder =
    ctaSessionId && ctaClassId
      ? classAssignmentHolders.get(`${ctaSessionId}:${ctaClassId}`) ?? null
      : null;
  const selectedSubjectHolder = stClassSubjectId
    ? subjectAssignmentHolders.get(stClassSubjectId) ?? null
    : null;

  const activeBranchSessionId =
    sessions.find((s) => s.status === "ACTIVE")?.id ?? null;

  const isCurrentSessionId = (sessionId?: string | null, status?: string | null) =>
    activeBranchSessionId
      ? sessionId === activeBranchSessionId
      : status !== "COMPLETED";

  const scopedClassSubjectsForAssign = activeBranchSessionId
    ? classSubjects.filter((cs) => cs.academicSession.id === activeBranchSessionId)
    : classSubjects;

  const activeTeachers = teachers.filter((t) => t.account.status === "ACTIVE").length;
  const classTeacherHolders = teachers.filter((t) =>
    t.classTeacherAssignments.some((a) =>
      isCurrentSessionId(a.academicSession.id, a.academicSession.status),
    ),
  ).length;
  const subjectTeacherHolders = teachers.filter((t) =>
    t.teachingAssignments.some((a) =>
      isCurrentSessionId(
        a.classSubject.academicSession?.id,
        a.classSubject.academicSession?.status,
      ),
    ),
  ).length;

  const canAssignTeachers = Boolean(
    account?.permissions.includes("teachers.assign") ||
      account?.permissions.includes("platform.organizations.manage"),
  );
  const canCreateTeacher = Boolean(
    account?.permissions.includes("teachers.create") ||
      account?.permissions.includes("platform.organizations.manage"),
  );
  const canSuspendAccount = Boolean(account?.permissions.includes("accounts.suspend"));
  const canEditAccount = Boolean(account?.permissions.includes("accounts.update"));

  const effectiveRoleFilter =
    !isSubjectTeacherMode && (roleFilter === "ST" || roleFilter === "BOTH")
      ? "ALL"
      : roleFilter;

  const filteredTeachers = teachers.filter((t) => {
    const matchesSearch =
      !search ||
      t.account.fullName.toLowerCase().includes(search.toLowerCase()) ||
      t.account.username.toLowerCase().includes(search.toLowerCase());
    const hasCt = t.classTeacherAssignments.some((a) =>
      isCurrentSessionId(a.academicSession.id, a.academicSession.status),
    );
    const hasSt = t.teachingAssignments.some((a) =>
      isCurrentSessionId(
        a.classSubject.academicSession?.id,
        a.classSubject.academicSession?.status,
      ),
    );
    const matchesRole =
      effectiveRoleFilter === "ALL" ||
      (effectiveRoleFilter === "CT" && hasCt) ||
      (effectiveRoleFilter === "ST" && hasSt) ||
      (effectiveRoleFilter === "BOTH" && hasCt && hasSt);
    return matchesSearch && matchesRole;
  });

  const teachersPagination = usePagination(filteredTeachers, 10);

  return (
    <AppShell activeNav="teachers" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Teachers"]}
        title="Teachers"
        subtitle={
          isSubjectTeacherMode
            ? "Onboard active teaching accounts and manage Class Teacher & Subject Teacher assignments."
            : "Onboard active teaching accounts and manage Class Teacher assignments."
        }
        actions={
          canCreateTeacher ? (
            <PrimaryButton
              type="button"
              onClick={() => {
                setFullName("");
                setTeacherUsername("");
                setTeacherEmail("");
                setTempPass("");
                setAddModalOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Teacher</span>
            </PrimaryButton>
          ) : undefined
        }
      />

      {/* Stitch KPI Summary */}
      <section
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          isSubjectTeacherMode ? "lg:grid-cols-4" : "lg:grid-cols-3"
        } gap-4`}
      >
        <KpiCard
          label="Total Teachers"
          value={teachers.length}
          subtext="Branch teaching accounts"
          icon={<Users className="w-4 h-4" />}
        />
        <KpiCard
          label="Active Teachers"
          value={activeTeachers}
          subtext={`${teachers.length - activeTeachers} inactive`}
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Class Teachers"
          value={classTeacherHolders}
          subtext={
            isSubjectTeacherMode
              ? "May also hold subject assignments"
              : "Assigned class overseers"
          }
          icon={<UserCheck className="w-4 h-4" />}
          tone="info"
        />
        {isSubjectTeacherMode && (
          <KpiCard
            label="Subject Teachers"
            value={subjectTeacherHolders}
            subtext="Independent subject allocations"
            icon={<BookOpen className="w-4 h-4" />}
          />
        )}
      </section>

      {loading ? (
        <InlineLoadingState label="Loading teachers..." />
      ) : (
        <div className="space-y-6">
          {/* Assignment Forms Row */}
          {canAssignTeachers && (
            <div
              className={`grid grid-cols-1 ${isSubjectTeacherMode ? "lg:grid-cols-2" : ""} gap-6`}
            >
              <SectionCard
                title="Assign Class Teacher Responsibility"
                description="Assign one primary Class Teacher per class and academic session for oversight and review."
              >
                <form onSubmit={handleAssignClassTeacher} className="space-y-3.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-semibold block">Teacher</label>
                      <select
                        required
                        value={ctaTeacherId}
                        onChange={(e) => setCtaTeacherId(e.target.value)}
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      >
                        <option value="">Select teacher...</option>
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.account.fullName}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold block">Academic Session</label>
                      <select
                        required
                        value={ctaSessionId}
                        onChange={(e) => setCtaSessionId(e.target.value)}
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      >
                        {(() => {
                          const activeSessions = sessions.filter((s) => s.status === "ACTIVE");
                          const selectable = activeSessions.length > 0 ? activeSessions : sessions;
                          return (
                            <>
                              {selectable.length === 0 && (
                                <option value="">No active session...</option>
                              )}
                              {selectable.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name} ({s.status})
                                </option>
                              ))}
                            </>
                          );
                        })()}
                      </select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold block">Class</label>
                    <select
                      required
                      disabled={!ctaSessionId}
                      value={ctaClassId}
                      onChange={(e) => setCtaClassId(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-50"
                    >
                      <option value="">
                        {ctaSessionId ? "Select class..." : "Select academic session first"}
                      </option>
                      {classes.map((c) => {
                        const holder = ctaSessionId
                          ? classAssignmentHolders.get(`${ctaSessionId}:${c.id}`)
                          : undefined;
                        return (
                          <option key={c.id} value={c.id}>
                            {c.name} — {holder ? `Assigned to ${holder.teacherName}` : "Unassigned"}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {ctaSessionId && ctaClassId && (
                    <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 flex flex-wrap items-center justify-between gap-2">
                      {selectedClassHolder ? (
                        <>
                          <span className="text-[var(--text-muted)]">
                            Currently assigned to{" "}
                            <strong className="text-[var(--text-primary)]">
                              {selectedClassHolder.teacherName}
                            </strong>
                            . End that assignment first to reassign.
                          </span>
                          <SecondaryButton
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              void handleEndClassAssignment(
                                selectedClassHolder.assignmentId,
                                selectedClassHolder.teacherName,
                              )
                            }
                            className="py-1 px-2.5 text-[11px]"
                          >
                            End Current Assignment
                          </SecondaryButton>
                        </>
                      ) : (
                        <span className="text-[var(--status-success)] font-medium">
                          Class is currently unassigned for this session — ready to assign.
                        </span>
                      )}
                    </div>
                  )}

                  <PrimaryButton
                    type="submit"
                    disabled={
                      submitting ||
                      !ctaTeacherId ||
                      !ctaSessionId ||
                      !ctaClassId ||
                      Boolean(selectedClassHolder)
                    }
                    disabledReason={
                      sessions.length === 0
                        ? "Create an academic session and term first."
                        : classes.length === 0
                          ? "Create at least one class first."
                          : teachers.length === 0
                            ? "Add a teacher first."
                            : selectedClassHolder
                              ? "End the current class teacher assignment first."
                              : "Select a teacher, session, and class."
                    }
                  >
                    {submitting ? "Assigning..." : "Assign Class Teacher"}
                  </PrimaryButton>
                </form>
              </SectionCard>

              {isSubjectTeacherMode && (
                <SectionCard
                  title="Assign Subject Teaching Responsibility"
                  description="Assign a teacher to a class subject offering for score entry and submission."
                  actions={
                    resultEntryMode ? (
                      <StatusBadge tone="info">
                        Active in SUBJECT_TEACHER mode
                      </StatusBadge>
                    ) : undefined
                  }
                >
                  <form onSubmit={handleAssignSubjectTeacher} className="space-y-3.5 text-xs">
                    <div className="space-y-1">
                      <label className="font-semibold block">Teacher</label>
                      <select
                        required
                        value={stTeacherId}
                        onChange={(e) => setStTeacherId(e.target.value)}
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      >
                        <option value="">Select teacher...</option>
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.account.fullName}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold block">Class &amp; Subject</label>
                    <select
                      required
                      value={stClassSubjectId}
                      onChange={(e) => setStClassSubjectId(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    >
                      <option value="">Select class &amp; subject...</option>
                      {scopedClassSubjectsForAssign.map((cs) => {
                        const holder = subjectAssignmentHolders.get(cs.id);
                        return (
                          <option key={cs.id} value={cs.id}>
                            {cs.schoolClass.name} · {cs.subject.name} ({cs.academicSession.name}) —{" "}
                            {holder ? `Assigned to ${holder.teacherName}` : "Unassigned"}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  {stClassSubjectId && (
                    <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 flex flex-wrap items-center justify-between gap-2">
                      {selectedSubjectHolder ? (
                        <>
                          <span className="text-[var(--text-muted)]">
                            Currently assigned to{" "}
                            <strong className="text-[var(--text-primary)]">
                              {selectedSubjectHolder.teacherName}
                            </strong>
                            . End that assignment first to reassign.
                          </span>
                          <SecondaryButton
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              void handleEndSubjectAssignment(
                                selectedSubjectHolder.assignmentId,
                                selectedSubjectHolder.teacherName,
                              )
                            }
                            className="py-1 px-2.5 text-[11px]"
                          >
                            End Current Assignment
                          </SecondaryButton>
                        </>
                      ) : (
                        <span className="text-[var(--status-success)] font-medium">
                          Subject is currently unassigned — ready to assign.
                        </span>
                      )}
                    </div>
                  )}

                  <PrimaryButton
                    type="submit"
                    disabled={
                      submitting || !stTeacherId || !stClassSubjectId || Boolean(selectedSubjectHolder)
                    }
                    disabledReason={
                      classSubjects.length === 0
                        ? "Create an academic session & term and add subjects to classes first."
                        : teachers.length === 0
                          ? "Add a teacher first."
                          : selectedSubjectHolder
                            ? "End the current subject assignment first."
                            : "Select a teacher and class subject."
                    }
                  >
                    {submitting ? "Assigning..." : "Assign Subject Teacher"}
                  </PrimaryButton>
                </form>
              </SectionCard>
              )}
            </div>
          )}

          <SectionCard
            title={`Teacher Directory (${filteredTeachers.length})`}
            description={
              isSubjectTeacherMode
                ? "View and remove individual class or subject assignments or manage teacher accounts."
                : "View and remove class teacher assignments or manage teacher accounts."
            }
            noPadding
            actions={
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <div className="relative flex-1 min-w-[200px] sm:w-56 sm:flex-none">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search teacher or username..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                  />
                </div>
                <select
                  aria-label="Filter by responsibility"
                  value={!isSubjectTeacherMode && (roleFilter === "ST" || roleFilter === "BOTH") ? "ALL" : roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                >
                  <option value="ALL">Responsibility: All</option>
                  <option value="CT">Class Teachers</option>
                  {isSubjectTeacherMode && <option value="ST">Subject Teachers</option>}
                  {isSubjectTeacherMode && (
                    <option value="BOTH">Class &amp; Subject Teachers</option>
                  )}
                </select>
                <button
                  type="button"
                  onClick={() => setShowPastAllocations((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-[var(--radius-md)] border text-xs font-medium transition-colors ${
                    showPastAllocations
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {showPastAllocations ? "Showing Past Sessions" : "Current Session Only"}
                </button>
              </div>
            }
          >
            {filteredTeachers.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Users className="w-5 h-5" />}
                  title="No matching teachers"
                  description="Add a teacher account or adjust your search filter."
                  action={
                    canCreateTeacher ? (
                      <PrimaryButton type="button" onClick={() => setAddModalOpen(true)}>
                        Add Teacher
                      </PrimaryButton>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)]">
                {teachersPagination.paginatedItems.map((t) => {
                  const visibleClassAssignments = showPastAllocations
                    ? t.classTeacherAssignments
                    : t.classTeacherAssignments.filter(
                        (a) => a.academicSession.status !== "COMPLETED",
                      );
                  const hiddenPastClassesCount =
                    t.classTeacherAssignments.length - visibleClassAssignments.length;

                  const visibleSubjectAssignments = showPastAllocations
                    ? t.teachingAssignments
                    : t.teachingAssignments.filter(
                        (a) => a.classSubject.academicSession?.status !== "COMPLETED",
                      );
                  const hiddenPastSubjectsCount =
                    t.teachingAssignments.length - visibleSubjectAssignments.length;

                  const SUBJECT_PREVIEW_LIMIT = 6;
                  const isExpanded = Boolean(expandedSubjects[t.id]);
                  const shownSubjects = isExpanded
                    ? visibleSubjectAssignments
                    : visibleSubjectAssignments.slice(0, SUBJECT_PREVIEW_LIMIT);
                  const overflowCount = visibleSubjectAssignments.length - shownSubjects.length;

                  const actionItems: RowActionItem[] = [];
                  if (canEditAccount) {
                    actionItems.push({
                      label: "Reset Password",
                      icon: <KeyRound className="w-3.5 h-3.5" />,
                      onClick: () => {
                        setResetTarget({
                          accountId: t.account.id,
                          fullName: t.account.fullName,
                          username: t.account.username,
                        });
                        setResetPassword("");
                      },
                    });
                  }
                  if (canSuspendAccount) {
                    const isSuspended = t.account.status === "SUSPENDED";
                    actionItems.push({
                      label: isSuspended ? "Activate" : "Suspend",
                      tone: isSuspended ? "success" : "warning",
                      onClick: () =>
                        void handleToggleTeacherStatus(
                          t.account.id,
                          t.account.fullName,
                          t.account.status,
                        ),
                    });
                  }

                  return (
                    <div
                      key={t.id}
                      className="p-4 sm:px-5 sm:py-4 hover:bg-[var(--bg-surface-container)]/35 transition-colors space-y-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold text-sm">{t.account.fullName}</p>
                            <StatusBadge status={t.account.status} dot>
                              {t.account.status}
                            </StatusBadge>
                          </div>
                          <p className="text-xs font-mono-tabular text-[var(--text-muted)] mt-0.5 truncate">
                            {t.account.username}
                            {t.account.email ? ` · ${t.account.email}` : ""}
                          </p>
                        </div>
                        <RowActionMenu
                          items={actionItems}
                          label={`Actions for ${t.account.fullName}`}
                          disabled={submitting}
                        />
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1">
                        <div
                          className={
                            isSubjectTeacherMode ? "lg:col-span-4 space-y-1.5" : "lg:col-span-12 space-y-1.5"
                          }
                        >
                          <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                            Class Assignments ({visibleClassAssignments.length})
                          </p>
                          {visibleClassAssignments.length > 0 ? (
                            <div className="flex flex-wrap gap-1.5">
                              {visibleClassAssignments.map((a) => {
                                const isCompleted = a.academicSession.status === "COMPLETED";
                                return (
                                  <span
                                    key={a.id}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-sm)] text-[11px] font-semibold ${
                                      isCompleted
                                        ? "bg-[var(--bg-surface-container)] text-[var(--text-muted)] border border-[var(--border-subtle)]"
                                        : "bg-[var(--status-info-bg)] text-[var(--status-info)]"
                                    }`}
                                  >
                                    <span>
                                      {isCompleted ? "Prev: " : ""}
                                      {a.schoolClass.name} ({a.academicSession.name})
                                    </span>
                                    {canAssignTeachers && !isCompleted && (
                                      <button
                                        type="button"
                                        aria-label={`End class assignment ${a.schoolClass.name}`}
                                        disabled={submitting}
                                        onClick={() =>
                                          void handleEndClassAssignment(a.id, a.schoolClass.name)
                                        }
                                        className="hover:opacity-75 disabled:opacity-40"
                                      >
                                        <X className="w-3 h-3" />
                                      </button>
                                    )}
                                  </span>
                                );
                              })}
                            </div>
                          ) : (
                            <p className="text-xs text-[var(--text-muted)]">
                              {hiddenPastClassesCount > 0
                                ? `None active (${hiddenPastClassesCount} past)`
                                : "No class assignment"}
                            </p>
                          )}
                        </div>

                        {isSubjectTeacherMode && (
                          <div className="lg:col-span-8 space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                                Subject Allocations ({visibleSubjectAssignments.length})
                              </p>
                              {visibleSubjectAssignments.length > SUBJECT_PREVIEW_LIMIT && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedSubjects((prev) => ({
                                      ...prev,
                                      [t.id]: !prev[t.id],
                                    }))
                                  }
                                  className="text-[11px] font-semibold text-[var(--brand-primary)] hover:underline"
                                >
                                  {isExpanded
                                    ? "Show less"
                                    : `Show all (${visibleSubjectAssignments.length})`}
                                </button>
                              )}
                            </div>
                            {visibleSubjectAssignments.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {shownSubjects.map((a) => {
                                  const isCompleted =
                                    a.classSubject.academicSession?.status === "COMPLETED";
                                  return (
                                    <span
                                      key={a.id}
                                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] text-[11px] font-medium ${
                                        isCompleted
                                          ? "bg-[var(--bg-canvas)] text-[var(--text-muted)]"
                                          : "bg-[var(--bg-surface-container)]"
                                      }`}
                                    >
                                      <span>
                                        {isCompleted ? "Prev: " : ""}
                                        {a.classSubject.schoolClass.name} ·{" "}
                                        {a.classSubject.subject.name}
                                        {isCompleted && a.classSubject.academicSession
                                          ? ` (${a.classSubject.academicSession.name})`
                                          : ""}
                                      </span>
                                      {canAssignTeachers && !isCompleted && (
                                        <button
                                          type="button"
                                          aria-label={`End subject assignment ${a.classSubject.subject.name}`}
                                          disabled={submitting}
                                          onClick={() =>
                                            void handleEndSubjectAssignment(
                                              a.id,
                                              `${a.classSubject.schoolClass.name} ${a.classSubject.subject.name}`,
                                            )
                                          }
                                          className="text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      )}
                                    </span>
                                  );
                                })}
                                {overflowCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedSubjects((prev) => ({
                                        ...prev,
                                        [t.id]: true,
                                      }))
                                    }
                                    className="px-2 py-0.5 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-strong)] text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                                  >
                                    +{overflowCount} more
                                  </button>
                                )}
                              </div>
                            ) : (
                              <p className="text-xs text-[var(--text-muted)]">
                                {hiddenPastSubjectsCount > 0
                                  ? `None active (${hiddenPastSubjectsCount} past)`
                                  : "No subject allocation"}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            <TablePagination
              page={teachersPagination.page}
              pageSize={teachersPagination.pageSize}
              totalItems={teachersPagination.totalItems}
              totalPages={teachersPagination.totalPages}
              startItem={teachersPagination.startItem}
              endItem={teachersPagination.endItem}
              onPageChange={teachersPagination.setPage}
              onPageSizeChange={teachersPagination.setPageSize}
            />
          </SectionCard>
        </div>
      )}

      <ModalDialog
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Onboard Teacher Account"
        subtitle="Creates an active teacher account ready for class and subject assignments."
      >
        <form onSubmit={handleCreateTeacher} autoComplete="off" className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Mrs. Grace Okafor"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <UsernameInput
            value={teacherUsername}
            onChange={setTeacherUsername}
            onAvailabilityChange={setTeacherUsernameValid}
          />
          <div className="space-y-1">
            <label className="text-xs font-semibold">Email (Optional — for sign-in)</label>
            <input
              type="email"
              autoComplete="off"
              value={teacherEmail}
              onChange={(e) => setTeacherEmail(e.target.value)}
              placeholder="teacher@school.edu.ng"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Password (min 8 chars)</label>
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={tempPass}
              onChange={(e) => setTempPass(e.target.value)}
              placeholder="Min 8 characters"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setAddModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submitting || !teacherUsernameValid || !fullName.trim() || tempPass.length < 8}
            >
              {submitting ? "Creating..." : "Create Teacher"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title="Reset Teacher Password"
        subtitle={resetTarget ? `${resetTarget.fullName} (${resetTarget.username})` : undefined}
      >
        <form onSubmit={handleResetTeacherPassword} autoComplete="off" className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">New Password (min 8 chars)</label>
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              placeholder="Min 8 characters"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setResetTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submitting || resetPassword.length < 8}
            >
              {submitting ? "Updating..." : "Update Password"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
