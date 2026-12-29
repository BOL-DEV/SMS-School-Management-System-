"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { computeCompetitionPositions, evaluateGradingScale } from "@bolxolve/utils";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Edit3,
  GraduationCap,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  TrendingUp,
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
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";
import { UsernameInput } from "@/components/ui/username-input";
import {
  formatActionLabel,
  formatShortDate,
  type TeacherWorkspaceDto,
} from "@/components/teacher/teacher-types";
import {
  buildTeacherHref,
  buildTeacherWorkspaceApiPath,
  TeacherSessionSwitcher,
} from "@/components/teacher/session-switcher";
import { InlineResultSheet } from "@/components/teacher/inline-result-sheet";

type ScopedStudentItem = TeacherWorkspaceDto["scopedStudents"][number];

function describeSubjectResultProgress(sub: {
  sheetStatus: string;
  scoredCount: number;
  totalRows: number;
}): { label: string; tone: "success" | "warning" | "info" | "neutral" } {
  if (sub.sheetStatus === "PUBLISHED") {
    return { label: "Published", tone: "success" };
  }
  if (sub.sheetStatus === "UNDER_BRANCH_REVIEW") {
    return { label: "Under Approval", tone: "warning" };
  }
  if (sub.sheetStatus === "NOT_STARTED" || (sub.sheetStatus === "DRAFT" && sub.scoredCount === 0)) {
    return { label: "Not Inputted", tone: "neutral" };
  }
  return { label: "Draft In Progress", tone: "info" };
}

function TeacherClassesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [workspace, setWorkspace] = useState<TeacherWorkspaceDto | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState(
    () => searchParams.get("sessionId") ?? "",
  );
  const selectedSessionRef = useRef(selectedSessionId);
  selectedSessionRef.current = selectedSessionId;
  const initialTabParam = searchParams.get("tab");
  const [activeTab, setActiveTab] = useState<"students" | "subjects" | "results" | "activity">(
    initialTabParam === "subjects" ||
      initialTabParam === "results" ||
      initialTabParam === "activity"
      ? initialTabParam
      : "students",
  );
  const [activeSheetSubjectId, setActiveSheetSubjectId] = useState<string | null>(
    searchParams.get("classSubjectId"),
  );
  const [studentSearch, setStudentSearch] = useState("");
  const [selectedStudent, setSelectedStudent] = useState<ScopedStudentItem | null>(null);
  const [selectedResultStudent, setSelectedResultStudent] = useState<ScopedStudentItem | null>(null);
  const [resultsTermFilter, setResultsTermFilter] = useState<string>("cumulative");

  const [admitOpen, setAdmitOpen] = useState(false);
  const [admNo, setAdmNo] = useState("");
  const [gender, setGender] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [submittingStudent, setSubmittingStudent] = useState(false);

  const [addSubjectOpen, setAddSubjectOpen] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState("");
  const [submittingSubject, setSubmittingSubject] = useState(false);
  const [editSubjectTarget, setEditSubjectTarget] = useState<{
    subjectId: string;
    initialName: string;
  } | null>(null);
  const [editSubjectName, setEditSubjectName] = useState("");
  const [savingEditSubject, setSavingEditSubject] = useState(false);
  const [editClassOpen, setEditClassOpen] = useState(false);
  const [editClassName, setEditClassName] = useState("");
  const [savingEditClass, setSavingEditClass] = useState(false);
  const [removingCsId, setRemovingCsId] = useState<string | null>(null);
  const [releasing, setReleasing] = useState(false);
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  // Class Teacher edit student profile + portal login state
  const [editFirstName, setEditFirstName] = useState("");
  const [editLastName, setEditLastName] = useState("");
  const [editGender, setEditGender] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editUsername, setEditUsername] = useState("");
  const [editUsernameValid, setEditUsernameValid] = useState(true);
  const [editPassword, setEditPassword] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);
  const [withdrawingStudent, setWithdrawingStudent] = useState(false);
  const [confirmDeleteStudent, setConfirmDeleteStudent] = useState(false);
  const [deletingStudent, setDeletingStudent] = useState(false);

  const openStudentProfileModal = (st: ScopedStudentItem) => {
    setSelectedStudent(st);
    setEditFirstName(st.firstName ?? "");
    setEditLastName(st.lastName ?? "");
    setEditGender(st.gender ?? "");
    setEditEmail(st.email ?? "");
    setEditUsername(st.portalAccount?.username ?? "");
    setEditUsernameValid(true);
    setEditPassword("");
    setConfirmWithdraw(false);
    setConfirmDeleteStudent(false);
  };

  const hasStudentProfileChanges = useMemo(() => {
    if (!selectedStudent) return false;
    const bioChanged =
      editFirstName.trim() !== selectedStudent.firstName ||
      editLastName.trim() !== selectedStudent.lastName ||
      (editGender || null) !== (selectedStudent.gender || null) ||
      (editEmail.trim() || null) !== (selectedStudent.email || null);
    const nextUsername = editUsername.trim().toLowerCase();
    const existingUsername = selectedStudent.portalAccount?.username ?? "";
    const usernameChanged = nextUsername !== existingUsername;
    const passwordEntered = editPassword.length > 0;
    return bioChanged || usernameChanged || passwordEntered;
  }, [
    selectedStudent,
    editFirstName,
    editLastName,
    editGender,
    editEmail,
    editUsername,
    editPassword,
  ]);

  const handleSaveStudentProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedStudent || !hasStudentProfileChanges) return;
    setSavingProfile(true);
    setError(null);
    setNotice(null);
    try {
      const bioPayload: Record<string, string | null> = {};
      if (editFirstName.trim() !== selectedStudent.firstName) {
        bioPayload.firstName = editFirstName.trim();
      }
      if (editLastName.trim() !== selectedStudent.lastName) {
        bioPayload.lastName = editLastName.trim();
      }
      if ((editGender || null) !== (selectedStudent.gender || null)) {
        bioPayload.gender = editGender || null;
      }
      if ((editEmail.trim() || null) !== (selectedStudent.email || null)) {
        bioPayload.email = editEmail.trim() || null;
      }

      if (Object.keys(bioPayload).length > 0) {
        await apiFetch(`/api/v1/students/${selectedStudent.studentId}`, {
          method: "PATCH",
          body: JSON.stringify(bioPayload),
        });
      }

      const nextUsername = editUsername.trim().toLowerCase();
      const existingUsername = selectedStudent.portalAccount?.username ?? "";
      const hasPortal = Boolean(selectedStudent.portalAccount);
      const usernameChanged = nextUsername !== existingUsername;
      const hasNewPassword = editPassword.length >= 8;

      if (!hasPortal && hasNewPassword) {
        await apiFetch(`/api/v1/portal/students/${selectedStudent.studentId}/credentials`, {
          method: "PUT",
          body: JSON.stringify({
            ...(nextUsername ? { username: nextUsername } : {}),
            password: editPassword,
          }),
        });
      } else if (hasPortal && (usernameChanged || hasNewPassword)) {
        await apiFetch(`/api/v1/portal/students/${selectedStudent.studentId}/credentials`, {
          method: "PUT",
          body: JSON.stringify({
            ...(usernameChanged && nextUsername ? { username: nextUsername } : {}),
            ...(hasNewPassword ? { password: editPassword } : {}),
          }),
        });
      } else if (!hasPortal && nextUsername && !hasNewPassword) {
        setError("Enter a password (min 8 characters) to create the student portal login.");
        setSavingProfile(false);
        return;
      }

      setNotice(`Saved changes for ${editLastName.trim()} ${editFirstName.trim()}.`);
      setSelectedStudent(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save student changes");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleWithdrawStudent = async () => {
    if (!selectedStudent) return;
    setWithdrawingStudent(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/students/enrollments/${selectedStudent.enrollmentId}/withdraw`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setNotice(
        `${selectedStudent.fullName} withdrawn from ${selectedStudent.className}. Historical records remain preserved.`,
      );
      setSelectedStudent(null);
      setConfirmWithdraw(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to withdraw student");
    } finally {
      setWithdrawingStudent(false);
    }
  };

  const handleDeleteClassStudent = async () => {
    if (!selectedStudent) return;
    setDeletingStudent(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/students/${selectedStudent.studentId}`, {
        method: "DELETE",
      });
      setNotice(`Deleted student ${selectedStudent.fullName} (${selectedStudent.admissionNumber}).`);
      setSelectedStudent(null);
      setConfirmDeleteStudent(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to delete student");
    } finally {
      setDeletingStudent(false);
    }
  };

  const loadData = useCallback(async (sessionOverride?: string) => {
    const targetSid = sessionOverride !== undefined ? sessionOverride : selectedSessionRef.current;
    const ws = await apiFetch<TeacherWorkspaceDto>(
      buildTeacherWorkspaceApiPath(targetSid || undefined),
    );
    setWorkspace(ws);
    const resolvedSid = ws.activeSession?.id ?? "";
    selectedSessionRef.current = resolvedSid;
    setSelectedSessionId(resolvedSid);
  }, []);

  const handleSessionChange = async (nextSessionId: string) => {
    selectedSessionRef.current = nextSessionId;
    setSelectedSessionId(nextSessionId);
    setActiveSheetSubjectId(null);
    setSelectedStudent(null);
    setSelectedResultStudent(null);
    setResultsTermFilter("cumulative");
    setLoading(true);
    try {
      await loadData(nextSessionId);
    } catch (err) {
      if (err instanceof ApiClientError) setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        await loadData();
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, loadData]);

  // A teacher can manage only one Class Teacher assignment per session
  const activeAssignment = workspace?.profile.classTeacherAssignments[0] ?? null;
  const activeMetric = useMemo(
    () =>
      workspace?.classMetrics.find((m) => m.assignmentId === activeAssignment?.id) ?? null,
    [workspace, activeAssignment],
  );

  const classStudents = useMemo(() => {
    if (!workspace || !activeAssignment) return [];
    const q = studentSearch.trim().toLowerCase();
    return workspace.scopedStudents.filter(
      (st) =>
        st.schoolClassId === activeAssignment.schoolClass.id &&
        (!q ||
          st.fullName.toLowerCase().includes(q) ||
          st.admissionNumber.toLowerCase().includes(q)),
    );
  }, [workspace, activeAssignment, studentSearch]);

  const studentsPagination = usePagination(classStudents, 10);

  const handlePartialRelease = async () => {
    if (!activeAssignment || !workspace?.activeTerm?.id) return;
    setReleasing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ cards: Array<{ id: string }> }>("/api/v1/reports/class-release", {
        method: "POST",
        body: JSON.stringify({
          schoolClassId: activeAssignment.schoolClass.id,
          academicTermId: workspace.activeTerm.id,
        }),
      });
      setNotice(
        `Released available published results for ${activeAssignment.schoolClass.name} to ${res.cards.length} student(s).`,
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to release partial class results",
      );
    } finally {
      setReleasing(false);
    }
  };

  const handleRegisterClassStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeAssignment) return;
    setSubmittingStudent(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/students", {
        method: "POST",
        body: JSON.stringify({
          admissionNumber: admNo.trim(),
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          gender,
          initialEnrollment: {
            academicSessionId: activeAssignment.academicSession.id,
            schoolClassId: activeAssignment.schoolClass.id,
            classArmId: null,
            enrollmentDate: new Date().toISOString().slice(0, 10),
          },
        }),
      });
      setAdmNo("");
      setGender("");
      setFirstName("");
      setLastName("");
      setAdmitOpen(false);
      setNotice(`Registered student into ${activeAssignment.schoolClass.name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to register student");
    } finally {
      setSubmittingStudent(false);
    }
  };

  const handleCreateClassSubject = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeAssignment) return;
    const trimmed = newSubjectName.trim();
    if (trimmed.length < 2) return;
    setSubmittingSubject(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        subject: { id: string; name: string; code: string };
      }>("/api/v1/academics/classes/subjects", {
        method: "POST",
        body: JSON.stringify({
          subjectName: trimmed,
          academicSessionId: activeAssignment.academicSession.id,
          schoolClassIds: [activeAssignment.schoolClass.id],
        }),
      });
      setNewSubjectName("");
      setAddSubjectOpen(false);
      setNotice(`Added "${res.subject.name}" to ${activeAssignment.schoolClass.name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create class subject");
    } finally {
      setSubmittingSubject(false);
    }
  };

  const handleRemoveClassSubject = async (classSubjectId: string, subjectName: string) => {
    if (!activeAssignment) return;
    setRemovingCsId(classSubjectId);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/academics/class-subjects/${classSubjectId}`, {
        method: "DELETE",
      });
      setNotice(`Removed "${subjectName}" from ${activeAssignment.schoolClass.name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to remove class subject");
    } finally {
      setRemovingCsId(null);
    }
  };

  const handleSaveEditSubject = async (e: FormEvent) => {
    e.preventDefault();
    if (!editSubjectTarget) return;
    const trimmed = editSubjectName.trim();
    if (trimmed.length < 2 || trimmed === editSubjectTarget.initialName.trim()) return;
    setSavingEditSubject(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/academics/subjects/${editSubjectTarget.subjectId}`, {
        method: "PATCH",
        body: JSON.stringify({ name: trimmed }),
      });
      setNotice(`Updated subject to "${trimmed}".`);
      setEditSubjectTarget(null);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update subject");
    } finally {
      setSavingEditSubject(false);
    }
  };

  const handleSaveEditClass = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeAssignment) return;
    const trimmed = editClassName.trim();
    if (trimmed.length < 2 || trimmed === activeAssignment.schoolClass.name.trim()) return;
    setSavingEditClass(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/academics/classes/${activeAssignment.schoolClass.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: trimmed }),
      });
      setNotice(`Updated class name to "${trimmed}".`);
      setEditClassOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update class");
    } finally {
      setSavingEditClass(false);
    }
  };

  const canRegisterClassStudent = Boolean(
    account?.permissions.includes("students.enroll") ||
      account?.permissions.includes("students.create"),
  );

  const completionPct =
    activeMetric && activeMetric.subjectCount > 0
      ? Math.round((activeMetric.publishedSubjectCount / activeMetric.subjectCount) * 100)
      : 0;

  const isHistoricalSession = Boolean(workspace?.isHistoricalSession);
  const isClassTeacherMode = workspace
    ? workspace.branchSettings.resultEntryMode === "CLASS_TEACHER"
    : account?.branchResultEntryMode === "CLASS_TEACHER";
  const uploadWindowOpen = workspace?.branchSettings.resultUploadOpen ?? true;
  const activeTermStatus = workspace?.activeSession?.terms.find(
    (t) => t.id === workspace?.activeTerm?.id,
  )?.status;
  const isActiveTermCompleted = activeTermStatus === "COMPLETED";
  const canMutateClass = !isHistoricalSession;
  const teachingSubjectIds = useMemo(
    () => new Set(workspace?.profile.teachingAssignments.map((t) => t.classSubjectId) ?? []),
    [workspace],
  );
  const canEditSubjectSheet = (classSubjectId: string) =>
    !isHistoricalSession && (isClassTeacherMode || teachingSubjectIds.has(classSubjectId));

  const selectedSheetSubject = useMemo(
    () => activeMetric?.subjects.find((s) => s.classSubjectId === activeSheetSubjectId) ?? null,
    [activeMetric, activeSheetSubjectId],
  );

  const describeSheetActionLabel = (sub: {
    classSubjectId: string;
    sheetStatus: string;
  }): string => {
    const editableRole = canEditSubjectSheet(sub.classSubjectId);
    if (!workspace?.activeTerm || !editableRole || !uploadWindowOpen || isActiveTermCompleted) {
      return "View Scores";
    }
    if (sub.sheetStatus === "NOT_STARTED") {
      return "Upload Scores";
    }
    if (sub.sheetStatus === "UNDER_BRANCH_REVIEW") {
      return "View / Withdraw";
    }
    return "Edit Scores";
  };

  return (
    <AppShell activeNav="teacher-classes" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Teacher Workspace", "My Class"]}
        title={activeAssignment ? activeAssignment.schoolClass.name : "My Class"}
        subtitle={
          activeAssignment && workspace
            ? `${activeAssignment.academicSession.name}${
                isHistoricalSession
                  ? ""
                  : workspace.activeTerm
                    ? ` · ${workspace.activeTerm.name}`
                    : " · No active term yet"
              }`
            : "Class-wide academic oversight, subject progress, and student records."
        }
        meta={
          workspace ? (
            <div className="flex flex-wrap items-center gap-1.5">
              {activeAssignment && <StatusBadge tone="info">Class Teacher</StatusBadge>}
              {isHistoricalSession ? (
                <StatusBadge tone="warning" dot>
                  Previous Session · Read-Only
                </StatusBadge>
              ) : (
                <StatusBadge tone={uploadWindowOpen ? "success" : "warning"} dot>
                  Upload Window: {uploadWindowOpen ? "OPEN" : "CLOSED"}
                </StatusBadge>
              )}
            </div>
          ) : undefined
        }
        actions={
          workspace ? (
            <div className="flex flex-wrap items-center gap-2">
              {activeAssignment && canMutateClass && (
                <SecondaryButton
                  type="button"
                  onClick={() => {
                    setEditClassName(activeAssignment.schoolClass.name);
                    setEditClassOpen(true);
                  }}
                  className="py-1.5 px-3 text-xs"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit Class</span>
                </SecondaryButton>
              )}
              <TeacherSessionSwitcher
                workspace={workspace}
                selectedSessionId={selectedSessionId}
                onSessionChange={(sid) => void handleSessionChange(sid)}
              />
            </div>
          ) : undefined
        }
      />

      {loading ? (
        <InlineLoadingState label="Loading class workspace..." />
      ) : !activeAssignment ? (
        (() => {
          const pastClassSessions =
            workspace?.availableSessions?.filter(
              (s) => s.id !== workspace.activeSession?.id && s.classTeacherClasses.length > 0,
            ) ?? [];
          return (
            <EmptyState
              icon={<BookOpen className="w-5 h-5" />}
              title={`No Class Teacher assignment in ${workspace?.activeSession?.name ?? "this session"}`}
              description={
                pastClassSessions.length > 0
                  ? `You are not assigned as Class Teacher in ${workspace?.activeSession?.name ?? "this session"}, but you managed ${pastClassSessions[0].classTeacherClasses.join(", ")} in ${pastClassSessions[0].name}.`
                  : "Only teachers assigned as Class Teacher for a class see the Class Workspace."
              }
              action={
                pastClassSessions.length > 0 ? (
                  <PrimaryButton
                    type="button"
                    onClick={() => void handleSessionChange(pastClassSessions[0].id)}
                  >
                    View {pastClassSessions[0].name} · {pastClassSessions[0].classTeacherClasses[0]}
                  </PrimaryButton>
                ) : (workspace?.summary.subjectAssignments ?? 0) > 0 ? (
                  <a
                    href={buildTeacherHref(
                      "/teacher/subjects",
                      workspace?.activeSession?.id,
                      workspace?.branchActiveSessionId,
                    )}
                  >
                    <PrimaryButton type="button">Go to My Subjects</PrimaryButton>
                  </a>
                ) : undefined
              }
            />
          );
        })()
      ) : (
        <div className="space-y-4 sm:space-y-6">
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <KpiCard
              label="Total Students"
              value={activeMetric?.studentCount ?? 0}
              subtext="Active class roster"
              icon={<GraduationCap className="w-4 h-4" />}
            />
            <KpiCard
              label="Active Subjects"
              value={activeMetric?.subjectCount ?? 0}
              subtext="Offered in session"
              icon={<BookOpen className="w-4 h-4" />}
              tone="info"
            />
            <KpiCard
              label="Published Completion"
              value={`${completionPct}%`}
              subtext={`${activeMetric?.publishedSubjectCount ?? 0} of ${
                activeMetric?.subjectCount ?? 0
              } published`}
              icon={<CheckCircle2 className="w-4 h-4" />}
              tone="success"
            />
            <KpiCard
              label="Awaiting Branch Approval"
              value={activeMetric?.pendingBranchCount ?? 0}
              subtext="Submitted subject sheets"
              icon={<TrendingUp className="w-4 h-4" />}
            />
          </section>

          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
            {(
              [
                { id: "students", label: `Students (${activeMetric?.studentCount ?? 0})` },
                { id: "subjects", label: `Subjects (${activeMetric?.subjectCount ?? 0})` },
                { id: "results", label: "Results" },
                { id: "activity", label: "Activity History" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setActiveSheetSubjectId(null);
                }}
                className={`px-3.5 py-1.5 rounded-[var(--radius-md)] text-xs font-semibold transition-colors ${
                  activeTab === tab.id
                    ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
                    : "bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === "students" && (
            <SectionCard
              title={`${activeAssignment.schoolClass.name} Students (${classStudents.length})`}
              description="Students placed in your assigned class."
              noPadding
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-56">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder="Search name or admission #..."
                      className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                    />
                  </div>
                  {canMutateClass && canRegisterClassStudent && (
                    <PrimaryButton
                      type="button"
                      onClick={() => {
                        setAdmNo("");
                        setFirstName("");
                        setLastName("");
                        setAdmitOpen(true);
                      }}
                      className="py-1.5 px-3 text-xs"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Register Student</span>
                    </PrimaryButton>
                  )}
                </div>
              }
            >
              {classStudents.length === 0 ? (
                <div className="p-6 text-xs text-[var(--text-muted)]">
                  No students placed in {activeAssignment.schoolClass.name} yet.
                </div>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        <tr>
                          <th className="px-5 py-3">Student Name</th>
                          <th className="px-5 py-3">Admission #</th>
                          <th className="px-5 py-3">Portal Login</th>
                          <th className="px-5 py-3">Status</th>
                          <th className="px-5 py-3 text-right">Details</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {studentsPagination.paginatedItems.map((st) => (
                          <tr key={st.studentId} className="hover:bg-[var(--bg-surface-container)]/40">
                            <td className="px-5 py-3.5 font-semibold">{st.fullName}</td>
                            <td className="px-5 py-3.5 font-mono-tabular text-xs text-[var(--text-muted)]">
                              {st.admissionNumber}
                            </td>
                            <td className="px-5 py-3.5 font-mono-tabular text-xs">
                              {st.portalAccount?.username ? (
                                <span className="text-emerald-400">{st.portalAccount.username}</span>
                              ) : (
                                <span className="text-[var(--text-muted)]">Not enabled</span>
                              )}
                            </td>
                            <td className="px-5 py-3.5">
                              {st.promotionSummary ? (
                                <StatusBadge
                                  tone={
                                    st.promotionSummary.action === "GRADUATED"
                                      ? "success"
                                      : st.promotionSummary.action === "REPEATED"
                                        ? "warning"
                                        : "info"
                                  }
                                  dot
                                >
                                  {st.promotionSummary.action === "PROMOTED"
                                    ? `Promoted -> ${st.promotionSummary.targetClassName ?? "Next Class"}`
                                    : st.promotionSummary.action === "REPEATED"
                                      ? `Repeating${st.promotionSummary.targetSessionName ? ` (${st.promotionSummary.targetSessionName})` : ""}`
                                      : "Graduated"}
                                </StatusBadge>
                              ) : (
                                <StatusBadge status={st.status}>{st.status}</StatusBadge>
                              )}
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <SecondaryButton
                                type="button"
                                onClick={() => openStudentProfileModal(st)}
                                className="py-1 px-2.5 text-[11px]"
                              >
                                {canMutateClass && st.scopeRole !== "SUBJECT_TEACHER"
                                  ? "Edit Profile"
                                  : "View Profile"}
                              </SecondaryButton>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <TablePagination
                    page={studentsPagination.page}
                    pageSize={studentsPagination.pageSize}
                    totalItems={studentsPagination.totalItems}
                    totalPages={studentsPagination.totalPages}
                    startItem={studentsPagination.startItem}
                    endItem={studentsPagination.endItem}
                    onPageChange={studentsPagination.setPage}
                    onPageSizeChange={studentsPagination.setPageSize}
                  />
                </>
              )}
            </SectionCard>
          )}

          {activeTab === "subjects" && (
            selectedSheetSubject ? (
              <div className="space-y-4">
                <div>
                  <SecondaryButton
                    type="button"
                    onClick={() => setActiveSheetSubjectId(null)}
                    className="py-1.5 px-3 text-xs"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back to Subjects</span>
                  </SecondaryButton>
                </div>
                <InlineResultSheet
                  sheetId={selectedSheetSubject.sheetId}
                  classSubjectId={selectedSheetSubject.classSubjectId}
                  academicTermId={workspace?.activeTerm?.id}
                  subjectLabel={`${selectedSheetSubject.subjectName} · ${activeAssignment.schoolClass.name}`}
                  allowEdit={Boolean(workspace?.activeTerm) && canEditSubjectSheet(selectedSheetSubject.classSubjectId)}
                  canOpenIfMissing={Boolean(workspace?.activeTerm) && canEditSubjectSheet(selectedSheetSubject.classSubjectId)}
                  uploadWindowOpen={uploadWindowOpen}
                  onSheetOpened={() => void loadData()}
                  onMutated={() => void loadData()}
                />
              </div>
            ) : (
            <SectionCard
              title={`${activeAssignment.schoolClass.name} Subjects (${activeMetric?.subjects.length ?? 0})`}
              description={
                canMutateClass
                  ? "Subjects currently offered under this class in the active session."
                  : `Subjects offered under ${activeAssignment.schoolClass.name} during ${activeAssignment.academicSession.name}.`
              }
              actions={
                activeAssignment && canMutateClass ? (
                  <PrimaryButton
                    type="button"
                    onClick={() => {
                      setNewSubjectName("");
                      setAddSubjectOpen(true);
                    }}
                    className="py-1.5 px-3 text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Subject</span>
                  </PrimaryButton>
                ) : undefined
              }
              noPadding
            >
              {!activeMetric || activeMetric.subjects.length === 0 ? (
                <div className="p-6 text-xs text-[var(--text-muted)]">
                  No active subjects assigned to {activeAssignment.schoolClass.name} yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Subject</th>
                        <th className="px-5 py-3">Subject Code</th>
                        <th className="px-5 py-3">Offering Status</th>
                        <th className="px-5 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {activeMetric.subjects.map((sub) => (
                        <tr key={sub.classSubjectId} className="hover:bg-[var(--bg-surface-container)]/40">
                          <td className="px-5 py-3.5 font-semibold">{sub.subjectName}</td>
                          <td className="px-5 py-3.5 font-mono-tabular text-xs text-[var(--text-muted)]">
                            {sub.subjectCode}
                          </td>
                          <td className="px-5 py-3.5">
                            <StatusBadge status="ACTIVE">OFFERED</StatusBadge>
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex items-center justify-end gap-2">
                              {(canEditSubjectSheet(sub.classSubjectId) || sub.sheetId !== null) && (
                                <SecondaryButton
                                  type="button"
                                  onClick={() => setActiveSheetSubjectId(sub.classSubjectId)}
                                  className="py-1 px-2.5 text-[11px]"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>{describeSheetActionLabel(sub)}</span>
                                </SecondaryButton>
                              )}
                              {canMutateClass && (
                                <SecondaryButton
                                  type="button"
                                  onClick={() => {
                                    setEditSubjectTarget({
                                      subjectId: sub.subjectId,
                                      initialName: sub.subjectName,
                                    });
                                    setEditSubjectName(sub.subjectName);
                                  }}
                                  className="py-1 px-2.5 text-[11px]"
                                >
                                  <span>Edit Subject</span>
                                </SecondaryButton>
                              )}
                              {canMutateClass && sub.sheetId === null && (
                                <SecondaryButton
                                  type="button"
                                  disabled={removingCsId === sub.classSubjectId}
                                  onClick={() =>
                                    void handleRemoveClassSubject(sub.classSubjectId, sub.subjectName)
                                  }
                                  aria-label={`Remove ${sub.subjectName}`}
                                  className="py-1 px-2.5 text-[11px] text-rose-400 hover:text-rose-300"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>
                                    {removingCsId === sub.classSubjectId ? "Removing..." : "Remove"}
                                  </span>
                                </SecondaryButton>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
            )
          )}

          {activeTab === "results" && (() => {
            if (selectedSheetSubject) {
              return (
                <div className="space-y-4">
                  <div>
                    <SecondaryButton
                      type="button"
                      onClick={() => setActiveSheetSubjectId(null)}
                      className="py-1.5 px-3 text-xs"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back to Results</span>
                    </SecondaryButton>
                  </div>
                  <InlineResultSheet
                    sheetId={selectedSheetSubject.sheetId}
                    classSubjectId={selectedSheetSubject.classSubjectId}
                    academicTermId={workspace?.activeTerm?.id}
                    subjectLabel={`${selectedSheetSubject.subjectName} · ${activeAssignment.schoolClass.name}`}
                    allowEdit={Boolean(workspace?.activeTerm) && canEditSubjectSheet(selectedSheetSubject.classSubjectId)}
                    canOpenIfMissing={Boolean(workspace?.activeTerm) && canEditSubjectSheet(selectedSheetSubject.classSubjectId)}
                    uploadWindowOpen={uploadWindowOpen}
                    onSheetOpened={() => void loadData()}
                    onMutated={() => void loadData()}
                  />
                </div>
              );
            }
            const sessionTerms = workspace?.activeSession?.terms ?? [];
            const studentRowsWithAvg = classStudents.map((st) => {
              const matchingRows = st.authorizedResults.filter(
                (r) =>
                  r.percentage !== null &&
                  (resultsTermFilter === "cumulative" ||
                    r.academicTermId === resultsTermFilter),
              );
              const avg =
                matchingRows.length > 0
                  ? matchingRows.reduce((sum, r) => sum + (r.percentage ?? 0), 0) /
                    matchingRows.length
                  : null;
              const distinctSubjects = new Set(matchingRows.map((r) => r.classSubjectId)).size;
              return { st, avg, distinctSubjects };
            });
            const generalPositionMap = computeCompetitionPositions(
              studentRowsWithAvg
                .filter((x) => x.avg !== null)
                .map((x) => ({ key: x.st.studentId, score: x.avg! })),
            );
            const studentCumulativeResultsCard = (
              <SectionCard
                key="student-cumulative-results"
                title={`Student Cumulative Results (${classStudents.length})`}
                description="Session-wide cumulative averages across every subject and term, or filter to a specific term."
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Filter results by term"
                      value={resultsTermFilter}
                      onChange={(e) => setResultsTermFilter(e.target.value)}
                      className="px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                    >
                      <option value="cumulative">Cumulative (All Terms)</option>
                      {sessionTerms.map((term) => (
                        <option key={term.id} value={term.id}>
                          {term.name}
                        </option>
                      ))}
                    </select>
                    {canMutateClass && activeAssignment && workspace?.activeTerm && (
                      <PrimaryButton
                        type="button"
                        disabled={releasing}
                        onClick={() => void handlePartialRelease()}
                        className="py-1.5 px-3 text-xs"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>{releasing ? "Releasing..." : "Release Partial Results"}</span>
                      </PrimaryButton>
                    )}
                  </div>
                }
                noPadding
              >
                {classStudents.length === 0 ? (
                  <div className="p-6 text-xs text-[var(--text-muted)]">
                    No students enrolled in {activeAssignment.schoolClass.name} yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        <tr>
                          <th className="px-5 py-3">Student</th>
                          <th className="px-5 py-3">Admission #</th>
                          <th className="px-5 py-3">Subjects Scored</th>
                          <th className="px-5 py-3 text-right">
                            {resultsTermFilter === "cumulative"
                              ? "Cumulative Average"
                              : "Term Average"}
                          </th>
                          <th className="px-5 py-3">Class Pos</th>
                          <th className="px-5 py-3 text-right">Breakdown</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {studentRowsWithAvg.map(({ st, avg, distinctSubjects }) => {
                          const posLabel = generalPositionMap.get(st.studentId)?.ordinal ?? "—";
                          return (
                            <tr key={st.studentId} className="hover:bg-[var(--bg-surface-container)]/40">
                              <td className="px-5 py-3.5 font-semibold">{st.fullName}</td>
                              <td className="px-5 py-3.5 font-mono-tabular text-xs text-[var(--text-muted)]">
                                {st.admissionNumber}
                              </td>
                              <td className="px-5 py-3.5 font-mono-tabular text-xs">
                                {distinctSubjects} / {activeMetric?.subjectCount ?? 0}
                              </td>
                              <td className="px-5 py-3.5 text-right font-mono-tabular font-semibold">
                                {avg !== null ? avg.toFixed(1) : "—"}
                              </td>
                              <td className="px-5 py-3.5 font-mono-tabular text-xs font-semibold">
                                {posLabel}
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                <SecondaryButton
                                  type="button"
                                  onClick={() => setSelectedResultStudent(st)}
                                  className="py-1 px-2.5 text-[11px]"
                                >
                                  View Results
                                </SecondaryButton>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </SectionCard>
            );

            const subjectResultsCard = (
              <SectionCard
                key="subject-results"
                title={`Subject Results (${activeMetric?.subjects.length ?? 0})`}
                description={
                  uploadWindowOpen && !isActiveTermCompleted
                    ? "Upload, edit, and manage score sheets for each subject offered in this class."
                    : "Submission and publication status for each subject offered in this class."
                }
                noPadding
              >
                {!activeMetric || activeMetric.subjects.length === 0 ? (
                  <div className="p-6 text-xs text-[var(--text-muted)]">
                    No subjects added to {activeAssignment.schoolClass.name} yet. Add subjects
                    under the Subjects tab.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        <tr>
                          <th className="px-5 py-3">Subject</th>
                          <th className="px-5 py-3">Scores Entered</th>
                          <th className="px-5 py-3">Status</th>
                          <th className="px-5 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {activeMetric.subjects.map((sub) => {
                          const progress = describeSubjectResultProgress(sub);
                          const pct =
                            sub.totalRows > 0
                              ? Math.min(100, Math.round((sub.scoredCount / sub.totalRows) * 100))
                              : 0;
                          return (
                            <tr
                              key={sub.classSubjectId}
                              className="hover:bg-[var(--bg-surface-container)]/40"
                            >
                              <td className="px-5 py-3.5 font-semibold">{sub.subjectName}</td>
                              <td className="px-5 py-3.5">
                                <div className="flex items-center gap-3 max-w-xs">
                                  <div className="h-1.5 flex-1 rounded-full bg-[var(--bg-surface-container)] overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-[var(--brand-primary)] transition-all"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <span className="font-mono-tabular text-xs text-[var(--text-muted)] whitespace-nowrap">
                                    {sub.scoredCount} / {sub.totalRows}
                                  </span>
                                </div>
                              </td>
                              <td className="px-5 py-3.5">
                                <StatusBadge tone={progress.tone} dot>
                                  {progress.label}
                                </StatusBadge>
                              </td>
                              <td className="px-5 py-3.5 text-right">
                                {canEditSubjectSheet(sub.classSubjectId) || sub.sheetId !== null ? (
                                  <SecondaryButton
                                    type="button"
                                    onClick={() => setActiveSheetSubjectId(sub.classSubjectId)}
                                    className="py-1 px-2.5 text-[11px]"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>{describeSheetActionLabel(sub)}</span>
                                  </SecondaryButton>
                                ) : (
                                  <span className="text-xs text-[var(--text-muted)]">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </SectionCard>
            );

            return (
              <div className="space-y-6">
                {uploadWindowOpen ? (
                  <>
                    {subjectResultsCard}
                    {studentCumulativeResultsCard}
                  </>
                ) : (
                  <>
                    {studentCumulativeResultsCard}
                    {subjectResultsCard}
                  </>
                )}
              </div>
            );
          })()}

          {activeTab === "activity" && (
            <SectionCard title="Recent Class Activity" noPadding>
              {!workspace?.recentActivities.length ? (
                <div className="p-6 text-xs text-[var(--text-muted)]">No activity recorded yet.</div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {workspace.recentActivities
                    .filter((a) => a.className === activeAssignment.schoolClass.name)
                    .map((act) => (
                      <div
                        key={act.id}
                        className="px-5 py-3.5 flex items-center justify-between gap-4 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-sm">
                            {formatActionLabel(act.action)} · {act.subjectName}
                          </p>
                          <p className="text-[var(--text-muted)]">
                            {act.actorName} · {formatShortDate(act.createdAt)}
                          </p>
                        </div>
                        <StatusBadge status={act.sheetStatus}>{act.sheetStatus}</StatusBadge>
                      </div>
                    ))}
                </div>
              )}
            </SectionCard>
          )}
        </div>
      )}

      {/* Add Subject to Assigned Class */}
      <ModalDialog
        open={addSubjectOpen}
        onClose={() => setAddSubjectOpen(false)}
        title={`Add Subject to ${activeAssignment?.schoolClass.name ?? "Class"}`}
        subtitle={
          activeAssignment
            ? `Creates or links a subject offering for ${activeAssignment.schoolClass.name} (${activeAssignment.academicSession.name}). Code is generated automatically.`
            : undefined
        }
      >
        <form onSubmit={handleCreateClassSubject} autoComplete="off" className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Subject Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={newSubjectName}
              onChange={(e) => setNewSubjectName(e.target.value)}
              placeholder="e.g. Agricultural Science"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setAddSubjectOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submittingSubject || newSubjectName.trim().length < 2}
            >
              {submittingSubject ? "Adding..." : "Add Subject"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(editSubjectTarget)}
        onClose={() => {
          if (!savingEditSubject) setEditSubjectTarget(null);
        }}
        title="Edit Subject"
        subtitle={editSubjectTarget?.initialName}
      >
        <form onSubmit={handleSaveEditSubject} autoComplete="off" className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Subject Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={editSubjectName}
              onChange={(e) => setEditSubjectName(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton
              type="button"
              disabled={savingEditSubject}
              onClick={() => setEditSubjectTarget(null)}
            >
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                savingEditSubject ||
                editSubjectName.trim().length < 2 ||
                editSubjectName.trim() === editSubjectTarget?.initialName.trim()
              }
            >
              {savingEditSubject ? "Saving..." : "Save Changes"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={editClassOpen}
        onClose={() => {
          if (!savingEditClass) setEditClassOpen(false);
        }}
        title="Edit Class"
        subtitle={activeAssignment?.schoolClass.name}
      >
        <form onSubmit={handleSaveEditClass} autoComplete="off" className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Class Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={editClassName}
              onChange={(e) => setEditClassName(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton
              type="button"
              disabled={savingEditClass}
              onClick={() => setEditClassOpen(false)}
            >
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                savingEditClass ||
                editClassName.trim().length < 2 ||
                editClassName.trim() === activeAssignment?.schoolClass.name.trim()
              }
            >
              {savingEditClass ? "Saving..." : "Save Changes"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Register Student Scoped Strictly to Class Teacher's Assigned Class */}
      <ModalDialog
        open={admitOpen}
        onClose={() => setAdmitOpen(false)}
        title={`Register Student in ${activeAssignment?.schoolClass.name ?? "Class"}`}
        subtitle={
          activeAssignment
            ? `Enrolls student directly into ${activeAssignment.schoolClass.name} (${activeAssignment.academicSession.name}).`
            : undefined
        }
      >
        <form onSubmit={handleRegisterClassStudent} autoComplete="off" className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Admission Number</label>
              <input
                type="text"
                required
                value={admNo}
                onChange={(e) => setAdmNo(e.target.value)}
                placeholder="e.g. ADM-2026-005"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="teacher-student-gender" className="text-xs font-semibold block">
                Gender
              </label>
              <select
                id="teacher-student-gender"
                aria-label="Gender"
                required
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="">Select gender...</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">First Name</label>
              <input
                type="text"
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder="First Name"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Last Name</label>
              <input
                type="text"
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder="Last Name"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setAdmitOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                submittingStudent || !admNo.trim() || !gender || !firstName.trim() || !lastName.trim()
              }
            >
              {submittingStudent ? "Registering..." : "Register Student"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Student Profile & Portal Credentials Modal */}
      <ModalDialog
        open={Boolean(selectedStudent)}
        onClose={() => setSelectedStudent(null)}
        title={selectedStudent?.fullName ?? "Student Profile"}
        subtitle={
          selectedStudent
            ? `${selectedStudent.admissionNumber} · ${selectedStudent.className} · ${selectedStudent.sessionName}`
            : undefined
        }
        maxWidth="max-w-lg"
      >
        {selectedStudent && canMutateClass && selectedStudent.scopeRole !== "SUBJECT_TEACHER" ? (
          <form onSubmit={handleSaveStudentProfile} autoComplete="off" className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <label className="font-semibold block">First Name</label>
                <input
                  type="text"
                  required
                  value={editFirstName}
                  onChange={(e) => setEditFirstName(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold block">Last Name</label>
                <input
                  type="text"
                  required
                  value={editLastName}
                  onChange={(e) => setEditLastName(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold block">Gender</label>
                <select
                  value={editGender}
                  onChange={(e) => setEditGender(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="">Select gender...</option>
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-semibold block">Email (Optional)</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  placeholder="student@email.com"
                  className="w-full px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
            </div>

            <div className="pt-2.5 border-t border-[var(--border-subtle)] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Portal Login</span>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {selectedStudent.portalAccount ? "Enabled" : "Not enabled"}
                </span>
              </div>
              <UsernameInput
                label="Portal Username"
                value={editUsername}
                onChange={setEditUsername}
                excludeAccountId={selectedStudent.portalAccount?.accountId}
                onAvailabilityChange={setEditUsernameValid}
              />
              <div className="space-y-1">
                <label className="font-semibold block">
                  {selectedStudent.portalAccount ? "New Password (Optional)" : "Portal Password"}
                </label>
                <PasswordInput
                  minLength={8}
                  autoComplete="new-password"
                  value={editPassword}
                  onChange={(e) => setEditPassword(e.target.value)}
                  placeholder={
                    selectedStudent.portalAccount
                      ? "Leave blank to keep current"
                      : "Min 8 characters to enable"
                  }
                  className="w-full px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <div className="flex flex-wrap items-center gap-3">
                {!confirmWithdraw ? (
                  <button
                    type="button"
                    disabled={savingProfile || withdrawingStudent || deletingStudent}
                    onClick={() => {
                      setConfirmDeleteStudent(false);
                      setConfirmWithdraw(true);
                    }}
                    className="text-xs font-medium text-amber-400 hover:text-amber-300 disabled:opacity-50"
                  >
                    Withdraw
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={withdrawingStudent}
                      onClick={() => void handleWithdrawStudent()}
                      className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold"
                    >
                      {withdrawingStudent ? "Withdrawing..." : "Confirm Withdraw"}
                    </button>
                    <button
                      type="button"
                      disabled={withdrawingStudent}
                      onClick={() => setConfirmWithdraw(false)}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      Cancel
                    </button>
                  </div>
                )}
                {!confirmDeleteStudent ? (
                  <button
                    type="button"
                    disabled={savingProfile || withdrawingStudent || deletingStudent}
                    onClick={() => {
                      setConfirmWithdraw(false);
                      setConfirmDeleteStudent(true);
                    }}
                    className="text-xs font-medium text-rose-400 hover:text-rose-300 disabled:opacity-50"
                  >
                    Delete Student
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deletingStudent}
                      onClick={() => void handleDeleteClassStudent()}
                      className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-semibold"
                    >
                      {deletingStudent ? "Deleting..." : "Confirm Delete"}
                    </button>
                    <button
                      type="button"
                      disabled={deletingStudent}
                      onClick={() => setConfirmDeleteStudent(false)}
                      className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2">
                <SecondaryButton type="button" onClick={() => setSelectedStudent(null)}>
                  Cancel
                </SecondaryButton>
                <PrimaryButton
                  type="submit"
                  disabled={
                    savingProfile ||
                    withdrawingStudent ||
                    deletingStudent ||
                    !hasStudentProfileChanges ||
                    !editFirstName.trim() ||
                    !editLastName.trim() ||
                    !editUsernameValid ||
                    (editPassword.length > 0 && editPassword.length < 8)
                  }
                >
                  {savingProfile ? "Saving..." : "Save Changes"}
                </PrimaryButton>
              </div>
            </div>
          </form>
        ) : (
          selectedStudent && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3 p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/30">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    First Name
                  </p>
                  <p className="font-semibold text-sm mt-0.5">{selectedStudent.firstName}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Last Name
                  </p>
                  <p className="font-semibold text-sm mt-0.5">{selectedStudent.lastName}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Gender
                  </p>
                  <p className="font-medium mt-0.5">{selectedStudent.gender || "—"}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Email
                  </p>
                  <p className="mt-0.5 break-all">{selectedStudent.email || "—"}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Admission Number
                  </p>
                  <p className="font-mono-tabular font-semibold mt-0.5">
                    {selectedStudent.admissionNumber}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Portal Username
                  </p>
                  <p className="font-mono-tabular font-semibold mt-0.5">
                    {selectedStudent.portalAccount?.username || "Not enabled"}
                  </p>
                </div>
              </div>

              <div className="flex justify-end">
                <SecondaryButton type="button" onClick={() => setSelectedStudent(null)}>
                  Close
                </SecondaryButton>
              </div>
            </div>
          )
        )}
      </ModalDialog>

      {/* Student Cumulative Result Breakdown Modal (Results Tab) */}
      <ModalDialog
        open={Boolean(selectedResultStudent)}
        onClose={() => setSelectedResultStudent(null)}
        title={
          selectedResultStudent
            ? `${selectedResultStudent.fullName} — Cumulative Results`
            : "Student Results"
        }
        subtitle={
          selectedResultStudent
            ? `${selectedResultStudent.admissionNumber} · ${selectedResultStudent.className} · ${selectedResultStudent.sessionName}`
            : undefined
        }
        maxWidth="max-w-3xl"
      >
        {selectedResultStudent && (() => {
          const termColMap = new Map<string, { id: string; name: string; seq: number }>();
          const subjectMap = new Map<
            string,
            {
              subjectName: string;
              byTerm: Map<
                string,
                {
                  percentage: number | null;
                  gradeLabel: string | null;
                  sheetStatus: string;
                }
              >;
            }
          >();
          for (const res of selectedResultStudent.authorizedResults) {
            const termKey = res.academicTermId ?? res.termName;
            if (!termColMap.has(termKey)) {
              termColMap.set(termKey, {
                id: termKey,
                name: res.termName,
                seq: res.termSequence ?? 99,
              });
            }
            const entry = subjectMap.get(res.classSubjectId) ?? {
              subjectName: res.subjectName,
              byTerm: new Map(),
            };
            entry.byTerm.set(termKey, {
              percentage: res.percentage,
              gradeLabel: res.gradeLabel,
              sheetStatus: res.sheetStatus,
            });
            subjectMap.set(res.classSubjectId, entry);
          }

          const termCols = Array.from(termColMap.values()).sort((a, b) => a.seq - b.seq);
          const subjectSummaries = Array.from(subjectMap.entries())
            .map(([csId, info]) => {
              const scored = Array.from(info.byTerm.values()).filter(
                (r) => r.percentage !== null,
              );
              const avg =
                scored.length > 0
                  ? scored.reduce((s, r) => s + (r.percentage ?? 0), 0) / scored.length
                  : null;
              return { csId, ...info, cumulativeAvg: avg };
            })
            .sort((a, b) => a.subjectName.localeCompare(b.subjectName));

          const scoredSubjectAvgs = subjectSummaries
            .map((s) => s.cumulativeAvg)
            .filter((v): v is number => v !== null);
          const overallAvg =
            scoredSubjectAvgs.length > 0
              ? scoredSubjectAvgs.reduce((s, v) => s + v, 0) / scoredSubjectAvgs.length
              : null;
          const gradingBands = workspace?.gradingBands ?? [];
          const gradeFor = (val: number | null) =>
            val !== null && gradingBands.length > 0
              ? (evaluateGradingScale(val, gradingBands)?.gradeLabel ?? null)
              : null;
          const overallGrade = gradeFor(overallAvg);

          return (
            <div className="space-y-3 text-xs">
              <div className="flex items-center justify-between px-3.5 py-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50">
                <span className="font-medium text-[var(--text-muted)]">
                  Overall Average ({scoredSubjectAvgs.length} subject{scoredSubjectAvgs.length === 1 ? "" : "s"})
                </span>
                <span className="inline-flex items-center gap-2 font-mono-tabular text-sm font-bold text-[var(--text-primary)]">
                  <span>{overallAvg !== null ? overallAvg.toFixed(1) : "—"}</span>
                  {overallGrade && (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--brand-primary)]/15 text-[var(--brand-primary)] text-[11px] font-bold">
                      {overallGrade}
                    </span>
                  )}
                </span>
              </div>

              {subjectSummaries.length === 0 ? (
                <p className="text-[var(--text-muted)]">
                  No subject scores recorded for this student in {selectedResultStudent.sessionName}{" "}
                  yet.
                </p>
              ) : (
                <div className="overflow-x-auto border border-[var(--border-subtle)] rounded-[var(--radius-md)]">
                  <table className="w-full text-left border-collapse">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-4 py-2.5">Subject</th>
                        {termCols.map((tc) => (
                          <th key={tc.id} className="px-3 py-2.5 text-right whitespace-nowrap">
                            {tc.name}
                          </th>
                        ))}
                        <th className="px-4 py-2.5 text-right whitespace-nowrap">Average</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {subjectSummaries.map((item) => (
                        <tr key={item.csId} className="hover:bg-[var(--bg-surface-container)]/30">
                          <td className="px-4 py-2.5 font-semibold whitespace-nowrap">
                            {item.subjectName}
                          </td>
                          {termCols.map((tc) => {
                            const r = item.byTerm.get(tc.id);
                            return (
                              <td
                                key={tc.id}
                                className="px-3 py-2.5 text-right font-mono-tabular whitespace-nowrap"
                              >
                                {r && r.percentage !== null ? (
                                  <span className="inline-flex items-center justify-end gap-1.5">
                                    <span className="font-semibold">
                                      {r.percentage.toFixed(1)}
                                    </span>
                                    {r.gradeLabel && (
                                      <span className="text-[10px] font-bold text-[var(--text-muted)]">
                                        {r.gradeLabel}
                                      </span>
                                    )}
                                    {r.sheetStatus !== "PUBLISHED" && (
                                      <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[9px] font-sans font-semibold uppercase">
                                        {r.sheetStatus === "DRAFT" ? "Draft" : r.sheetStatus}
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="text-[var(--text-muted)]">—</span>
                                )}
                              </td>
                            );
                          })}
                          <td className="px-4 py-2.5 text-right font-mono-tabular font-bold whitespace-nowrap">
                            {item.cumulativeAvg !== null ? (
                              <span className="inline-flex items-center justify-end gap-1.5">
                                <span>{item.cumulativeAvg.toFixed(1)}</span>
                                {gradeFor(item.cumulativeAvg) && (
                                  <span className="text-[10px] font-bold text-[var(--text-muted)]">
                                    {gradeFor(item.cumulativeAvg)}
                                  </span>
                                )}
                              </span>
                            ) : (
                              "—"
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-[var(--bg-surface-container)]/60 border-t border-[var(--border-subtle)] font-bold">
                      <tr>
                        <td className="px-4 py-2.5 uppercase text-[10px] tracking-wider text-[var(--text-muted)]">
                          Overall Average
                        </td>
                        {termCols.map((tc) => {
                          const vals = subjectSummaries
                            .map((s) => s.byTerm.get(tc.id)?.percentage)
                            .filter((v): v is number => v !== null && v !== undefined);
                          const tAvg =
                            vals.length > 0
                              ? vals.reduce((a, b) => a + b, 0) / vals.length
                              : null;
                          const tGrade = gradeFor(tAvg);
                          return (
                            <td
                              key={tc.id}
                              className="px-3 py-2.5 text-right font-mono-tabular whitespace-nowrap"
                            >
                              {tAvg !== null ? (
                                <span className="inline-flex items-center justify-end gap-1.5">
                                  <span>{tAvg.toFixed(1)}</span>
                                  {tGrade && (
                                    <span className="text-[10px] font-bold text-[var(--text-muted)]">
                                      {tGrade}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                          );
                        })}
                        <td className="px-4 py-2.5 text-right font-mono-tabular text-[var(--brand-primary)] whitespace-nowrap">
                          {overallAvg !== null ? (
                            <span className="inline-flex items-center justify-end gap-1.5">
                              <span>{overallAvg.toFixed(1)}</span>
                              {overallGrade && (
                                <span className="text-[10px] font-bold">{overallGrade}</span>
                              )}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}

              <div className="flex justify-end pt-1">
                <SecondaryButton type="button" onClick={() => setSelectedResultStudent(null)}>
                  Close
                </SecondaryButton>
              </div>
            </div>
          );
        })()}
      </ModalDialog>
    </AppShell>
  );
}

export default function TeacherClassesPage() {
  return (
    <Suspense fallback={<InlineLoadingState label="Loading class workspace..." />}>
      <TeacherClassesContent />
    </Suspense>
  );
}
