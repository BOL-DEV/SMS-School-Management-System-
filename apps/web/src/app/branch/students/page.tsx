"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  GraduationCap,
  KeyRound,
  PauseCircle,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  TrendingUp,
  UserPlus,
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
import { RowActionMenu, type RowActionItem } from "@/components/ui/row-action-menu";

interface StudentRow {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  previousAdmissionReference: string | null;
  status: string;
  suspensionReason?: string | null;
  portalAccount?: {
    id: string;
    accountId: string;
    deactivatedAt: string | null;
    account: { id: string; username: string; status: string };
  } | null;
  enrollments: Array<{
    id: string;
    status: string;
    academicSession: { id: string; name: string; status: string };
    classPlacements: Array<{
      id: string;
      effectiveFrom: string;
      effectiveTo: string | null;
      changeReason: string;
      schoolClass: { id: string; name: string };
      classArm: { id: string; name: string } | null;
    }>;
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
  arms: Array<{ id: string; name: string }>;
}

interface CatchupPromotionsPayload {
  activeTargetSession: { id: string; name: string } | null;
  classes: Array<{ id: string; name: string }>;
  totalPendingStudents: number;
  sessions: Array<{
    sessionId: string;
    sessionName: string;
    promotionTermId: string | null;
    promotionTermName: string | null;
    pendingCount: number;
    classes: Array<{
      schoolClassId: string;
      schoolClassName: string;
      isGraduatingClass: boolean;
      allowNextClassPromotion: boolean;
      suggestedTargetClassId: string;
      students: Array<{
        studentId: string;
        enrollmentId: string;
        admissionNumber: string;
        fullName: string;
        armName: string | null;
        cumulativeAverage: number | null;
        gradeLabel: string | null;
      }>;
    }>;
  }>;
}

export default function BranchStudentsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  const [search, setSearch] = useState("");
  const [sessionFilter, setSessionFilter] = useState("ALL");
  const [classFilter, setClassFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [admitModalOpen, setAdmitModalOpen] = useState(false);

  const [admNo, setAdmNo] = useState("");
  const [gender, setGender] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [classId, setClassId] = useState("");
  const [reassignTarget, setReassignTarget] = useState<{
    enrollmentId: string;
    studentName: string;
    admissionNumber: string;
    currentClassId: string | null;
    currentClassName: string;
  } | null>(null);
  const [reassignClassId, setReassignClassId] = useState("");
  const [withdrawTarget, setWithdrawTarget] = useState<{
    enrollmentId: string;
    studentName: string;
    admissionNumber: string;
    sessionName: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    id: string;
    studentName: string;
    admissionNumber: string;
  } | null>(null);
  const [suspendTarget, setSuspendTarget] = useState<{
    studentId: string;
    studentName: string;
    admissionNumber: string;
    portalEnabled: boolean;
  } | null>(null);
  const [suspendReason, setSuspendReason] = useState("");
  const [portalTarget, setPortalTarget] = useState<{
    studentId: string;
    studentName: string;
    admissionNumber: string;
    existingAccountId?: string;
    existingUsername?: string;
    existingStatus?: string;
  } | null>(null);
  const [portalUsername, setPortalUsername] = useState("");
  const [portalUsernameValid, setPortalUsernameValid] = useState(true);
  const [portalPassword, setPortalPassword] = useState("");
  const [selectedEnrollmentIds, setSelectedEnrollmentIds] = useState<string[]>([]);
  const [bulkReassignOpen, setBulkReassignOpen] = useState(false);
  const [bulkClassId, setBulkClassId] = useState("");
  const [catchupData, setCatchupData] = useState<CatchupPromotionsPayload | null>(null);
  const [catchupOpen, setCatchupOpen] = useState(false);
  const [catchupSessionId, setCatchupSessionId] = useState("");
  const [catchupClassId, setCatchupClassId] = useState("");
  const [catchupBatchTargetClassId, setCatchupBatchTargetClassId] = useState("");
  const [catchupRowTargets, setCatchupRowTargets] = useState<Record<string, string>>({});
  const [catchupBusyKey, setCatchupBusyKey] = useState<string | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);

  const refreshData = useCallback(async () => {
    const [stRes, sRes, cRes, cuRes] = await Promise.all([
      apiFetch<{ students: StudentRow[] }>("/api/v1/students"),
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
      apiFetch<CatchupPromotionsPayload>("/api/v1/students/catchup-promotions").catch(
        () => null,
      ),
    ]);
    setStudents(stRes.students);
    setSessions(sRes.sessions);
    setClasses(cRes.classes);
    setCatchupData(cuRes);
    if (cuRes && cuRes.sessions.length > 0) {
      const targetSes =
        cuRes.sessions.find((s) => s.sessionId === catchupSessionId) ?? cuRes.sessions[0];
      setCatchupSessionId(targetSes.sessionId);
      const targetCls =
        targetSes.classes.find((c) => c.schoolClassId === catchupClassId) ?? targetSes.classes[0];
      if (targetCls) {
        setCatchupClassId(targetCls.schoolClassId);
        setCatchupBatchTargetClassId(targetCls.suggestedTargetClassId || "");
      }
    } else {
      setCatchupOpen(false);
    }
  }, [catchupSessionId, catchupClassId]);

  useEffect(() => {
    let active = true;
    const openCatchupFromUrl =
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).get("catchup") === "1";
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        await refreshData();
        if (active) {
          setLoading(false);
          if (openCatchupFromUrl) setCatchupOpen(true);
        }
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, refreshData]);

  const handleRegisterStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!sessionId || !classId) {
      setError("Select both an academic session and a class.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/students", {
        method: "POST",
        body: JSON.stringify({
          admissionNumber: admNo,
          firstName,
          lastName,
          gender,
          initialEnrollment: {
            academicSessionId: sessionId,
            schoolClassId: classId,
            classArmId: null,
            enrollmentDate: new Date().toISOString().slice(0, 10),
          },
        }),
      });
      setAdmNo("");
      setGender("");
      setFirstName("");
      setLastName("");
      setSessionId("");
      setClassId("");
      setAdmitModalOpen(false);
      setNotice("Student admitted and placed cleanly.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to register student");
    }
  };

  const handleReassignClass = async (e: FormEvent) => {
    e.preventDefault();
    if (!reassignTarget || !reassignClassId) return;
    setSubmittingAction(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/students/enrollments/${reassignTarget.enrollmentId}/transfer`, {
        method: "POST",
        body: JSON.stringify({
          targetClassId: reassignClassId,
          effectiveDate: new Date().toISOString().slice(0, 10),
          changeReason: "MANUAL_PLACEMENT",
        }),
      });
      const targetClassName = classes.find((c) => c.id === reassignClassId)?.name ?? "new class";
      setNotice(`Reassigned ${reassignTarget.studentName} to ${targetClassName}.`);
      setReassignTarget(null);
      setReassignClassId("");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to reassign student class");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleBulkReassignClass = async (e: FormEvent) => {
    e.preventDefault();
    if (selectedEnrollmentIds.length === 0 || !bulkClassId) return;
    setSubmittingAction(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ count: number; targetClassName: string }>(
        "/api/v1/students/bulk-transfer",
        {
          method: "POST",
          body: JSON.stringify({
            enrollmentIds: selectedEnrollmentIds,
            targetClassId: bulkClassId,
            effectiveDate: new Date().toISOString().slice(0, 10),
            changeReason: "MANUAL_PLACEMENT",
          }),
        },
      );
      setNotice(`Reassigned ${res.count} student(s) to ${res.targetClassName}.`);
      setSelectedEnrollmentIds([]);
      setBulkClassId("");
      setBulkReassignOpen(false);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to bulk reassign students");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmWithdraw = async () => {
    if (!withdrawTarget) return;
    setSubmittingAction(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/students/enrollments/${withdrawTarget.enrollmentId}/withdraw`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setNotice(
        `${withdrawTarget.studentName} marked WITHDRAWN. Prior term records remain preserved; you can undo this anytime.`,
      );
      setWithdrawTarget(null);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to withdraw enrollment");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleReinstateEnrollment = async (enrollmentId: string, studentName: string) => {
    setSubmittingAction(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/students/enrollments/${enrollmentId}/reinstate`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setNotice(`Restored ${studentName} back to ACTIVE enrollment and previous class placement.`);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to undo withdrawal");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmDeleteStudent = async () => {
    if (!deleteTarget) return;
    setSubmittingAction(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/students/${deleteTarget.id}`, {
        method: "DELETE",
      });
      setNotice(`Deleted student ${deleteTarget.studentName} (${deleteTarget.admissionNumber}).`);
      setDeleteTarget(null);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to delete student");
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSavePortalLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!portalTarget) return;
    setSubmittingAction(true);
    setError(null);
    setNotice(null);
    try {
      if (portalTarget.existingAccountId) {
        const nextUsername = portalUsername.trim().toLowerCase();
        const usernameChanged = Boolean(nextUsername && nextUsername !== portalTarget.existingUsername);
        const passwordSet = portalPassword.length >= 8;
        if (!usernameChanged && !passwordSet) {
          setError("Enter a new password or change the username before saving.");
          setSubmittingAction(false);
          return;
        }
        await apiFetch(`/api/v1/portal/students/${portalTarget.studentId}/credentials`, {
          method: "PUT",
          body: JSON.stringify({
            ...(usernameChanged ? { username: nextUsername } : {}),
            ...(passwordSet ? { password: portalPassword } : {}),
          }),
        });
        setNotice(`Updated Student Portal credentials for ${portalTarget.studentName}.`);
      } else {
        await apiFetch<{ account: { username: string } }>(
          "/api/v1/portal/accounts/provision",
          {
            method: "POST",
            body: JSON.stringify({
              studentId: portalTarget.studentId,
              ...(portalUsername.trim() ? { username: portalUsername.trim() } : {}),
              password: portalPassword,
            }),
          },
        );
        setNotice(`Enabled Student Portal login for ${portalTarget.studentName} (${portalTarget.admissionNumber}).`);
      }
      setPortalTarget(null);
      setPortalUsername("");
      setPortalPassword("");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update student login");
    } finally {
      setSubmittingAction(false);
    }
  };

  const resolveEnrollmentForView = (st: StudentRow) => {
    if (sessionFilter === "ALL") {
      return st.enrollments[0];
    }
    return st.enrollments.find((enr) => enr.academicSession.id === sessionFilter);
  };

  const resolveStudentEffectiveStatus = (st: StudentRow): string => {
    const viewEnrollment = resolveEnrollmentForView(st);
    if (st.status !== "ACTIVE") {
      return st.status;
    }
    if (
      st.portalAccount &&
      !st.portalAccount.deactivatedAt &&
      st.portalAccount.account.status === "SUSPENDED"
    ) {
      return "SUSPENDED";
    }
    if (viewEnrollment && viewEnrollment.status !== "ACTIVE") {
      return viewEnrollment.status;
    }
    return st.status;
  };

  const applyStudentSuspension = async (
    studentId: string,
    studentName: string,
    nextStatus: "ACTIVE" | "SUSPENDED",
    reason?: string,
  ) => {
    const trimmedReason = reason?.trim();
    setSubmittingAction(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/students/${studentId}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: nextStatus,
          suspensionReason: nextStatus === "SUSPENDED" ? trimmedReason || null : null,
        }),
      });
      setNotice(
        nextStatus === "SUSPENDED"
          ? trimmedReason
            ? `Suspended ${studentName} (${trimmedReason}).`
            : `Suspended ${studentName}.`
          : `Reactivated ${studentName}.`,
      );
      setPortalTarget((prev) =>
        prev?.studentId === studentId ? { ...prev, existingStatus: nextStatus } : prev,
      );
      if (nextStatus === "SUSPENDED") {
        setSuspendTarget(null);
        setSuspendReason("");
      }
      await refreshData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to update student status",
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleConfirmSuspend = async (e: FormEvent) => {
    e.preventDefault();
    if (!suspendTarget) return;
    await applyStudentSuspension(
      suspendTarget.studentId,
      suspendTarget.studentName,
      "SUSPENDED",
      suspendReason,
    );
  };

  const activeStudents = students.filter(
    (s) => resolveStudentEffectiveStatus(s) === "ACTIVE",
  ).length;
  const inactiveStudents = students.length - activeStudents;
  const enrolledCurrentCount = students.filter((s) => s.enrollments.length > 0).length;
  const canReassignClass = Boolean(
    account?.permissions.includes("students.update") ||
      account?.permissions.includes("platform.organizations.manage"),
  );
  const canManagePortal = Boolean(
    account?.permissions.includes("portal.manage") ||
      account?.permissions.includes("platform.organizations.manage"),
  );
  const canResetPortalPassword = Boolean(
    account?.permissions.includes("accounts.update") ||
      account?.permissions.includes("platform.organizations.manage"),
  );
  const canSuspendStudent = Boolean(
    account?.permissions.includes("students.update") ||
      account?.permissions.includes("accounts.suspend") ||
      account?.permissions.includes("accounts.update") ||
      account?.permissions.includes("platform.organizations.manage"),
  );

  const filteredStudents = students.filter((st) => {
    const viewEnrollment = resolveEnrollmentForView(st);
    if (sessionFilter !== "ALL" && !viewEnrollment) {
      return false;
    }
    const displayPlacement =
      viewEnrollment?.classPlacements.find((p) => p.effectiveTo === null) ??
      viewEnrollment?.classPlacements[0] ??
      null;
    const fullName = `${st.firstName} ${st.lastName}`.toLowerCase();
    const matchesSearch =
      !search ||
      fullName.includes(search.toLowerCase()) ||
      st.admissionNumber.toLowerCase().includes(search.toLowerCase());
    const matchesClass =
      classFilter === "ALL" || displayPlacement?.schoolClass.id === classFilter;
    const effectiveStatus = resolveStudentEffectiveStatus(st);
    const matchesStatus = statusFilter === "ALL" || effectiveStatus === statusFilter;
    return matchesSearch && matchesClass && matchesStatus;
  });

  const buildStudentRowActions = (st: StudentRow): RowActionItem[] => {
    const viewEnrollment = resolveEnrollmentForView(st);
    const isHistoricalSessionView =
      viewEnrollment?.academicSession.status === "COMPLETED";
    const activePlacement = viewEnrollment?.classPlacements.find(
      (p) => p.effectiveTo === null,
    );
    const studentName = `${st.lastName} ${st.firstName}`;
    const effectiveStatus = resolveStudentEffectiveStatus(st);
    const isSuspended = st.status === "SUSPENDED" || effectiveStatus === "SUSPENDED";
    const items: RowActionItem[] = [];

    if ((!st.portalAccount || st.portalAccount.deactivatedAt) && canManagePortal) {
      items.push({
        label: "Create Login",
        icon: <KeyRound className="w-3.5 h-3.5" />,
        onClick: () => {
          setPortalTarget({
            studentId: st.id,
            studentName,
            admissionNumber: st.admissionNumber,
          });
          setPortalUsername("");
          setPortalPassword("");
        },
      });
    }

    if (
      st.portalAccount &&
      !st.portalAccount.deactivatedAt &&
      canResetPortalPassword
    ) {
      items.push({
        label: "Manage Login",
        icon: <KeyRound className="w-3.5 h-3.5" />,
        onClick: () => {
          setPortalTarget({
            studentId: st.id,
            studentName,
            admissionNumber: st.admissionNumber,
            existingAccountId: st.portalAccount!.account.id,
            existingUsername: st.portalAccount!.account.username,
            existingStatus: isSuspended ? "SUSPENDED" : st.portalAccount!.account.status,
          });
          setPortalUsername(st.portalAccount!.account.username);
          setPortalUsernameValid(true);
          setPortalPassword("");
        },
      });
    }

    if (canSuspendStudent && st.status !== "GRADUATED") {
      items.push({
        label: isSuspended ? "Activate" : "Suspend",
        icon: <ShieldAlert className="w-3.5 h-3.5" />,
        tone: isSuspended ? "success" : "warning",
        onClick: () => {
          if (isSuspended) {
            void applyStudentSuspension(st.id, studentName, "ACTIVE");
          } else {
            setSuspendReason(st.suspensionReason ?? "");
            setSuspendTarget({
              studentId: st.id,
              studentName,
              admissionNumber: st.admissionNumber,
              portalEnabled: Boolean(st.portalAccount && !st.portalAccount.deactivatedAt),
            });
          }
        },
      });
    }

    if (
      !isHistoricalSessionView &&
      viewEnrollment &&
      viewEnrollment.status === "ACTIVE" &&
      canReassignClass
    ) {
      items.push({
        label: activePlacement ? "Reassign Class" : "Assign Class",
        icon: <ArrowLeftRight className="w-3.5 h-3.5" />,
        onClick: () => {
          setReassignTarget({
            enrollmentId: viewEnrollment.id,
            studentName,
            admissionNumber: st.admissionNumber,
            currentClassId: activePlacement?.schoolClass.id ?? null,
            currentClassName: activePlacement?.schoolClass.name ?? "Unplaced",
          });
          setReassignClassId("");
        },
      });
    }

    if (!isHistoricalSessionView && viewEnrollment && viewEnrollment.status === "ACTIVE") {
      items.push({
        label: "Withdraw",
        icon: <PauseCircle className="w-3.5 h-3.5" />,
        tone: "danger",
        onClick: () =>
          setWithdrawTarget({
            enrollmentId: viewEnrollment.id,
            studentName,
            admissionNumber: st.admissionNumber,
            sessionName: viewEnrollment.academicSession.name,
          }),
      });
    }

    if (!isHistoricalSessionView && viewEnrollment && viewEnrollment.status === "WITHDRAWN") {
      items.push({
        label: "Undo Withdraw",
        icon: <RotateCcw className="w-3.5 h-3.5" />,
        onClick: () => void handleReinstateEnrollment(viewEnrollment.id, studentName),
      });
    }

    if (canSuspendStudent) {
      items.push({
        label: "Delete",
        icon: <Trash2 className="w-3.5 h-3.5" />,
        tone: "danger",
        onClick: () =>
          setDeleteTarget({
            id: st.id,
            studentName,
            admissionNumber: st.admissionNumber,
          }),
      });
    }

    return items;
  };

  const studentsPagination = usePagination(filteredStudents, 10);

  const pageActiveEnrollmentIds = studentsPagination.paginatedItems
    .map((st) => {
      const viewEnrollment = resolveEnrollmentForView(st);
      return viewEnrollment?.status === "ACTIVE" &&
        viewEnrollment.academicSession.status !== "COMPLETED"
        ? viewEnrollment.id
        : null;
    })
    .filter((id): id is string => Boolean(id));

  const allPageSelected =
    pageActiveEnrollmentIds.length > 0 &&
    pageActiveEnrollmentIds.every((id) => selectedEnrollmentIds.includes(id));

  const activeCatchupSession =
    catchupData?.sessions.find((s) => s.sessionId === catchupSessionId) ??
    catchupData?.sessions[0] ??
    null;
  const activeCatchupClass =
    activeCatchupSession?.classes.find((c) => c.schoolClassId === catchupClassId) ??
    activeCatchupSession?.classes[0] ??
    null;
  const catchupCanPromoteToNext = activeCatchupClass
    ? !activeCatchupClass.isGraduatingClass || activeCatchupClass.allowNextClassPromotion
    : false;
  const catchupCanGraduate = Boolean(activeCatchupClass?.isGraduatingClass);
  const catchupDestinationClasses = useMemo(() => {
    if (!catchupData?.classes || !activeCatchupClass) return [];
    return catchupData.classes.filter((c) => c.id !== activeCatchupClass.schoolClassId);
  }, [catchupData?.classes, activeCatchupClass]);

  const executeCatchupPromotions = async (
    key: string,
    items: Array<
      | { studentId: string; sourceEnrollmentId: string; action: "GRADUATE"; note: string }
      | {
          studentId: string;
          sourceEnrollmentId: string;
          action: "PROMOTE";
          targetClassId: string;
          note: string;
        }
    >,
    needsNextSession: boolean,
    successMessage: string,
  ) => {
    if (!activeCatchupSession?.promotionTermId || items.length === 0) {
      setError("This completed session does not have a Promotion Term configured.");
      return;
    }
    setCatchupBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/students/promotions", {
        method: "POST",
        body: JSON.stringify({
          promotionTermId: activeCatchupSession.promotionTermId,
          ...(needsNextSession
            ? catchupData?.activeTargetSession
              ? { targetAcademicSessionId: catchupData.activeTargetSession.id }
              : { autoCreateNextSession: true }
            : {}),
          items,
        }),
      });
      setCatchupRowTargets({});
      setNotice(successMessage);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to process catch-up promotion");
    } finally {
      setCatchupBusyKey(null);
    }
  };

  return (
    <AppShell activeNav="students" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Students"]}
        title="Students"
        subtitle={`Manage student records and session-aware enrollments within ${account?.branchName ?? "this branch"}.`}
        actions={
          <PrimaryButton
            type="button"
            onClick={() => {
              if (!admNo && account?.branchAdmissionPrefix) {
                setAdmNo(`${account.branchAdmissionPrefix}-`);
              }
              const defaultAdmitSes =
                sessions.find((s) => s.status === "ACTIVE") ??
                sessions.find((s) => s.status === "DRAFT");
              if (!sessionId && defaultAdmitSes) {
                setSessionId(defaultAdmitSes.id);
              }
              setAdmitModalOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Student</span>
          </PrimaryButton>
        }
      />

      {/* Stitch 4-Card Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Students"
          value={students.length}
          icon={<GraduationCap className="w-4 h-4" />}
        />
        <KpiCard
          label="Active Students"
          value={activeStudents}
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Placed in Session"
          value={enrolledCurrentCount}
          icon={<UserPlus className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Inactive / Archived"
          value={inactiveStudents}
          icon={<PauseCircle className="w-4 h-4" />}
        />
      </section>

      {catchupData && catchupData.totalPendingStudents > 0 && (
        <div className="rounded-[var(--radius-md)] border border-amber-500/35 bg-amber-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-0.5">
              <p className="font-semibold text-sm text-[var(--text-primary)]">
                Pending Carry-Over Promotions ({catchupData.totalPendingStudents})
              </p>
              <p className="text-[var(--text-muted)]">
                Students from completed session(s) still awaiting promotion, repeat, or graduation
                clearance into{" "}
                <strong>{catchupData.activeTargetSession?.name ?? "the next session"}</strong>.
              </p>
            </div>
          </div>
          <PrimaryButton
            type="button"
            onClick={() => setCatchupOpen(true)}
            className="py-1.5 px-3 text-xs"
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Open Carry-Over Queue</span>
          </PrimaryButton>
        </div>
      )}

      <SectionCard
        title={`Student Directory (${filteredStudents.length})`}
        description="Effective-dated class placement preserves complete historical session trajectories."
        noPadding
        actions={
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 min-w-[200px] sm:w-60 sm:flex-none">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name or admission #..."
                className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
              />
            </div>
            {sessions.length > 0 && (
              <select
                aria-label="Filter by session"
                value={sessionFilter}
                onChange={(e) => setSessionFilter(e.target.value)}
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
            <select
              aria-label="Filter by class"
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
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
            >
              <option value="ALL">Status: All</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="WITHDRAWN">Withdrawn</option>
              <option value="GRADUATED">Graduated</option>
            </select>
            {canReassignClass && selectedEnrollmentIds.length > 0 && (
              <PrimaryButton
                type="button"
                onClick={() => {
                  setBulkClassId("");
                  setBulkReassignOpen(true);
                }}
                className="py-1.5 px-3 text-xs"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>Bulk Reassign ({selectedEnrollmentIds.length})</span>
              </PrimaryButton>
            )}
          </div>
        }
      >
        {loading ? (
          <InlineLoadingState label="Loading students..." />
        ) : filteredStudents.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<GraduationCap className="w-5 h-5" />}
              title="No matching student records"
              description="Admit a student to this branch or adjust your class filter."
              action={
                <PrimaryButton
                  type="button"
                  onClick={() => {
                    const defaultAdmitSes =
                      sessions.find((s) => s.status === "ACTIVE") ??
                      sessions.find((s) => s.status === "DRAFT");
                    if (!sessionId && defaultAdmitSes) {
                      setSessionId(defaultAdmitSes.id);
                    }
                    setAdmitModalOpen(true);
                  }}
                >
                  Admit Student
                </PrimaryButton>
              }
            />
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-[var(--border-subtle)]">
              {canReassignClass && pageActiveEnrollmentIds.length > 0 && (
                <label className="px-4 py-2.5 bg-[var(--bg-surface-container)] flex items-center gap-2 text-xs font-semibold text-[var(--text-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allPageSelected}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedEnrollmentIds((prev) =>
                          Array.from(new Set([...prev, ...pageActiveEnrollmentIds])),
                        );
                      } else {
                        setSelectedEnrollmentIds((prev) =>
                          prev.filter((id) => !pageActiveEnrollmentIds.includes(id)),
                        );
                      }
                    }}
                    className="w-4 h-4 rounded border-[var(--border-strong)] accent-[var(--brand-primary)] cursor-pointer"
                  />
                  <span>Select all on page ({pageActiveEnrollmentIds.length})</span>
                </label>
              )}
              {studentsPagination.paginatedItems.map((st) => {
                const viewEnrollment = resolveEnrollmentForView(st);
                const activePlacement = viewEnrollment?.classPlacements.find(
                  (p) => p.effectiveTo === null,
                );
                const displayPlacement =
                  activePlacement ?? viewEnrollment?.classPlacements[0] ?? null;
                const selectableEnrollmentId =
                  viewEnrollment?.status === "ACTIVE" &&
                  viewEnrollment.academicSession.status !== "COMPLETED"
                    ? viewEnrollment.id
                    : null;
                const isChecked = selectableEnrollmentId
                  ? selectedEnrollmentIds.includes(selectableEnrollmentId)
                  : false;
                const effectiveStatus = resolveStudentEffectiveStatus(st);
                const actionItems = buildStudentRowActions(st);

                return (
                  <div key={st.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {canReassignClass && (
                          <input
                            type="checkbox"
                            disabled={!selectableEnrollmentId}
                            aria-label={`Select ${st.lastName} ${st.firstName}`}
                            checked={isChecked}
                            onChange={(e) => {
                              if (!selectableEnrollmentId) return;
                              setSelectedEnrollmentIds((prev) =>
                                e.target.checked
                                  ? Array.from(new Set([...prev, selectableEnrollmentId]))
                                  : prev.filter((id) => id !== selectableEnrollmentId),
                              );
                            }}
                            className="mt-1 w-4 h-4 rounded border-[var(--border-strong)] accent-[var(--brand-primary)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="font-semibold text-sm truncate">
                            {st.lastName} {st.firstName}
                          </p>
                          <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                            {st.admissionNumber} ·{" "}
                            {displayPlacement
                              ? `${displayPlacement.schoolClass.name}${
                                  displayPlacement.classArm
                                    ? ` (${displayPlacement.classArm.name})`
                                    : ""
                                }`
                              : "Unplaced"}
                            {viewEnrollment?.academicSession.name
                              ? ` · ${viewEnrollment.academicSession.name}`
                              : ""}
                          </p>
                        </div>
                      </div>
                      <RowActionMenu
                        items={actionItems}
                        label={`Actions for ${st.lastName} ${st.firstName}`}
                        disabled={submittingAction}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <StatusBadge status={effectiveStatus} dot>
                          {effectiveStatus}
                        </StatusBadge>
                        {st.portalAccount && !st.portalAccount.deactivatedAt ? (
                          st.portalAccount.account.status === "SUSPENDED" ? (
                            <StatusBadge status="SUSPENDED" dot>
                              Portal Suspended
                            </StatusBadge>
                          ) : (
                            <StatusBadge status="ACTIVE" dot>
                              Portal Enabled
                            </StatusBadge>
                          )
                        ) : (
                          <StatusBadge tone="neutral">Portal Not enabled</StatusBadge>
                        )}
                      </div>
                      {effectiveStatus === "SUSPENDED" && st.suspensionReason && (
                        <p className="text-[11px] text-[var(--text-muted)]">
                          Reason: {st.suspensionReason}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    {canReassignClass && (
                      <th className="px-4 py-3 w-10">
                        <input
                          type="checkbox"
                          aria-label="Select all students on page"
                          checked={allPageSelected}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedEnrollmentIds((prev) =>
                                Array.from(new Set([...prev, ...pageActiveEnrollmentIds])),
                              );
                            } else {
                              setSelectedEnrollmentIds((prev) =>
                                prev.filter((id) => !pageActiveEnrollmentIds.includes(id)),
                              );
                            }
                          }}
                          className="w-4 h-4 rounded border-[var(--border-strong)] accent-[var(--brand-primary)] cursor-pointer"
                        />
                      </th>
                    )}
                    <th className="px-5 py-3">Admission #</th>
                    <th className="px-5 py-3">Student Name</th>
                    <th className="px-5 py-3">Session</th>
                    <th className="px-5 py-3">Current Class</th>
                    <th className="px-5 py-3">Portal Login</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {studentsPagination.paginatedItems.map((st) => {
                    const viewEnrollment = resolveEnrollmentForView(st);
                    const activePlacement = viewEnrollment?.classPlacements.find(
                      (p) => p.effectiveTo === null,
                    );
                    const displayPlacement =
                      activePlacement ?? viewEnrollment?.classPlacements[0] ?? null;
                    const selectableEnrollmentId =
                      viewEnrollment?.status === "ACTIVE" &&
                      viewEnrollment.academicSession.status !== "COMPLETED"
                        ? viewEnrollment.id
                        : null;
                    const isChecked = selectableEnrollmentId
                      ? selectedEnrollmentIds.includes(selectableEnrollmentId)
                      : false;
                    const effectiveStatus = resolveStudentEffectiveStatus(st);
                    const actionItems = buildStudentRowActions(st);
                    return (
                      <tr key={st.id} className="hover:bg-[var(--bg-surface-container)]/50">
                        {canReassignClass && (
                          <td className="px-4 py-3.5">
                            <input
                              type="checkbox"
                              disabled={!selectableEnrollmentId}
                              aria-label={`Select ${st.lastName} ${st.firstName}`}
                              checked={isChecked}
                              onChange={(e) => {
                                if (!selectableEnrollmentId) return;
                                setSelectedEnrollmentIds((prev) =>
                                  e.target.checked
                                    ? Array.from(new Set([...prev, selectableEnrollmentId]))
                                    : prev.filter((id) => id !== selectableEnrollmentId),
                                );
                              }}
                              className="w-4 h-4 rounded border-[var(--border-strong)] accent-[var(--brand-primary)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            />
                          </td>
                        )}
                        <td className="px-5 py-3.5 font-mono-tabular text-xs font-medium">
                          {st.admissionNumber}
                        </td>
                        <td className="px-5 py-3.5 font-semibold">
                          {st.lastName} {st.firstName}
                        </td>
                        <td className="px-5 py-3.5 text-xs text-[var(--text-muted)]">
                          {viewEnrollment?.academicSession.name ?? "—"}
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          {displayPlacement
                            ? `${displayPlacement.schoolClass.name}${
                                displayPlacement.classArm
                                  ? ` · ${displayPlacement.classArm.name}`
                                  : ""
                              }`
                            : "Unplaced"}
                        </td>
                        <td className="px-5 py-3.5 text-xs">
                          {st.portalAccount && !st.portalAccount.deactivatedAt ? (
                            st.portalAccount.account.status === "SUSPENDED" ? (
                              <StatusBadge status="SUSPENDED" dot>
                                Suspended
                              </StatusBadge>
                            ) : (
                              <StatusBadge status="ACTIVE" dot>
                                Enabled
                              </StatusBadge>
                            )
                          ) : (
                            <StatusBadge tone="neutral">Not enabled</StatusBadge>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <StatusBadge status={effectiveStatus} dot>
                            {effectiveStatus}
                          </StatusBadge>
                          {effectiveStatus === "SUSPENDED" && st.suspensionReason && (
                            <p
                              className="mt-1 text-[11px] text-[var(--text-muted)] max-w-[200px] truncate"
                              title={st.suspensionReason}
                            >
                              {st.suspensionReason}
                            </p>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <RowActionMenu
                            items={actionItems}
                            label={`Actions for ${st.lastName} ${st.firstName}`}
                            disabled={submittingAction}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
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
      </SectionCard>

      <ModalDialog
        open={admitModalOpen}
        onClose={() => setAdmitModalOpen(false)}
        title="Admit & Place Student"
        subtitle="Creates a branch-scoped student profile and places them into an academic session and class."
      >
        <form onSubmit={handleRegisterStudent} autoComplete="off" className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Admission Number</label>
              <input
                type="text"
                required
                value={admNo}
                onChange={(e) => setAdmNo(e.target.value)}
                placeholder={
                  account?.branchAdmissionPrefix
                    ? `e.g. ${account.branchAdmissionPrefix}-001`
                    : "e.g. ADM-2026-001"
                }
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
              {account?.branchAdmissionPrefix && (
                <p className="text-[11px] text-[var(--text-muted)]">
                  Branch prefix <strong className="font-mono-tabular">{account.branchAdmissionPrefix}-</strong> pre-filled.
                </p>
              )}
            </div>
            <div className="space-y-1">
              <label htmlFor="branch-student-gender" className="text-xs font-semibold block">
                Gender
              </label>
              <select
                id="branch-student-gender"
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
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Academic Session</label>
              <select
                required
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="">Select session...</option>
                {sessions
                  .filter((s) => s.status === "ACTIVE" || s.status === "DRAFT")
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.status})
                    </option>
                  ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Class</label>
              <select
                required
                value={classId}
                onChange={(e) => setClassId(e.target.value)}
                disabled={!sessionId}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-50"
              >
                <option value="">
                  {sessionId ? "Select class..." : "Select session first"}
                </option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setAdmitModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={!admNo.trim() || !gender || !firstName.trim() || !lastName.trim() || !sessionId || !classId}
              disabledReason={
                sessions.filter((s) => s.status === "ACTIVE" || s.status === "DRAFT").length === 0
                  ? "Create an active or draft academic session first."
                  : classes.length === 0
                    ? "Create at least one class first."
                    : "Fill in all required student, session, and class fields."
              }
            >
              Admit Student
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={bulkReassignOpen}
        onClose={() => setBulkReassignOpen(false)}
        title={`Bulk Reassign Class (${selectedEnrollmentIds.length} Student(s))`}
        subtitle="Move selected active students cleanly (for start-of-session reshuffling or corrections) while preserving historical session records."
      >
        <form onSubmit={handleBulkReassignClass} className="space-y-4 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Destination Class</label>
            <select
              required
              aria-label="Bulk Destination Class"
              value={bulkClassId}
              onChange={(e) => setBulkClassId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              <option value="">Select destination class...</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setBulkReassignOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={submittingAction || !bulkClassId}>
              {submittingAction
                ? "Reassigning..."
                : `Reassign ${selectedEnrollmentIds.length} Student(s)`}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(reassignTarget)}
        onClose={() => setReassignTarget(null)}
        title={reassignTarget?.currentClassId ? "Reassign Student Class" : "Assign Student Class"}
        subtitle={
          reassignTarget
            ? `${reassignTarget.studentName} · ${reassignTarget.admissionNumber}`
            : undefined
        }
      >
        <form onSubmit={handleReassignClass} className="space-y-4 text-xs">
          <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 flex justify-between items-center">
            <span className="text-[var(--text-muted)]">Current Class</span>
            <span className="font-semibold text-sm">{reassignTarget?.currentClassName}</span>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">New Class</label>
            <select
              required
              value={reassignClassId}
              onChange={(e) => setReassignClassId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              <option value="">Select new class...</option>
              {classes
                .filter((c) => c.id !== reassignTarget?.currentClassId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setReassignTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={submittingAction || !reassignClassId}>
              {submittingAction ? "Reassigning..." : "Confirm Reassignment"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(portalTarget)}
        onClose={() => setPortalTarget(null)}
        title={
          portalTarget?.existingAccountId
            ? "Manage Student Portal Login"
            : "Create Student Portal Login"
        }
        subtitle={
          portalTarget
            ? `${portalTarget.studentName} · ${portalTarget.admissionNumber}`
            : undefined
        }
      >
        <form onSubmit={handleSavePortalLogin} autoComplete="off" className="space-y-4 text-xs">
          {portalTarget?.existingUsername ? (
            <div className="space-y-3">
              <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 flex justify-between items-center">
                <span className="text-[var(--text-muted)]">Admission Number</span>
                <span className="font-mono-tabular font-semibold text-sm">
                  {portalTarget.admissionNumber}
                </span>
              </div>
              <UsernameInput
                label="Portal Username"
                value={portalUsername}
                onChange={setPortalUsername}
                excludeAccountId={portalTarget.existingAccountId}
                onAvailabilityChange={setPortalUsernameValid}
              />
              {portalTarget.existingAccountId && canSuspendStudent && (
                <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">
                      Student Access:{" "}
                      {portalTarget.existingStatus === "SUSPENDED" ? "Suspended" : "Active"}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Suspend access temporarily (e.g. unpaid fees or school suspension) without
                      removing records.
                    </p>
                  </div>
                  <SecondaryButton
                    type="button"
                    disabled={submittingAction}
                    onClick={() => {
                      if (portalTarget.existingStatus === "SUSPENDED") {
                        void applyStudentSuspension(
                          portalTarget.studentId,
                          portalTarget.studentName,
                          "ACTIVE",
                        );
                      } else {
                        const existingStudent = students.find(
                          (s) => s.id === portalTarget.studentId,
                        );
                        setPortalTarget(null);
                        setSuspendReason(existingStudent?.suspensionReason ?? "");
                        setSuspendTarget({
                          studentId: portalTarget.studentId,
                          studentName: portalTarget.studentName,
                          admissionNumber: portalTarget.admissionNumber,
                          portalEnabled: true,
                        });
                      }
                    }}
                    className="py-1.5 px-2.5 text-xs shrink-0"
                  >
                    {portalTarget.existingStatus === "SUSPENDED" ? "Activate" : "Suspend"}
                  </SecondaryButton>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-[var(--text-muted)] leading-relaxed">
                Enable portal sign-in for <strong>{portalTarget?.studentName}</strong> so they can log
                in with their Admission Number (<strong>{portalTarget?.admissionNumber}</strong>) or
                username to view published results and download report cards.
              </p>
              <UsernameInput
                value={portalUsername}
                onChange={setPortalUsername}
                onAvailabilityChange={setPortalUsernameValid}
              />
            </div>
          )}
          <div className="space-y-1">
            <label className="font-semibold block">
              {portalTarget?.existingAccountId ? "New Password (Optional)" : "Password"}
            </label>
            <PasswordInput
              required={!portalTarget?.existingAccountId}
              minLength={8}
              autoComplete="new-password"
              value={portalPassword}
              onChange={(e) => setPortalPassword(e.target.value)}
              placeholder={
                portalTarget?.existingAccountId
                  ? "Leave blank to keep existing password"
                  : "Password (min 8 chars)"
              }
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setPortalTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                submittingAction ||
                !portalUsernameValid ||
                (!portalTarget?.existingAccountId && portalPassword.length < 8) ||
                Boolean(
                  portalTarget?.existingAccountId &&
                    portalPassword.length > 0 &&
                    portalPassword.length < 8,
                ) ||
                Boolean(
                  portalTarget?.existingAccountId &&
                    portalPassword.length === 0 &&
                    (portalUsername.trim().toLowerCase() ===
                      (portalTarget.existingUsername ?? "") ||
                      !portalUsername.trim()),
                )
              }
            >
              {submittingAction
                ? "Saving..."
                : portalTarget?.existingAccountId
                  ? "Save Login"
                  : "Create Login"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Student"
        subtitle={
          deleteTarget
            ? `${deleteTarget.studentName} · ${deleteTarget.admissionNumber}`
            : undefined
        }
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            Permanently remove <strong>{deleteTarget?.studentName}</strong>? Students with recorded
            scores, billing charges, promotions, or report cards cannot be deleted—use{" "}
            <strong>Withdraw</strong> or <strong>Suspend</strong> instead.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setDeleteTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="button"
              disabled={submittingAction}
              onClick={() => void handleConfirmDeleteStudent()}
            >
              {submittingAction ? "Deleting..." : "Delete Student"}
            </PrimaryButton>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog
        open={Boolean(suspendTarget)}
        onClose={() => {
          setSuspendTarget(null);
          setSuspendReason("");
        }}
        title="Suspend Student"
        subtitle={
          suspendTarget
            ? `${suspendTarget.studentName} · ${suspendTarget.admissionNumber}`
            : undefined
        }
      >
        <form onSubmit={handleConfirmSuspend} className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            Suspending marks the student as <strong>SUSPENDED</strong> across the school
            {suspendTarget?.portalEnabled
              ? " and immediately blocks portal login"
              : " (and blocks portal login when enabled)"}
            . Academic history and enrollments remain intact.
          </p>
          <div className="space-y-1.5">
            <label htmlFor="suspend-reason" className="font-semibold block">
              Reason for Suspension (Optional)
            </label>
            <textarea
              id="suspend-reason"
              rows={3}
              maxLength={500}
              value={suspendReason}
              onChange={(e) => setSuspendReason(e.target.value)}
              placeholder="e.g. School fees due, disciplinary suspension, administrative hold..."
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm resize-none"
            />
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {[
                "School fees due",
                "Outstanding tuition balance",
                "Disciplinary suspension",
              ].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setSuspendReason(preset)}
                  className="px-2 py-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)] text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton
              type="button"
              onClick={() => {
                setSuspendTarget(null);
                setSuspendReason("");
              }}
            >
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={submittingAction}>
              {submittingAction ? "Suspending..." : "Confirm Suspend"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(withdrawTarget)}
        onClose={() => setWithdrawTarget(null)}
        title="Withdraw Student Enrollment"
        subtitle={
          withdrawTarget
            ? `${withdrawTarget.studentName} · ${withdrawTarget.admissionNumber}`
            : undefined
        }
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            Use <strong>Withdraw</strong> when a student leaves or transfers out during{" "}
            <strong>{withdrawTarget?.sessionName}</strong>. This closes their active class
            placement while preserving all academic results and billing history.
          </p>
          <p className="text-[var(--text-muted)]">
            If this was done by mistake, you can restore their active enrollment and class placement
            anytime using <strong>Undo Withdraw</strong>.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setWithdrawTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="button"
              disabled={submittingAction}
              onClick={() => void handleConfirmWithdraw()}
            >
              {submittingAction ? "Withdrawing..." : "Confirm Withdraw"}
            </PrimaryButton>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog
        open={catchupOpen && Boolean(activeCatchupSession)}
        onClose={() => {
          if (!catchupBusyKey) setCatchupOpen(false);
        }}
        title="Pending Carry-Over Promotions"
        subtitle={
          catchupData?.activeTargetSession
            ? `Promoting into ${catchupData.activeTargetSession.name}`
            : "Completed-session students awaiting next-session placement"
        }
        maxWidth="max-w-4xl"
      >
        {activeCatchupSession && activeCatchupClass && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Completed session"
                  value={activeCatchupSession.sessionId}
                  onChange={(e) => {
                    const nextSes = catchupData?.sessions.find(
                      (s) => s.sessionId === e.target.value,
                    );
                    if (!nextSes) return;
                    setCatchupSessionId(nextSes.sessionId);
                    const firstCls = nextSes.classes[0];
                    setCatchupClassId(firstCls?.schoolClassId ?? "");
                    setCatchupBatchTargetClassId(firstCls?.suggestedTargetClassId ?? "");
                    setCatchupRowTargets({});
                  }}
                  className="px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                >
                  {catchupData?.sessions.map((ses) => (
                    <option key={ses.sessionId} value={ses.sessionId}>
                      {ses.sessionName} ({ses.pendingCount} pending)
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Source class"
                  value={activeCatchupClass.schoolClassId}
                  onChange={(e) => {
                    const nextCls = activeCatchupSession.classes.find(
                      (c) => c.schoolClassId === e.target.value,
                    );
                    if (!nextCls) return;
                    setCatchupClassId(nextCls.schoolClassId);
                    setCatchupBatchTargetClassId(nextCls.suggestedTargetClassId || "");
                    setCatchupRowTargets({});
                  }}
                  className="px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                >
                  {activeCatchupSession.classes.map((cls) => (
                    <option key={cls.schoolClassId} value={cls.schoolClassId}>
                      {cls.schoolClassName} ({cls.students.length})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {catchupCanPromoteToNext && (
                  <>
                    <span className="text-[var(--text-muted)] font-medium">Promote all to:</span>
                    <select
                      aria-label="Catch-up promote all to"
                      value={catchupBatchTargetClassId}
                      onChange={(e) => setCatchupBatchTargetClassId(e.target.value)}
                      className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium min-w-[150px]"
                    >
                      <option value="">Select next class...</option>
                      {catchupDestinationClasses.map((cls) => (
                        <option key={cls.id} value={cls.id}>
                          {cls.name}
                        </option>
                      ))}
                    </select>
                    <PrimaryButton
                      type="button"
                      disabled={
                        Boolean(catchupBusyKey) ||
                        !activeCatchupSession.promotionTermId ||
                        activeCatchupClass.students.some(
                          (st) => !(catchupRowTargets[st.studentId] || catchupBatchTargetClassId),
                        )
                      }
                      onClick={() => {
                        const items = activeCatchupClass.students.map((st) => ({
                          studentId: st.studentId,
                          sourceEnrollmentId: st.enrollmentId,
                          action: "PROMOTE" as const,
                          targetClassId:
                            catchupRowTargets[st.studentId] || catchupBatchTargetClassId,
                          note: "Branch carry-over batch promotion",
                        }));
                        void executeCatchupPromotions(
                          "CATCHUP:ALL:PROMOTE",
                          items,
                          true,
                          `Promoted all ${items.length} carry-over student(s) from ${activeCatchupClass.schoolClassName}.`,
                        );
                      }}
                      className="py-1.5 px-3 text-xs"
                    >
                      <TrendingUp className="w-3.5 h-3.5" />
                      <span>
                        {catchupBusyKey === "CATCHUP:ALL:PROMOTE"
                          ? "Promoting..."
                          : `Promote All (${activeCatchupClass.students.length})`}
                      </span>
                    </PrimaryButton>
                  </>
                )}
                {catchupCanGraduate && (
                  <SecondaryButton
                    type="button"
                    disabled={Boolean(catchupBusyKey) || !activeCatchupSession.promotionTermId}
                    onClick={() => {
                      const items = activeCatchupClass.students.map((st) => ({
                        studentId: st.studentId,
                        sourceEnrollmentId: st.enrollmentId,
                        action: "GRADUATE" as const,
                        note: "Branch carry-over batch graduation",
                      }));
                      void executeCatchupPromotions(
                        "CATCHUP:ALL:GRADUATE",
                        items,
                        false,
                        `Graduated all ${items.length} student(s) from ${activeCatchupClass.schoolClassName}.`,
                      );
                    }}
                    className="py-1.5 px-3 text-xs"
                  >
                    <GraduationCap className="w-3.5 h-3.5" />
                    <span>
                      {catchupBusyKey === "CATCHUP:ALL:GRADUATE"
                        ? "Graduating..."
                        : `Graduate All (${activeCatchupClass.students.length})`}
                    </span>
                  </SecondaryButton>
                )}
              </div>
            </div>

            {!activeCatchupSession.promotionTermId && (
              <p className="text-[var(--status-error)] font-medium">
                No Promotion Term is configured on {activeCatchupSession.sessionName}. Mark a term
                as Promotion Term in Sessions &amp; Terms before running catch-up promotions.
              </p>
            )}

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] overflow-x-auto max-h-[55vh] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5 text-right">Avg</th>
                    {catchupCanPromoteToNext && <th className="px-4 py-2.5">Next Class</th>}
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {activeCatchupClass.students.map((st) => {
                    const effectiveTargetId =
                      catchupRowTargets[st.studentId] || catchupBatchTargetClassId;
                    const targetClassName =
                      catchupDestinationClasses.find((c) => c.id === effectiveTargetId)?.name ??
                      "next class";
                    return (
                      <tr key={st.studentId} className="hover:bg-[var(--bg-surface-container)]/40">
                        <td className="px-4 py-2.5">
                          <p className="font-semibold text-sm">{st.fullName}</p>
                          <p className="font-mono-tabular text-[var(--text-muted)]">
                            {st.admissionNumber}
                            {st.armName ? ` · ${st.armName}` : ""}
                          </p>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold whitespace-nowrap">
                          {st.cumulativeAverage !== null ? (
                            <span>
                              {st.cumulativeAverage.toFixed(1)}
                              {st.gradeLabel ? ` ${st.gradeLabel}` : ""}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        {catchupCanPromoteToNext && (
                          <td className="px-4 py-2.5">
                            <select
                              aria-label={`Next class for ${st.fullName}`}
                              value={effectiveTargetId}
                              onChange={(e) =>
                                setCatchupRowTargets((prev) => ({
                                  ...prev,
                                  [st.studentId]: e.target.value,
                                }))
                              }
                              className="px-2.5 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs min-w-[140px]"
                            >
                              <option value="">Select class...</option>
                              {catchupDestinationClasses.map((cls) => (
                                <option key={cls.id} value={cls.id}>
                                  {cls.name}
                                </option>
                              ))}
                            </select>
                          </td>
                        )}
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            {catchupCanPromoteToNext && (
                              <PrimaryButton
                                type="button"
                                disabled={
                                  Boolean(catchupBusyKey) ||
                                  !effectiveTargetId ||
                                  !activeCatchupSession.promotionTermId
                                }
                                onClick={() =>
                                  void executeCatchupPromotions(
                                    `${st.studentId}:PROMOTE`,
                                    [
                                      {
                                        studentId: st.studentId,
                                        sourceEnrollmentId: st.enrollmentId,
                                        action: "PROMOTE",
                                        targetClassId: effectiveTargetId,
                                        note: "Branch carry-over promotion",
                                      },
                                    ],
                                    true,
                                    `Promoted ${st.fullName} to ${targetClassName}.`,
                                  )
                                }
                                className="py-1 px-2.5 text-xs"
                              >
                                <TrendingUp className="w-3 h-3" />
                                <span>Promote</span>
                              </PrimaryButton>
                            )}
                            {catchupCanGraduate && (
                              <SecondaryButton
                                type="button"
                                disabled={
                                  Boolean(catchupBusyKey) || !activeCatchupSession.promotionTermId
                                }
                                onClick={() =>
                                  void executeCatchupPromotions(
                                    `${st.studentId}:GRADUATE`,
                                    [
                                      {
                                        studentId: st.studentId,
                                        sourceEnrollmentId: st.enrollmentId,
                                        action: "GRADUATE",
                                        note: "Branch carry-over graduation",
                                      },
                                    ],
                                    false,
                                    `Graduated ${st.fullName}.`,
                                  )
                                }
                                className="py-1 px-2.5 text-xs"
                              >
                                <GraduationCap className="w-3 h-3" />
                                <span>Graduate</span>
                              </SecondaryButton>
                            )}
                            <SecondaryButton
                              type="button"
                              disabled={
                                Boolean(catchupBusyKey) || !activeCatchupSession.promotionTermId
                              }
                              onClick={() =>
                                void executeCatchupPromotions(
                                  `${st.studentId}:REPEAT`,
                                  [
                                    {
                                      studentId: st.studentId,
                                      sourceEnrollmentId: st.enrollmentId,
                                      action: "PROMOTE",
                                      targetClassId: activeCatchupClass.schoolClassId,
                                      note: "Branch carry-over repeat",
                                    },
                                  ],
                                  true,
                                  `${st.fullName} placed to repeat ${activeCatchupClass.schoolClassName}.`,
                                )
                              }
                              className="py-1 px-2.5 text-xs"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Repeat</span>
                            </SecondaryButton>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </ModalDialog>
    </AppShell>
  );
}
