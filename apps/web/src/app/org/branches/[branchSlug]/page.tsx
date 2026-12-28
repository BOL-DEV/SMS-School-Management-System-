"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  BRANCH_ADMIN_PERMISSION_DEFINITIONS,
  type AuthAccountDto,
} from "@bolxolve/contracts";
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  ClipboardCheck,
  Download,
  Eye,
  GraduationCap,
  Info,
  KeyRound,
  Pencil,
  Plus,
  School,
  Search,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { ClassesSubjectsSection } from "@/components/academics/classes-subjects-section";
import {
  fetchSessionCompletionReadiness,
  SessionReadinessWarningModal,
  type SessionReadinessPromptState,
} from "@/components/academics/session-readiness-modal";
import { UsernameInput } from "@/components/ui/username-input";
import {
  BRANCH_PERMISSION_PRESETS,
  PermissionSelector,
  filterPresetsByAllowedKeys,
} from "@/components/ui/permission-selector";
import {
  EmptyState,
  KpiCard,
  ModalDialog,
  PageHeader,
  PageLoadingState,
  PasswordInput,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import { useToast } from "@/components/ui/toast";
import { resolveDefaultTermStartDate } from "@/lib/academic-calendar";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import type { OrgBranchControlDetailDto } from "@/lib/org-types";

interface OwnerStudentResultSubject {
  classSubjectId: string;
  subjectId: string;
  subjectName: string;
  subjectCode: string;
  combinedPercentage: number | null;
  combinedGradeLabel: string | null;
  combinedGradeRemark: string | null;
  subjectPosition: string | null;
  termScores: Array<{
    termId: string;
    termName: string;
    sheetStatus: string;
    subjectTermStatus: string;
    totalScore: number | null;
    percentage: number | null;
    gradeLabel: string | null;
    gradeRemark: string | null;
    components: Array<{
      id: string;
      code: string;
      name: string;
      maxScore: number;
      entryStatus: string;
      score: number | null;
    }>;
  }>;
}

interface OwnerStudentResultRow {
  studentId: string;
  enrollmentId: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  fullName: string;
  studentStatus: string;
  enrollmentStatus: string;
  schoolClass: { id: string; name: string; code: string };
  classArm: { id: string; name: string } | null;
  offeredSubjectCount: number;
  scoredSubjectCount: number;
  overallAverage: number | null;
  overallGrade: string | null;
  classPosition: string | null;
  subjects: OwnerStudentResultSubject[];
}

interface OwnerStudentOverviewResponse {
  session: { id: string; name: string; status: string } | null;
  availableTerms: Array<{
    id: string;
    name: string;
    sequenceNumber: number;
    status: string;
    isPromotionTerm: boolean;
  }>;
  selectedTermIds: string[];
  students: OwnerStudentResultRow[];
}

type BranchTab =
  | "overview"
  | "administrators"
  | "teachers"
  | "students"
  | "classes"
  | "academics"
  | "results";

function deriveClassCode(name: string): string {
  return (
    name
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "")
      .slice(0, 40) || "CLASS"
  );
}

export default function OrganizationBranchDetailsPage() {
  const params = useParams<{ branchSlug: string }>();
  const branchSlug = params.branchSlug;
  const router = useRouter();
  const feedback = useToast();

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [detail, setDetail] = useState<OrgBranchControlDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<BranchTab>("overview");
  const [submitting, setSubmitting] = useState(false);

  // Branch status modal
  const [statusModalOpen, setStatusModalOpen] = useState(false);

  // Filters
  const [teacherSearch, setTeacherSearch] = useState("");
  const [studentSearch, setStudentSearch] = useState("");
  const [orgSessionFilter, setOrgSessionFilter] = useState("ALL");

  // Create / Edit Branch Admin modals
  const [createAdminOpen, setCreateAdminOpen] = useState(false);
  const [newAdminName, setNewAdminName] = useState("");
  const [newAdminUsername, setNewAdminUsername] = useState("");
  const [newAdminUsernameValid, setNewAdminUsernameValid] = useState(true);
  const [newAdminRoleName, setNewAdminRoleName] = useState("");
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminPassword, setNewAdminPassword] = useState("");
  const [newAdminPermKeys, setNewAdminPermKeys] = useState<string[]>([]);

  const [editAdminTarget, setEditAdminTarget] = useState<{
    id: string;
    username: string;
  } | null>(null);
  const [editAdminFullName, setEditAdminFullName] = useState("");
  const [editAdminRoleName, setEditAdminRoleName] = useState("");
  const [editAdminEmail, setEditAdminEmail] = useState("");
  const [editAdminPermKeys, setEditAdminPermKeys] = useState<string[]>([]);
  const [editAdminInitial, setEditAdminInitial] = useState<{
    fullName: string;
    roleName: string;
    email: string;
    permKeysKey: string;
  } | null>(null);

  // Reset Password modal (shared for admins, teachers, student portal accounts)
  const [resetTarget, setResetTarget] = useState<{
    id: string;
    fullName: string;
    username: string;
  } | null>(null);
  const [resetTempPassword, setResetTempPassword] = useState("");

  // Teacher modals (Create, Edit, Assign Class, Assign Subject)
  const [createTeacherOpen, setCreateTeacherOpen] = useState(false);
  const [newTeacherName, setNewTeacherName] = useState("");
  const [newTeacherUsername, setNewTeacherUsername] = useState("");
  const [newTeacherUsernameValid, setNewTeacherUsernameValid] = useState(true);
  const [newTeacherEmail, setNewTeacherEmail] = useState("");
  const [newTeacherPassword, setNewTeacherPassword] = useState("");

  const [editTeacherTarget, setEditTeacherTarget] = useState<{
    accountId: string;
    username: string;
    initialName: string;
    initialEmail: string;
  } | null>(null);
  const [editTeacherName, setEditTeacherName] = useState("");
  const [editTeacherEmail, setEditTeacherEmail] = useState("");

  const [assignClassTarget, setAssignClassTarget] = useState<{
    teacherProfileId: string;
    fullName: string;
  } | null>(null);
  const [assignClassSessionId, setAssignClassSessionId] = useState("");
  const [assignClassId, setAssignClassId] = useState("");
  const [assignClassDate, setAssignClassDate] = useState(new Date().toISOString().slice(0, 10));

  const [assignSubjectTarget, setAssignSubjectTarget] = useState<{
    teacherProfileId: string;
    fullName: string;
  } | null>(null);
  const [assignSubSessionId, setAssignSubSessionId] = useState("");
  const [assignSubClassId, setAssignSubClassId] = useState("");
  const [assignSubSubjectId, setAssignSubSubjectId] = useState("");
  const [assignSubDate, setAssignSubDate] = useState(new Date().toISOString().slice(0, 10));

  // Student modals (Register, Edit, Enroll, Provision Portal)
  const [createStudentOpen, setCreateStudentOpen] = useState(false);
  const [newStudentAdmNo, setNewStudentAdmNo] = useState("");
  const [newStudentFirst, setNewStudentFirst] = useState("");
  const [newStudentLast, setNewStudentLast] = useState("");
  const [newStudentGender, setNewStudentGender] = useState("");
  const [newStudentEmail, setNewStudentEmail] = useState("");
  const [newStudentEnrollNow, setNewStudentEnrollNow] = useState(false);
  const [newStudentSessionId, setNewStudentSessionId] = useState("");
  const [newStudentClassId, setNewStudentClassId] = useState("");
  const [newStudentEnrollDate, setNewStudentEnrollDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [newStudentPortalNow, setNewStudentPortalNow] = useState(false);
  const [newStudentPortalUsername, setNewStudentPortalUsername] = useState("");
  const [newStudentPortalUsernameValid, setNewStudentPortalUsernameValid] = useState(true);
  const [newStudentPortalPwd, setNewStudentPortalPwd] = useState("");

  const [editStudentTarget, setEditStudentTarget] = useState<{
    id: string;
    admissionNumber: string;
    initialFirst: string;
    initialLast: string;
    initialGender: string;
    initialEmail: string;
    initialStatus: string;
    initialSuspensionReason: string;
  } | null>(null);
  const [editStudentFirst, setEditStudentFirst] = useState("");
  const [editStudentLast, setEditStudentLast] = useState("");
  const [editStudentGender, setEditStudentGender] = useState("");
  const [editStudentEmail, setEditStudentEmail] = useState("");
  const [editStudentStatus, setEditStudentStatus] = useState("ACTIVE");
  const [editStudentSuspensionReason, setEditStudentSuspensionReason] = useState("");

  const [enrollStudentTarget, setEnrollStudentTarget] = useState<{
    id: string;
    fullName: string;
    admissionNumber: string;
  } | null>(null);
  const [enrollSessionId, setEnrollSessionId] = useState("");
  const [enrollClassId, setEnrollClassId] = useState("");
  const [enrollDate, setEnrollDate] = useState(new Date().toISOString().slice(0, 10));

  const [reassignStudentTarget, setReassignStudentTarget] = useState<{
    enrollmentId: string;
    fullName: string;
    admissionNumber: string;
    currentClassId: string | null;
    currentClassName: string;
  } | null>(null);
  const [reassignStudentClassId, setReassignStudentClassId] = useState("");

  const [provisionPortalStudent, setProvisionPortalStudent] = useState<{
    id: string;
    fullName: string;
    admissionNumber: string;
  } | null>(null);
  const [provisionPortalUsername, setProvisionPortalUsername] = useState("");
  const [provisionPortalUsernameValid, setProvisionPortalUsernameValid] = useState(true);
  const [provisionPortalPwd, setProvisionPortalPwd] = useState("");

  // Classes & Subjects modals
  const [createClassOpen, setCreateClassOpen] = useState(false);
  const [newClassName, setNewClassName] = useState("");
  const [newClassIsGraduating, setNewClassIsGraduating] = useState(false);
  const [newClassAllowNextPromotion, setNewClassAllowNextPromotion] = useState(false);
  const [newClassDefaultNextClassId, setNewClassDefaultNextClassId] = useState("");

  const [editClassTarget, setEditClassTarget] = useState<{
    id: string;
    initialName: string;
  } | null>(null);
  const [editClassName, setEditClassName] = useState("");

  const [addSubjectOpen, setAddSubjectOpen] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState("");
  const [newSubjectDesc, setNewSubjectDesc] = useState("");
  const [subjectSessionId, setSubjectSessionId] = useState("");
  const [selectedSubjectClassIds, setSelectedSubjectClassIds] = useState<string[]>([]);

  // Academic Sessions & Terms modals
  const [createSessionOpen, setCreateSessionOpen] = useState(false);
  const [newSessionName, setNewSessionName] = useState("");
  const [newSessionStart, setNewSessionStart] = useState("");
  const [newSessionEnd, setNewSessionEnd] = useState("");
  const [newSessionActivate, setNewSessionActivate] = useState(false);

  const [editSessionTarget, setEditSessionTarget] = useState<{
    id: string;
    name: string;
    initialName: string;
    initialStart: string;
    initialEnd: string;
  } | null>(null);
  const [editSessionName, setEditSessionName] = useState("");
  const [editSessionStart, setEditSessionStart] = useState("");
  const [editSessionEnd, setEditSessionEnd] = useState("");
  const [sessionReadinessPrompt, setSessionReadinessPrompt] =
    useState<SessionReadinessPromptState | null>(null);

  const [deleteSessionTarget, setDeleteSessionTarget] = useState<{
    id: string;
    name: string;
    termCount: number;
  } | null>(null);

  const [addTermSession, setAddTermSession] = useState<{ id: string; name: string } | null>(null);
  const [newTermName, setNewTermName] = useState("");
  const [newTermStart, setNewTermStart] = useState("");
  const [newTermEnd, setNewTermEnd] = useState("");
  const [newTermPromo, setNewTermPromo] = useState(false);

  const [editTermTarget, setEditTermTarget] = useState<{
    id: string;
    name: string;
    initialName: string;
    initialSeq: string;
    initialStart: string;
    initialEnd: string;
    initialPromo: boolean;
  } | null>(null);
  const [editTermName, setEditTermName] = useState("");
  const [editTermSeq, setEditTermSeq] = useState("1");
  const [editTermStart, setEditTermStart] = useState("");
  const [editTermEnd, setEditTermEnd] = useState("");
  const [editTermPromo, setEditTermPromo] = useState(false);

  const [deleteStudentTarget, setDeleteStudentTarget] = useState<{
    id: string;
    fullName: string;
    admissionNumber: string;
  } | null>(null);

  const [resultsSessionId, setResultsSessionId] = useState<string>("");
  const [selectedResultTermIds, setSelectedResultTermIds] = useState<string[]>([]);
  const [ownerClassFilter, setOwnerClassFilter] = useState("ALL");
  const [ownerStudentResultSearch, setOwnerStudentResultSearch] = useState("");
  const [studentOverview, setStudentOverview] = useState<OwnerStudentOverviewResponse | null>(null);
  const [studentOverviewLoading, setStudentOverviewLoading] = useState(false);
  const [selectedOwnerStudentResult, setSelectedOwnerStudentResult] =
    useState<OwnerStudentResultRow | null>(null);
  const [downloadingPdfId, setDownloadingPdfId] = useState<string | null>(null);
  const resultsSessionRef = { current: resultsSessionId };
  const selectedTermIdsRef = { current: selectedResultTermIds };
  const ownerClassFilterRef = { current: ownerClassFilter };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const t = new URLSearchParams(window.location.search).get("tab");
    if (
      t === "overview" ||
      t === "administrators" ||
      t === "teachers" ||
      t === "students" ||
      t === "classes" ||
      t === "academics" ||
      t === "results"
    ) {
      setActiveTab(t);
    }
  }, []);

  const loadStudentOverview = useCallback(
    async (
      branchId: string,
      opts?: { sessionId?: string; termIds?: string[]; classId?: string },
    ) => {
      setStudentOverviewLoading(true);
      try {
        const params = new URLSearchParams({ branchId });
        if (opts?.sessionId) params.set("academicSessionId", opts.sessionId);
        if (opts?.termIds && opts.termIds.length > 0) {
          params.set("termIds", opts.termIds.join(","));
        }
        if (opts?.classId && opts.classId !== "ALL") {
          params.set("schoolClassId", opts.classId);
        }
        const overview = await apiFetch<OwnerStudentOverviewResponse>(
          `/api/v1/results/student-overview?${params.toString()}`,
        );
        setStudentOverview(overview);
        if (overview.session?.id) {
          setResultsSessionId(overview.session.id);
        }
        setSelectedResultTermIds(overview.selectedTermIds);
      } catch {
        setStudentOverview(null);
      } finally {
        setStudentOverviewLoading(false);
      }
    },
    [],
  );

  const loadDetail = useCallback(
    async (orgId: string) => {
      const res = await apiFetch<OrgBranchControlDetailDto>(
        `/api/v1/organizations/${orgId}/branches/${branchSlug}/detail`,
      );
      setDetail(res);

      if (res.academicSessions.length > 0) {
        const activeSes =
          res.academicSessions.find((s) => s.status === "ACTIVE") ?? res.academicSessions[0];
        setNewStudentSessionId((prev) => prev || activeSes.id);
        setEnrollSessionId((prev) => prev || activeSes.id);
        setAssignClassSessionId((prev) => prev || activeSes.id);
        setAssignSubSessionId((prev) => prev || activeSes.id);
        setSubjectSessionId((prev) => prev || activeSes.id);
        const defaultResSession =
          res.academicSessions.find((s) => s.status === "ACTIVE") ??
          res.academicSessions.find((s) => s.terms.length > 0) ??
          res.academicSessions[0];
        await loadStudentOverview(res.branch.id, {
          sessionId: resultsSessionRef.current || defaultResSession.id,
          termIds:
            selectedTermIdsRef.current.length > 0 ? selectedTermIdsRef.current : undefined,
          classId: ownerClassFilterRef.current,
        });
      } else {
        setStudentOverview(null);
      }
      if (res.schoolClasses.length > 0) {
        setNewStudentClassId((prev) => prev || res.schoolClasses[0].id);
        setEnrollClassId((prev) => prev || res.schoolClasses[0].id);
        setAssignClassId((prev) => prev || res.schoolClasses[0].id);
        setAssignSubClassId((prev) => prev || res.schoolClasses[0].id);
      }
      if (res.subjects.length > 0) {
        setAssignSubSubjectId((prev) => prev || res.subjects[0].id);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [branchSlug, loadStudentOverview],
  );

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        if (res.account.scopeType === "ORGANIZATION" && res.account.organizationId) {
          await loadDetail(res.account.organizationId).catch(() => {});
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, loadDetail]);

  const reload = async () => {
    if (account?.organizationId) {
      await loadDetail(account.organizationId);
    }
  };

  // Filtered lists & paginators (always initialized before early returns per React hook rules)
  const adminAccounts = (detail?.branchAccounts ?? []).filter(
    (a) => !a.teacherProfile && !a.studentPortalAccount,
  );
  const filteredTeachers = (detail?.teachers ?? []).filter((t) => {
    const q = teacherSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      t.account.fullName.toLowerCase().includes(q) ||
      t.account.username.toLowerCase().includes(q)
    );
  });
  const filteredStudents = (detail?.students ?? []).filter((st) => {
    const matchesSession =
      orgSessionFilter === "ALL" ||
      st.enrollments.some((enr) => enr.academicSession.id === orgSessionFilter);
    if (!matchesSession) return false;
    const q = studentSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      st.admissionNumber.toLowerCase().includes(q) ||
      st.firstName.toLowerCase().includes(q) ||
      st.lastName.toLowerCase().includes(q)
    );
  });
  const filteredOwnerStudentResults = (studentOverview?.students ?? []).filter((stu) => {
    const matchesClass =
      ownerClassFilter === "ALL" || stu.schoolClass.id === ownerClassFilter;
    if (!matchesClass) return false;
    const q = ownerStudentResultSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      stu.fullName.toLowerCase().includes(q) ||
      stu.admissionNumber.toLowerCase().includes(q) ||
      stu.schoolClass.name.toLowerCase().includes(q)
    );
  });
  const adminsPagination = usePagination(adminAccounts, 10);
  const teachersPagination = usePagination(filteredTeachers, 10);
  const studentsPagination = usePagination(filteredStudents, 10);
  const ownerStudentResultsPagination = usePagination(filteredOwnerStudentResults, 12);

  const handleToggleResultTerm = async (termId: string) => {
    if (!detail) return;
    const exists = selectedResultTermIds.includes(termId);
    const nextIds = exists
      ? selectedResultTermIds.filter((id) => id !== termId)
      : [...selectedResultTermIds, termId];
    if (nextIds.length === 0) return;
    setSelectedResultTermIds(nextIds);
    await loadStudentOverview(detail.branch.id, {
      sessionId: resultsSessionId,
      termIds: nextIds,
      classId: ownerClassFilter,
    });
  };

  const handleSelectAllResultTerms = async () => {
    if (!detail || !studentOverview?.availableTerms.length) return;
    const allIds = studentOverview.availableTerms.map((t) => t.id);
    setSelectedResultTermIds(allIds);
    await loadStudentOverview(detail.branch.id, {
      sessionId: resultsSessionId,
      termIds: allIds,
      classId: ownerClassFilter,
    });
  };

  const handleDownloadStudentCustomPdf = async (stu: OwnerStudentResultRow) => {
    if (!detail || selectedResultTermIds.length === 0) return;
    setDownloadingPdfId(stu.enrollmentId);
    try {
      const csrfMatch = document.cookie
        .split("; ")
        .find((row) => row.startsWith("bolxolve_csrf="));
      const csrfToken = csrfMatch ? decodeURIComponent(csrfMatch.split("=")[1] ?? "") : "";
      const res = await fetch("/api/v1/reports/custom-pdf", {
        method: "POST",
        credentials: "include",
        headers: {
          "content-type": "application/json",
          ...(csrfToken ? { "x-csrf-token": csrfToken } : {}),
        },
        body: JSON.stringify({
          branchId: detail.branch.id,
          studentEnrollmentId: stu.enrollmentId,
          academicTermIds: selectedResultTermIds,
          includeSubjectPosition: true,
          includeClassPosition: true,
        }),
      });
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        throw new Error(errPayload?.error?.message ?? "Failed to download PDF");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${stu.admissionNumber}-results.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      feedback.error(err instanceof Error ? err.message : "Failed to download report PDF");
    } finally {
      setDownloadingPdfId(null);
    }
  };

  const handleDeleteStudent = async () => {
    if (!detail || !deleteStudentTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(
        `/api/v1/students/${encodeURIComponent(deleteStudentTarget.id)}?branchId=${encodeURIComponent(detail.branch.id)}`,
        { method: "DELETE" },
      );
      feedback.success(
        `Deleted student ${deleteStudentTarget.fullName} (${deleteStudentTarget.admissionNumber}).`,
      );
      setDeleteStudentTarget(null);
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to delete student");
    } finally {
      setSubmitting(false);
    }
  };

  // Action handlers
  const handleToggleStatus = async () => {
    if (!detail || !account?.organizationId) return;
    setSubmitting(true);
    const nextStatus = detail.branch.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
    try {
      await apiFetch(`/api/v1/branches/${detail.branch.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      feedback.success(
        `${detail.branch.name} is now ${nextStatus === "ACTIVE" ? "Active" : "Suspended"}.`,
      );
      setStatusModalOpen(false);
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to update branch");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleAccountStatus = async (
    targetId: string,
    fullName: string,
    currentStatus: string,
  ) => {
    const nextStatus = currentStatus === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/accounts/${targetId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      feedback.success(`${fullName} access set to ${nextStatus}.`);
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to update account access",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/accounts/${resetTarget.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ password: resetTempPassword }),
      });
      feedback.success(`Password updated for ${resetTarget.fullName}.`);
      setResetTarget(null);
      setResetTempPassword("");
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to reset account password",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || newAdminPermKeys.length === 0) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ account: { username: string; fullName: string } }>(
        "/api/v1/accounts",
        {
          method: "POST",
          body: JSON.stringify({
            fullName: newAdminName.trim(),
            ...(newAdminUsername.trim() ? { username: newAdminUsername.trim() } : {}),
            roleName: newAdminRoleName.trim() || "Branch Administrator",
            ...(newAdminEmail.trim() ? { email: newAdminEmail.trim() } : {}),
            password: newAdminPassword,
            scopeType: "BRANCH",
            branchId: detail.branch.id,
            permissionKeys: newAdminPermKeys,
          }),
        },
      );
      feedback.success(`Created branch administrator ${res.account.fullName} (${res.account.username}).`);
      setCreateAdminOpen(false);
      setNewAdminName("");
      setNewAdminUsername("");
      setNewAdminRoleName("");
      setNewAdminEmail("");
      setNewAdminPassword("");
      setNewAdminPermKeys([]);
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to create branch administrator",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const openEditBranchAdmin = (acc: OrgBranchControlDetailDto["branchAccounts"][number]) => {
    const primaryRole = acc.accountRoles[0]?.role;
    const keys = Array.from(
      new Set(
        acc.accountRoles.flatMap((ar) =>
          (ar.role.rolePermissions ?? []).map((rp) => rp.permission.key),
        ),
      ),
    );
    const nextRoleName = primaryRole?.name ?? "Branch Administrator";
    setEditAdminTarget({ id: acc.id, username: acc.username });
    setEditAdminFullName(acc.fullName);
    setEditAdminRoleName(nextRoleName);
    setEditAdminEmail(acc.email ?? "");
    setEditAdminPermKeys(keys);
    setEditAdminInitial({
      fullName: acc.fullName.trim(),
      roleName: nextRoleName.trim(),
      email: (acc.email ?? "").trim(),
      permKeysKey: [...keys].sort().join(","),
    });
  };

  const handleUpdateBranchAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!editAdminTarget || editAdminPermKeys.length === 0) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/accounts/${editAdminTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          fullName: editAdminFullName.trim(),
          roleName: editAdminRoleName.trim() || "Branch Administrator",
          email: editAdminEmail.trim() || null,
          permissionKeys: editAdminPermKeys,
        }),
      });
      feedback.success(`Updated ${editAdminFullName.trim()}.`);
      setEditAdminTarget(null);
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to update branch administrator",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateTeacher = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ account: { username: string; fullName: string } }>(
        "/api/v1/teachers",
        {
          method: "POST",
          body: JSON.stringify({
            branchId: detail.branch.id,
            fullName: newTeacherName.trim(),
            ...(newTeacherUsername.trim() ? { username: newTeacherUsername.trim() } : {}),
            ...(newTeacherEmail.trim() ? { email: newTeacherEmail.trim() } : {}),
            password: newTeacherPassword,
            roleNames: ["Class Teacher", "Subject Teacher"],
          }),
        },
      );
      feedback.success(`Created teacher ${res.account.fullName} (${res.account.username}).`);
      setCreateTeacherOpen(false);
      setNewTeacherName("");
      setNewTeacherUsername("");
      setNewTeacherEmail("");
      setNewTeacherPassword("");
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to create teacher");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateTeacher = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTeacherTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/accounts/${editTeacherTarget.accountId}`, {
        method: "PATCH",
        body: JSON.stringify({
          fullName: editTeacherName.trim(),
          email: editTeacherEmail.trim() || null,
        }),
      });
      feedback.success(`Updated teacher ${editTeacherName.trim()}.`);
      setEditTeacherTarget(null);
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to update teacher");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignClass = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !assignClassTarget || !assignClassSessionId || !assignClassId) return;
    setSubmitting(true);
    try {
      await apiFetch("/api/v1/teachers/class-assignments", {
        method: "POST",
        body: JSON.stringify({
          branchId: detail.branch.id,
          teacherProfileId: assignClassTarget.teacherProfileId,
          academicSessionId: assignClassSessionId,
          schoolClassId: assignClassId,
          effectiveFrom: assignClassDate,
        }),
      });
      feedback.success(`Assigned ${assignClassTarget.fullName} as Class Teacher.`);
      setAssignClassTarget(null);
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to assign teacher to class",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssignSubject = async (e: FormEvent) => {
    e.preventDefault();
    if (
      !detail ||
      !assignSubjectTarget ||
      !assignSubSessionId ||
      !assignSubClassId ||
      !assignSubSubjectId
    ) {
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch("/api/v1/teachers/teaching-assignments", {
        method: "POST",
        body: JSON.stringify({
          branchId: detail.branch.id,
          teacherProfileId: assignSubjectTarget.teacherProfileId,
          academicSessionId: assignSubSessionId,
          schoolClassId: assignSubClassId,
          subjectId: assignSubSubjectId,
          effectiveFrom: assignSubDate,
        }),
      });
      feedback.success(`Assigned subject teaching role to ${assignSubjectTarget.fullName}.`);
      setAssignSubjectTarget(null);
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to assign subject teacher",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleEndClassAssignment = async (assignmentId: string, label: string) => {
    if (!detail) return;
    setSubmitting(true);
    try {
      await apiFetch(
        `/api/v1/teachers/class-assignments/${assignmentId}/end?branchId=${encodeURIComponent(detail.branch.id)}`,
        {
          method: "POST",
          body: JSON.stringify({ effectiveTo: new Date().toISOString().slice(0, 10) }),
        },
      );
      feedback.success(`Ended Class Teacher assignment for ${label}.`);
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to end class teacher assignment",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleEndSubjectAssignment = async (assignmentId: string, label: string) => {
    if (!detail) return;
    setSubmitting(true);
    try {
      await apiFetch(
        `/api/v1/teachers/teaching-assignments/${assignmentId}/end?branchId=${encodeURIComponent(detail.branch.id)}`,
        {
          method: "POST",
          body: JSON.stringify({ effectiveTo: new Date().toISOString().slice(0, 10) }),
        },
      );
      feedback.success(`Ended subject assignment for ${label}.`);
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to end subject assignment",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        student: { id: string; admissionNumber: string; firstName: string; lastName: string };
      }>("/api/v1/students", {
        method: "POST",
        body: JSON.stringify({
          branchId: detail.branch.id,
          admissionNumber: newStudentAdmNo.trim(),
          firstName: newStudentFirst.trim(),
          lastName: newStudentLast.trim(),
          gender: newStudentGender,
          ...(newStudentEmail.trim() ? { email: newStudentEmail.trim() } : {}),
          ...(newStudentEnrollNow && newStudentSessionId && newStudentClassId
            ? {
                initialEnrollment: {
                  academicSessionId: newStudentSessionId,
                  schoolClassId: newStudentClassId,
                  enrollmentDate: newStudentEnrollDate,
                },
              }
            : {}),
        }),
      });

      let portalUsername: string | null = null;
      if (newStudentPortalNow && newStudentPortalPwd.length >= 8) {
        const portalRes = await apiFetch<{ account: { username: string } }>(
          "/api/v1/portal/accounts/provision",
          {
            method: "POST",
            body: JSON.stringify({
              branchId: detail.branch.id,
              studentId: res.student.id,
              ...(newStudentPortalUsername.trim()
                ? { username: newStudentPortalUsername.trim() }
                : {}),
              password: newStudentPortalPwd,
            }),
          },
        );
        portalUsername = portalRes.account.username;
      }

      feedback.success(
        `Registered student ${res.student.lastName} ${res.student.firstName} (${res.student.admissionNumber})${portalUsername ? ` · Portal enabled (${portalUsername})` : ""}.`,
      );
      setCreateStudentOpen(false);
      setNewStudentAdmNo("");
      setNewStudentFirst("");
      setNewStudentLast("");
      setNewStudentGender("");
      setNewStudentEmail("");
      setNewStudentEnrollNow(false);
      setNewStudentPortalNow(false);
      setNewStudentPortalUsername("");
      setNewStudentPortalPwd("");
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to register student");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !editStudentTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(
        `/api/v1/students/${editStudentTarget.id}?branchId=${encodeURIComponent(detail.branch.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            firstName: editStudentFirst.trim(),
            lastName: editStudentLast.trim(),
            gender: editStudentGender.trim() || null,
            email: editStudentEmail.trim() || null,
            status: editStudentStatus,
            suspensionReason:
              editStudentStatus === "SUSPENDED"
                ? editStudentSuspensionReason.trim() || null
                : null,
          }),
        },
      );
      feedback.success(
        `Updated student ${editStudentLast.trim()} ${editStudentFirst.trim()}.`,
      );
      setEditStudentTarget(null);
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to update student");
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnrollExistingStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !enrollStudentTarget || !enrollSessionId || !enrollClassId) return;
    setSubmitting(true);
    try {
      await apiFetch(
        `/api/v1/students/${enrollStudentTarget.id}/enrollments?branchId=${encodeURIComponent(detail.branch.id)}`,
        {
          method: "POST",
          body: JSON.stringify({
            academicSessionId: enrollSessionId,
            schoolClassId: enrollClassId,
            enrollmentDate: enrollDate,
          }),
        },
      );
      feedback.success(`Enrolled ${enrollStudentTarget.fullName} into the selected session & class.`);
      setEnrollStudentTarget(null);
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to enroll student");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReassignStudentClass = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !reassignStudentTarget || !reassignStudentClassId) return;
    setSubmitting(true);
    try {
      await apiFetch(
        `/api/v1/students/enrollments/${reassignStudentTarget.enrollmentId}/transfer?branchId=${encodeURIComponent(detail.branch.id)}`,
        {
          method: "POST",
          body: JSON.stringify({
            targetClassId: reassignStudentClassId,
            effectiveDate: new Date().toISOString().slice(0, 10),
            changeReason: "MANUAL_PLACEMENT",
          }),
        },
      );
      const nextName =
        detail.schoolClasses.find((c) => c.id === reassignStudentClassId)?.name ?? "selected class";
      feedback.success(`Reassigned ${reassignStudentTarget.fullName} to ${nextName}.`);
      setReassignStudentTarget(null);
      setReassignStudentClassId("");
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to reassign class");
    } finally {
      setSubmitting(false);
    }
  };

  const handleProvisionPortal = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !provisionPortalStudent) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ account: { username: string } }>(
        "/api/v1/portal/accounts/provision",
        {
          method: "POST",
          body: JSON.stringify({
            branchId: detail.branch.id,
            studentId: provisionPortalStudent.id,
            ...(provisionPortalUsername.trim()
              ? { username: provisionPortalUsername.trim() }
              : {}),
            password: provisionPortalPwd,
          }),
        },
      );
      feedback.success(
        `Provisioned portal login (${res.account.username}) for ${provisionPortalStudent.fullName}.`,
      );
      setProvisionPortalStudent(null);
      setProvisionPortalUsername("");
      setProvisionPortalPwd("");
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to provision student portal account",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateClass = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    try {
      const created = await apiFetch<{ schoolClass: { id: string; name: string } }>(
        "/api/v1/academics/classes",
        {
          method: "POST",
          body: JSON.stringify({
            branchId: detail.branch.id,
            name: newClassName.trim(),
            code: deriveClassCode(newClassName),
            isGraduatingClass: newClassIsGraduating,
            allowNextClassPromotion: newClassIsGraduating ? newClassAllowNextPromotion : false,
            defaultNextClassId:
              !newClassIsGraduating || newClassAllowNextPromotion
                ? newClassDefaultNextClassId || null
                : null,
          }),
        },
      );
      feedback.success(`Created class ${created.schoolClass.name}.`);
      setCreateClassOpen(false);
      setNewClassName("");
      setNewClassIsGraduating(false);
      setNewClassAllowNextPromotion(false);
      setNewClassDefaultNextClassId("");
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to create class");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateClass = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !editClassTarget) return;
    setSubmitting(true);
    try {
      const trimmedName = editClassName.trim();
      const updated = await apiFetch<{ schoolClass: { id: string; name: string } }>(
        `/api/v1/academics/classes/${encodeURIComponent(editClassTarget.id)}?branchId=${encodeURIComponent(detail.branch.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            name: trimmedName,
            code: deriveClassCode(trimmedName),
          }),
        },
      );
      feedback.success(`Updated class to ${updated.schoolClass.name}.`);
      setEditClassTarget(null);
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to update class");
    } finally {
      setSubmitting(false);
    }
  };

  const openAddSubjectModal = (preselectClassId?: string) => {
    if (!detail) return;
    const activeSes =
      detail.academicSessions.find((s) => s.status === "ACTIVE") ?? detail.academicSessions[0];
    setSubjectSessionId((prev) => prev || activeSes?.id || "");
    setSelectedSubjectClassIds(preselectClassId ? [preselectClassId] : []);
    setNewSubjectName("");
    setNewSubjectDesc("");
    setAddSubjectOpen(true);
  };

  const toggleSubjectClass = (classId: string) => {
    setSelectedSubjectClassIds((prev) =>
      prev.includes(classId) ? prev.filter((id) => id !== classId) : [...prev, classId],
    );
  };

  const handleCreateSubjectUnderClasses = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || selectedSubjectClassIds.length === 0 || !subjectSessionId) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        subject: { id: string; name: string };
        createdOfferings: Array<{ id: string }>;
        skippedCount: number;
      }>("/api/v1/academics/classes/subjects", {
        method: "POST",
        body: JSON.stringify({
          branchId: detail.branch.id,
          subjectName: newSubjectName.trim(),
          ...(newSubjectDesc.trim() ? { description: newSubjectDesc.trim() } : {}),
          academicSessionId: subjectSessionId,
          schoolClassIds: selectedSubjectClassIds,
        }),
      });
      const classWord = res.createdOfferings.length === 1 ? "class" : "classes";
      feedback.success(
        res.skippedCount > 0
          ? `Added ${res.subject.name} to ${res.createdOfferings.length} ${classWord} (${res.skippedCount} already assigned).`
          : `Added ${res.subject.name} to ${res.createdOfferings.length} ${classWord}.`,
      );
      setAddSubjectOpen(false);
      setNewSubjectName("");
      setNewSubjectDesc("");
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to add subject");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemoveClassSubject = async (
    classSubjectId: string,
    subjectName: string,
    className: string,
  ) => {
    if (!detail) return;
    setSubmitting(true);
    try {
      await apiFetch(
        `/api/v1/academics/class-subjects/${encodeURIComponent(classSubjectId)}?branchId=${encodeURIComponent(detail.branch.id)}`,
        { method: "DELETE" },
      );
      feedback.success(`Removed ${subjectName} from ${className}.`);
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to remove subject from class",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleReorderClasses = async (orderedClassIds: string[]) => {
    if (!detail) return;
    try {
      await apiFetch("/api/v1/academics/classes/reorder", {
        method: "PUT",
        body: JSON.stringify({
          branchId: detail.branch.id,
          orderedClassIds,
        }),
      });
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to save class order",
      );
      throw err;
    }
  };

  const handleUpdateSubject = async (subjectId: string, name: string) => {
    if (!detail) return;
    try {
      await apiFetch(
        `/api/v1/academics/subjects/${encodeURIComponent(subjectId)}?branchId=${encodeURIComponent(detail.branch.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({ name }),
        },
      );
      feedback.success(`Updated subject to ${name}.`);
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to update subject");
      throw err;
    }
  };

  const handleDeleteClass = async (cls: { id: string; name: string }) => {
    if (!detail) return;
    try {
      await apiFetch(
        `/api/v1/academics/classes/${encodeURIComponent(cls.id)}?branchId=${encodeURIComponent(detail.branch.id)}`,
        { method: "DELETE" },
      );
      feedback.success(`Deleted class ${cls.name}.`);
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : `Failed to delete class ${cls.name}`);
      throw err;
    }
  };

  const handleCreateSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ session: { id: string; name: string } }>(
        "/api/v1/academics/sessions",
        {
          method: "POST",
          body: JSON.stringify({
            branchId: detail.branch.id,
            name: newSessionName.trim(),
            startDate: newSessionStart,
            endDate: newSessionEnd,
            activateImmediately: newSessionActivate,
          }),
        },
      );
      feedback.success(`Created academic session ${res.session.name}.`);
      setCreateSessionOpen(false);
      setNewSessionName("");
      setNewSessionActivate(false);
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to create academic session",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !editSessionTarget) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ session: { id: string; name: string } }>(
        `/api/v1/academics/sessions/${encodeURIComponent(editSessionTarget.id)}?branchId=${encodeURIComponent(detail.branch.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            name: editSessionName.trim(),
            startDate: editSessionStart,
            endDate: editSessionEnd,
          }),
        },
      );
      feedback.success(`Updated academic session ${res.session.name}.`);
      setEditSessionTarget(null);
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to update academic session",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const executeActivateSession = async (sessionId: string, name: string) => {
    if (!detail) return;
    await apiFetch(
      `/api/v1/academics/sessions/${sessionId}/activate?branchId=${encodeURIComponent(detail.branch.id)}`,
      { method: "POST", body: JSON.stringify({ completePreviousActive: true }) },
    );
    feedback.success(`Activated academic session ${name}.`);
    await reload();
  };

  const handleActivateSession = async (sessionId: string, name: string) => {
    if (!detail) return;
    const activePrev = detail.academicSessions.find(
      (s) => s.status === "ACTIVE" && s.id !== sessionId,
    );
    setSubmitting(true);
    try {
      if (activePrev) {
        const readiness = await fetchSessionCompletionReadiness(activePrev.id, detail.branch.id);
        if (readiness.totalPendingStudents > 0) {
          setSubmitting(false);
          setSessionReadinessPrompt({
            readiness,
            actionTitle: `Activate "${name}" & Complete "${activePrev.name}"?`,
            confirmLabel: `Activate ${name} Anyway`,
            onConfirm: async () => {
              setSubmitting(true);
              try {
                await executeActivateSession(sessionId, name);
                setSessionReadinessPrompt(null);
              } catch (err) {
                feedback.error(
                  err instanceof ApiClientError ? err.message : "Failed to activate session",
                );
              } finally {
                setSubmitting(false);
              }
            },
          });
          return;
        }
      }
      await executeActivateSession(sessionId, name);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to activate session");
    } finally {
      setSubmitting(false);
    }
  };

  const executeCompleteSession = async (sessionId: string, name: string) => {
    if (!detail) return;
    await apiFetch(
      `/api/v1/academics/sessions/${encodeURIComponent(sessionId)}/complete?branchId=${encodeURIComponent(detail.branch.id)}`,
      { method: "POST", body: JSON.stringify({}) },
    );
    feedback.success(`Marked academic session ${name} as COMPLETED.`);
    await reload();
  };

  const handleCompleteSession = async (sessionId: string, name: string) => {
    if (!detail) return;
    setSubmitting(true);
    try {
      const readiness = await fetchSessionCompletionReadiness(sessionId, detail.branch.id);
      if (readiness.totalPendingStudents > 0) {
        setSubmitting(false);
        setSessionReadinessPrompt({
          readiness,
          actionTitle: "Complete Session With Pending Promotions?",
          confirmLabel: "Complete Anyway",
          onConfirm: async () => {
            setSubmitting(true);
            try {
              await executeCompleteSession(sessionId, name);
              setSessionReadinessPrompt(null);
            } catch (err) {
              feedback.error(
                err instanceof ApiClientError ? err.message : "Failed to complete session",
              );
            } finally {
              setSubmitting(false);
            }
          },
        });
        return;
      }
      await executeCompleteSession(sessionId, name);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to complete session");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSession = async () => {
    if (!detail || !deleteSessionTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(
        `/api/v1/academics/sessions/${encodeURIComponent(deleteSessionTarget.id)}?branchId=${encodeURIComponent(detail.branch.id)}`,
        { method: "DELETE" },
      );
      feedback.success(`Deleted academic session ${deleteSessionTarget.name}.`);
      setDeleteSessionTarget(null);
      await reload();
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to delete academic session",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddTerm = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !addTermSession) return;
    setSubmitting(true);
    try {
      await apiFetch(
        `/api/v1/academics/sessions/${addTermSession.id}/terms?branchId=${encodeURIComponent(detail.branch.id)}`,
        {
          method: "POST",
          body: JSON.stringify({
            name: newTermName.trim(),
            startDate: newTermStart,
            endDate: newTermEnd,
            isPromotionTerm: newTermPromo,
          }),
        },
      );
      feedback.success(`Added term "${newTermName.trim()}" to ${addTermSession.name}.`);
      setAddTermSession(null);
      setNewTermName("");
      setNewTermStart("");
      setNewTermEnd("");
      setNewTermPromo(false);
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to add academic term");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateTerm = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !editTermTarget) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ term: { id: string; name: string } }>(
        `/api/v1/academics/terms/${encodeURIComponent(editTermTarget.id)}?branchId=${encodeURIComponent(detail.branch.id)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            name: editTermName.trim(),
            sequenceNumber: Number(editTermSeq) || 1,
            startDate: editTermStart,
            endDate: editTermEnd,
            isPromotionTerm: editTermPromo,
          }),
        },
      );
      feedback.success(`Updated academic term "${res.term.name}".`);
      setEditTermTarget(null);
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to update term");
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivateTerm = async (termId: string, name: string) => {
    if (!detail) return;
    setSubmitting(true);
    try {
      await apiFetch(
        `/api/v1/academics/terms/${termId}/activate?branchId=${encodeURIComponent(detail.branch.id)}`,
        { method: "POST", body: JSON.stringify({ completePreviousActive: true }) },
      );
      feedback.success(`Activated term ${name}.`);
      await reload();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to activate term");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AppShell activeNav="org-branches" account={account}>
        <PageLoadingState label="Loading Branch Details..." />
      </AppShell>
    );
  }

  if (account && account.scopeType !== "ORGANIZATION") {
    return (
      <AppShell activeNav="org-branches" account={account}>
        <SectionCard title="Organization Scope Required">
          <Link href={routePathForAccount(account)}>
            <PrimaryButton type="button">Go to Your Workspace</PrimaryButton>
          </Link>
        </SectionCard>
      </AppShell>
    );
  }

  if (!detail) {
    return (
      <AppShell activeNav="org-branches" account={account}>
        <SectionCard title="Branch Not Found">
          <p className="text-xs text-[var(--text-muted)] mb-4">
            Could not locate this branch in your organization.
          </p>
          <Link href="/org/branches">
            <SecondaryButton type="button">Back to Branches</SecondaryButton>
          </Link>
        </SectionCard>
      </AppShell>
    );
  }

  const { branch, academicSessions, branchAccounts, resultManagementOverview, branchActivity } =
    detail;

  const currentSession =
    academicSessions.find((s) => s.status === "ACTIVE") ?? academicSessions[0] ?? null;
  const currentTerm = currentSession
    ? currentSession.terms.find((t) => t.status === "ACTIVE") ?? currentSession.terms[0] ?? null
    : null;

  const nonStudentAccounts = branchAccounts.filter((a) => !a.studentPortalAccount);
  const nonTeachingAdmins = nonStudentAccounts.filter((a) => !a.teacherProfile);
  const designatedSignatoryId = branch.branchSettings?.principalSignatoryAccountId ?? null;
  const branchHead =
    (designatedSignatoryId
      ? nonTeachingAdmins.find((a) => a.id === designatedSignatoryId)
      : undefined) ??
    nonTeachingAdmins.find((a) => a.status === "ACTIVE") ??
    nonTeachingAdmins[0] ??
    null;

  const nonTeachingAdminCount = adminAccounts.length;
  const isSubjectTeacherMode = branch.branchSettings?.resultEntryMode === "SUBJECT_TEACHER";

  const canUpdateBranch = Boolean(account?.permissions.includes("branches.update"));
  const canCreateAccount = Boolean(account?.permissions.includes("accounts.create"));
  const canEditAccount = Boolean(
    account?.permissions.includes("accounts.update") || account?.permissions.includes("roles.manage"),
  );
  const canSuspendAccount = Boolean(
    account?.permissions.includes("accounts.suspend") ||
      account?.permissions.includes("accounts.update"),
  );
  const canCreateTeacher = Boolean(account?.permissions.includes("teachers.create"));
  const canAssignTeacher = Boolean(account?.permissions.includes("teachers.assign"));
  const canCreateStudent = Boolean(account?.permissions.includes("students.create"));
  const canUpdateStudent = Boolean(account?.permissions.includes("students.update"));
  const canEnrollStudent = Boolean(account?.permissions.includes("students.enroll"));
  const canManagePortal = Boolean(account?.permissions.includes("portal.manage"));
  const canManageAcademics = Boolean(account?.permissions.includes("academics.manage"));
  const canManageSubjects = Boolean(
    account?.permissions.includes("subjects.manage") ||
      account?.permissions.includes("academics.manage"),
  );

  const assignableBranchPerms = BRANCH_ADMIN_PERMISSION_DEFINITIONS.filter((p) =>
    account?.permissions.includes(p.key),
  );
  const assignableBranchPresets = filterPresetsByAllowedKeys(
    BRANCH_PERMISSION_PRESETS,
    assignableBranchPerms.map((p) => p.key),
  );

  const isEditAdminDirty = Boolean(
    editAdminInitial &&
      (editAdminFullName.trim() !== editAdminInitial.fullName ||
        editAdminRoleName.trim() !== editAdminInitial.roleName ||
        editAdminEmail.trim() !== editAdminInitial.email ||
        [...editAdminPermKeys].sort().join(",") !== editAdminInitial.permKeysKey),
  );

  const isEditTeacherDirty = Boolean(
    editTeacherTarget &&
      (editTeacherName.trim() !== editTeacherTarget.initialName ||
        editTeacherEmail.trim() !== editTeacherTarget.initialEmail),
  );

  const isEditStudentDirty = Boolean(
    editStudentTarget &&
      (editStudentFirst.trim() !== editStudentTarget.initialFirst ||
        editStudentLast.trim() !== editStudentTarget.initialLast ||
        editStudentGender.trim() !== editStudentTarget.initialGender ||
        editStudentEmail.trim() !== editStudentTarget.initialEmail ||
        editStudentStatus !== editStudentTarget.initialStatus ||
        (editStudentStatus === "SUSPENDED" &&
          editStudentSuspensionReason.trim() !== editStudentTarget.initialSuspensionReason)),
  );

  const isEditClassDirty = Boolean(
    editClassTarget && editClassName.trim() !== editClassTarget.initialName,
  );

  const isEditSessionDirty = Boolean(
    editSessionTarget &&
      (editSessionName.trim() !== editSessionTarget.initialName ||
        editSessionStart !== editSessionTarget.initialStart ||
        editSessionEnd !== editSessionTarget.initialEnd),
  );

  const isEditTermDirty = Boolean(
    editTermTarget &&
      (editTermName.trim() !== editTermTarget.initialName ||
        editTermSeq !== editTermTarget.initialSeq ||
        editTermStart !== editTermTarget.initialStart ||
        editTermEnd !== editTermTarget.initialEnd ||
        editTermPromo !== editTermTarget.initialPromo),
  );

  const tabs: Array<{ id: BranchTab; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "administrators", label: `Administrators (${adminAccounts.length})` },
    { id: "teachers", label: `Teachers (${detail.teachers.length})` },
    { id: "students", label: `Students (${detail.students.length})` },
    { id: "classes", label: `Classes & Subjects (${detail.schoolClasses.length})` },
    { id: "academics", label: `Sessions & Terms (${academicSessions.length})` },
    { id: "results", label: "Results Overview" },
  ];

  return (
    <AppShell activeNav="org-branches" account={account}>
      <Link
        href="/org/branches"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Back to Branches</span>
      </Link>

      <PageHeader
        breadcrumbs={[account?.organizationName ?? "Organization", "Branches", branch.name]}
        title={branch.name}
        subtitle={branch.address ?? `Branch slug: /${branch.slug}`}
        meta={
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-xs font-mono-tabular">
              {branch.code}
            </span>
            <StatusBadge status={branch.status} dot>
              {branch.status}
            </StatusBadge>
          </div>
        }
        actions={
          canUpdateBranch ? (
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/org/branches/${branch.slug}/edit`}>
                <SecondaryButton type="button">
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit Branch</span>
                </SecondaryButton>
              </Link>
              {branch.status === "ACTIVE" ? (
                <SecondaryButton type="button" onClick={() => setStatusModalOpen(true)}>
                  Suspend Branch
                </SecondaryButton>
              ) : (
                <PrimaryButton type="button" onClick={() => setStatusModalOpen(true)}>
                  Activate Branch
                </PrimaryButton>
              )}
            </div>
          ) : undefined
        }
      />

      {/* BRANCH KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Students"
          value={branch._count.students}
          icon={<GraduationCap className="w-4 h-4" />}
        />
        <KpiCard
          label="Total Teachers"
          value={branch._count.teacherProfiles}
          icon={<Users className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Total Classes"
          value={branch._count.schoolClasses}
          icon={<School className="w-4 h-4" />}
        />
        <KpiCard
          label="Current Academic Session"
          value={currentSession?.name ?? "None"}
          subtext={currentTerm ? `${branch.name} · ${currentTerm.name}` : "No active term"}
          icon={<Calendar className="w-4 h-4" />}
        />
      </section>

      {/* Branch Workspace Sub-Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-1.5 rounded-[var(--radius-md)] text-xs font-semibold transition-colors ${
              activeTab === tab.id
                ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
                : "bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* 1. OVERVIEW */}
      {activeTab === "overview" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 7 Columns */}
          <div className="lg:col-span-7 space-y-6">
            <SectionCard
              title="Branch Information"
              description="Identity, location, and operational status for this branch."
              actions={
                canUpdateBranch ? (
                  <Link href={`/org/branches/${branch.slug}/edit`}>
                    <SecondaryButton type="button" className="py-1.5 px-3 text-xs">
                      Edit
                    </SecondaryButton>
                  </Link>
                ) : undefined
              }
            >
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-xs">
                <div>
                  <dt className="text-[var(--text-muted)]">Branch Name</dt>
                  <dd className="text-sm font-semibold mt-0.5">{branch.name}</dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">Branch Code</dt>
                  <dd className="font-mono-tabular font-semibold mt-0.5">{branch.code}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[var(--text-muted)]">Address / Location</dt>
                  <dd className="text-sm mt-0.5">{branch.address ?? "Not provided"}</dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">Phone Number</dt>
                  <dd className="font-mono-tabular mt-0.5">
                    {branch.phoneNumber ?? "Not provided"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">Creation Date</dt>
                  <dd className="font-mono-tabular mt-0.5">
                    {new Date(branch.createdAt).toLocaleDateString()}
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-muted)]">Operational Status</dt>
                  <dd className="mt-1">
                    <StatusBadge status={branch.status} dot>
                      {branch.status}
                    </StatusBadge>
                  </dd>
                </div>
              </dl>
            </SectionCard>

            <SectionCard
              title="Academic Configuration"
              description={`Academic session, term, and result workflow belonging exclusively to ${branch.name}.`}
              actions={
                canUpdateBranch ? (
                  <Link href={`/org/branches/${branch.slug}/edit`}>
                    <SecondaryButton type="button" className="py-1.5 px-3 text-xs">
                      Manage Settings
                    </SecondaryButton>
                  </Link>
                ) : undefined
              }
            >
              <div className="space-y-4">
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-xs">
                  <div>
                    <dt className="text-[var(--text-muted)]">Current Academic Session</dt>
                    <dd className="font-mono-tabular font-semibold text-sm mt-0.5">
                      {currentSession?.name ?? "None configured"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Current Term</dt>
                    <dd className="font-semibold text-sm mt-0.5">
                      {currentTerm?.name ?? "None active"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Result Entry Model</dt>
                    <dd className="font-mono-tabular font-semibold mt-0.5">
                      {branch.branchSettings?.resultEntryMode ?? "UNSET"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Result Approval</dt>
                    <dd className="font-mono-tabular font-semibold mt-0.5">
                      {branch.branchSettings?.approvalMode === "REQUIRES_APPROVAL"
                        ? "Requires Branch Head Approval"
                        : branch.branchSettings?.approvalMode === "DIRECT_PUBLISH"
                          ? "Direct Publication"
                          : "UNSET"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Cumulative Visibility</dt>
                    <dd className="font-mono-tabular mt-0.5">
                      {branch.branchSettings?.cumulativeVisibilityMode ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">Annual Result Mode</dt>
                    <dd className="font-mono-tabular mt-0.5">
                      {branch.branchSettings?.annualResultMode ?? "—"}
                    </dd>
                  </div>
                </dl>

                {resultManagementOverview.length > 0 && (
                  <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                    <p className="text-xs font-semibold">Result Sheet Status Breakdown</p>
                    <div className="flex flex-wrap gap-2">
                      {resultManagementOverview.map((row) => (
                        <span
                          key={`${row.academicTermId}-${row.status}`}
                          className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-mono-tabular"
                        >
                          {row.termLabel} · {row.status}: <strong>{row.sheetCount}</strong>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-start gap-2 text-xs text-[var(--text-muted)]">
                  <Info className="w-4 h-4 shrink-0 mt-0.5" />
                  <p>
                    These academic settings apply only to {branch.name}. Other branches manage their
                    own independent sessions, terms, classes, and grading scales.
                  </p>
                </div>
              </div>
            </SectionCard>
          </div>

          {/* Right 5 Columns */}
          <div className="lg:col-span-5 space-y-6">
            <SectionCard
              title="Branch Leadership & Staff"
              actions={
                canUpdateBranch ? (
                  <Link href={`/org/branches/${branch.slug}/edit`}>
                    <SecondaryButton type="button" className="py-1.5 px-2.5 text-xs">
                      Manage Head
                    </SecondaryButton>
                  </Link>
                ) : undefined
              }
            >
              <div className="space-y-4">
                {branchHead ? (
                  <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-start gap-3">
                    <span className="w-9 h-9 rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] flex items-center justify-center text-xs font-bold shrink-0">
                      {branchHead.fullName
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((p) => p[0] ?? "")
                        .join("")
                        .toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-sm truncate">{branchHead.fullName}</p>
                        <StatusBadge tone="info">
                          {branchHead.accountRoles.map((ar) => ar.role.name).join(", ") ||
                            "Branch Lead"}
                        </StatusBadge>
                      </div>
                      <p className="font-mono-tabular text-[var(--text-muted)] truncate">
                        {branchHead.username}
                        {branchHead.email ? ` · ${branchHead.email}` : ""}
                      </p>
                      {branchHead.phoneNumber && (
                        <p className="font-mono-tabular text-[var(--text-muted)]">
                          {branchHead.phoneNumber}
                        </p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                    No Branch Head assigned yet.{" "}
                    <Link href={`/org/branches/${branch.slug}/edit`} className="underline">
                      Assign in Edit Branch
                    </Link>{" "}
                    or provision an administrator under the Administrators tab.
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)]">
                    <p className="text-[11px] text-[var(--text-muted)]">Teaching Staff</p>
                    <p className="text-xl font-bold font-mono-tabular mt-0.5">
                      {branch._count.teacherProfiles}
                    </p>
                  </div>
                  <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)]">
                    <p className="text-[11px] text-[var(--text-muted)]">Branch Admins / Other</p>
                    <p className="text-xl font-bold font-mono-tabular mt-0.5">
                      {nonTeachingAdminCount}
                    </p>
                  </div>
                </div>
              </div>
            </SectionCard>

            <SectionCard
              title="Recent Activity"
              description="Chronological log of recent branch events."
            >
              {branchActivity.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)]">No branch events recorded yet.</p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {branchActivity.slice(0, 8).map((ev) => (
                    <li key={ev.id} className="py-3 first:pt-0 last:pb-0 space-y-0.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">{ev.action}</span>
                        <span className="font-mono-tabular text-[11px] text-[var(--text-muted)] shrink-0">
                          {new Date(ev.occurredAt).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-[var(--text-muted)]">
                        {ev.summary} · {ev.actorName}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </div>
      )}

      {/* 2. ADMINISTRATORS */}
      {activeTab === "administrators" && (
        <SectionCard
          title={`Branch Administrators & Staff (${adminAccounts.length})`}
          description="Branch Heads and non-teaching administrative accounts scoped to this branch."
          noPadding
          actions={
            canCreateAccount ? (
              <PrimaryButton
                type="button"
                onClick={() => setCreateAdminOpen(true)}
                className="py-1.5 px-3 text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Administrator</span>
              </PrimaryButton>
            ) : undefined
          }
        >
          {adminAccounts.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<ShieldCheck className="w-5 h-5" />}
                title="No branch administrators found"
                description="Branch Heads and administrative staff appear here once provisioned."
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="px-5 py-3">Administrator</th>
                      <th className="px-4 py-3 hidden sm:table-cell">Roles</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Access Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {adminsPagination.paginatedItems.map((acc) => (
                      <tr key={acc.id}>
                        <td className="px-5 py-3">
                          <p className="font-semibold text-sm">{acc.fullName}</p>
                          <p className="font-mono-tabular text-[var(--text-muted)]">
                            {acc.username}
                          </p>
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell">
                          <p className="font-semibold">
                            {acc.accountRoles.map((ar) => ar.role.name).join(", ") || "—"}
                          </p>
                          {acc.accountRoles[0]?.role.rolePermissions && (
                            <p className="text-[11px] text-[var(--text-muted)]">
                              {acc.accountRoles[0].role.rolePermissions.length} permission(s)
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={acc.status} dot>
                            {acc.status}
                          </StatusBadge>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {canEditAccount && (
                              <SecondaryButton
                                type="button"
                                onClick={() => openEditBranchAdmin(acc)}
                                className="py-1 px-2 text-[11px]"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </SecondaryButton>
                            )}
                            {canSuspendAccount && (
                              <SecondaryButton
                                type="button"
                                onClick={() =>
                                  void handleToggleAccountStatus(acc.id, acc.fullName, acc.status)
                                }
                                className="py-1 px-2 text-[11px]"
                              >
                                {acc.status === "SUSPENDED" ? "Activate" : "Suspend"}
                              </SecondaryButton>
                            )}
                            {canEditAccount && (
                              <SecondaryButton
                                type="button"
                                onClick={() =>
                                  setResetTarget({
                                    id: acc.id,
                                    fullName: acc.fullName,
                                    username: acc.username,
                                  })
                                }
                                className="py-1 px-2 text-[11px]"
                              >
                                <KeyRound className="w-3 h-3" />
                                <span>Reset Pwd</span>
                              </SecondaryButton>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination
                page={adminsPagination.page}
                pageSize={adminsPagination.pageSize}
                totalItems={adminsPagination.totalItems}
                totalPages={adminsPagination.totalPages}
                startItem={adminsPagination.startItem}
                endItem={adminsPagination.endItem}
                onPageChange={adminsPagination.setPage}
                onPageSizeChange={adminsPagination.setPageSize}
              />
            </>
          )}
        </SectionCard>
      )}

      {/* 3. TEACHERS */}
      {activeTab === "teachers" && (
        <SectionCard
          title={`Teachers (${filteredTeachers.length})`}
          description="Class teacher responsibilities, subject teaching allocations, and teacher accounts."
          noPadding
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-52">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={teacherSearch}
                  onChange={(e) => setTeacherSearch(e.target.value)}
                  placeholder="Search teacher..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                />
              </div>
              {academicSessions.length > 0 && (
                <select
                  aria-label="Filter teacher assignments by session"
                  value={orgSessionFilter}
                  onChange={(e) => setOrgSessionFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                >
                  <option value="ALL">Session: All</option>
                  {academicSessions.map((ses) => (
                    <option key={ses.id} value={ses.id}>
                      {ses.name} ({ses.status})
                    </option>
                  ))}
                </select>
              )}
              {canCreateTeacher && (
                <PrimaryButton
                  type="button"
                  onClick={() => setCreateTeacherOpen(true)}
                  className="py-1.5 px-3 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Teacher</span>
                </PrimaryButton>
              )}
            </div>
          }
        >
          {filteredTeachers.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Users className="w-5 h-5" />}
                title="No matching teachers"
                description="Create a teacher account or adjust your search query."
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="px-5 py-3">Teacher</th>
                      <th className="px-4 py-3 hidden sm:table-cell">Class Teacher</th>
                      {isSubjectTeacherMode && (
                        <th className="px-4 py-3 hidden md:table-cell">Subject Teaching</th>
                      )}
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {teachersPagination.paginatedItems.map((t) => (
                      <tr key={t.id}>
                        <td className="px-5 py-3">
                          <p className="font-semibold text-sm">{t.account.fullName}</p>
                          <p className="font-mono-tabular text-[var(--text-muted)]">
                            {t.account.username}
                            {t.account.email ? ` · ${t.account.email}` : ""}
                          </p>
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell">
                          {(() => {
                            const visibleCt = t.classTeacherAssignments.filter(
                              (a) =>
                                orgSessionFilter === "ALL" ||
                                a.academicSession?.id === orgSessionFilter,
                            );
                            if (visibleCt.length === 0) return "—";
                            return (
                              <div className="flex flex-wrap gap-1">
                                {visibleCt.map((a) => {
                                  const isCompleted = a.academicSession?.status === "COMPLETED";
                                  const label = `${isCompleted ? "Prev: " : ""}${a.schoolClass.name}${a.classArm ? ` (${a.classArm.name})` : ""}${a.academicSession ? ` · ${a.academicSession.name}` : ""}`;
                                  return (
                                    <StatusBadge
                                      key={a.id}
                                      tone={isCompleted ? "neutral" : "info"}
                                    >
                                      <span>{label}</span>
                                      {canAssignTeacher && !isCompleted && (
                                        <button
                                          type="button"
                                          disabled={submitting}
                                          onClick={() =>
                                            void handleEndClassAssignment(
                                              a.id,
                                              `${label} (${t.account.fullName})`,
                                            )
                                          }
                                          title={`End Class Teacher assignment for ${label}`}
                                          aria-label={`End Class Teacher assignment for ${label}`}
                                          className="ml-1 inline-flex items-center justify-center rounded-full hover:bg-black/15 dark:hover:bg-white/15 p-0.5"
                                        >
                                          <X className="w-3 h-3" />
                                        </button>
                                      )}
                                    </StatusBadge>
                                  );
                                })}
                              </div>
                            );
                          })()}
                        </td>
                        {isSubjectTeacherMode && (
                          <td className="px-4 py-3 hidden md:table-cell">
                            {(() => {
                              const visibleSt = t.teachingAssignments.filter(
                                (a) =>
                                  orgSessionFilter === "ALL" ||
                                  a.classSubject.academicSession?.id === orgSessionFilter,
                              );
                              if (visibleSt.length === 0) return "—";
                              return (
                                <div className="flex flex-wrap gap-1">
                                  {visibleSt.slice(0, 6).map((a) => {
                                    const isCompleted =
                                      a.classSubject.academicSession?.status === "COMPLETED";
                                    const label = `${isCompleted ? "Prev: " : ""}${a.classSubject.schoolClass.name}${a.classArm ? ` (${a.classArm.name})` : ""} · ${a.classSubject.subject.code}`;
                                    return (
                                      <StatusBadge
                                        key={a.id}
                                        tone={isCompleted ? "neutral" : undefined}
                                      >
                                        <span>{label}</span>
                                        {canAssignTeacher && !isCompleted && (
                                          <button
                                            type="button"
                                            disabled={submitting}
                                            onClick={() =>
                                              void handleEndSubjectAssignment(
                                                a.id,
                                                `${label} (${t.account.fullName})`,
                                              )
                                            }
                                            title={`End subject assignment for ${label}`}
                                            aria-label={`End subject assignment for ${label}`}
                                            className="ml-1 inline-flex items-center justify-center rounded-full hover:bg-black/15 dark:hover:bg-white/15 p-0.5"
                                          >
                                            <X className="w-3 h-3" />
                                          </button>
                                        )}
                                      </StatusBadge>
                                    );
                                  })}
                                  {visibleSt.length > 6 && (
                                    <StatusBadge tone="neutral">
                                      +{visibleSt.length - 6} more
                                    </StatusBadge>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                        )}
                        <td className="px-4 py-3">
                          <StatusBadge status={t.account.status} dot>
                            {t.account.status}
                          </StatusBadge>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {canEditAccount && (
                              <SecondaryButton
                                type="button"
                                onClick={() => {
                                  setEditTeacherTarget({
                                    accountId: t.account.id,
                                    username: t.account.username,
                                    initialName: t.account.fullName.trim(),
                                    initialEmail: (t.account.email ?? "").trim(),
                                  });
                                  setEditTeacherName(t.account.fullName);
                                  setEditTeacherEmail(t.account.email ?? "");
                                }}
                                className="py-1 px-2 text-[11px]"
                              >
                                Edit
                              </SecondaryButton>
                            )}
                            {canAssignTeacher && (
                              <>
                                <SecondaryButton
                                  type="button"
                                  onClick={() =>
                                    setAssignClassTarget({
                                      teacherProfileId: t.id,
                                      fullName: t.account.fullName,
                                    })
                                  }
                                  className="py-1 px-2 text-[11px]"
                                >
                                  Assign Class
                                </SecondaryButton>
                                {isSubjectTeacherMode && (
                                  <SecondaryButton
                                    type="button"
                                    onClick={() =>
                                      setAssignSubjectTarget({
                                        teacherProfileId: t.id,
                                        fullName: t.account.fullName,
                                      })
                                    }
                                    className="py-1 px-2 text-[11px]"
                                  >
                                    Assign Subject
                                  </SecondaryButton>
                                )}
                              </>
                            )}
                            {canSuspendAccount && (
                              <SecondaryButton
                                type="button"
                                onClick={() =>
                                  void handleToggleAccountStatus(
                                    t.account.id,
                                    t.account.fullName,
                                    t.account.status,
                                  )
                                }
                                className="py-1 px-2 text-[11px]"
                              >
                                {t.account.status === "SUSPENDED" ? "Activate" : "Suspend"}
                              </SecondaryButton>
                            )}
                            {canEditAccount && (
                              <SecondaryButton
                                type="button"
                                onClick={() =>
                                  setResetTarget({
                                    id: t.account.id,
                                    fullName: t.account.fullName,
                                    username: t.account.username,
                                  })
                                }
                                className="py-1 px-2 text-[11px]"
                              >
                                Reset Pwd
                              </SecondaryButton>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
            </>
          )}
        </SectionCard>
      )}

      {/* 4. STUDENTS */}
      {activeTab === "students" && (
        <SectionCard
          title={`Students (${filteredStudents.length})`}
          description="Registered students, session class placements, and portal login controls."
          noPadding
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-52">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Name or admission #..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                />
              </div>
              {academicSessions.length > 0 && (
                <select
                  aria-label="Filter students by session"
                  value={orgSessionFilter}
                  onChange={(e) => setOrgSessionFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                >
                  <option value="ALL">Session: All</option>
                  {academicSessions.map((ses) => (
                    <option key={ses.id} value={ses.id}>
                      {ses.name} ({ses.status})
                    </option>
                  ))}
                </select>
              )}
              {canCreateStudent && (
                <PrimaryButton
                  type="button"
                  onClick={() => setCreateStudentOpen(true)}
                  className="py-1.5 px-3 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Register Student</span>
                </PrimaryButton>
              )}
            </div>
          }
        >
          {filteredStudents.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<GraduationCap className="w-5 h-5" />}
                title="No matching students"
                description="Register a student in this branch or clear your search filter."
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="px-5 py-3">Student</th>
                      <th className="px-4 py-3 hidden sm:table-cell">Session / Class</th>
                      <th className="px-4 py-3">Portal Login</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-5 py-3 text-right">Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {studentsPagination.paginatedItems.map((st) => {
                      const latestEnr =
                        orgSessionFilter === "ALL"
                          ? st.enrollments[0]
                          : st.enrollments.find((e) => e.academicSession.id === orgSessionFilter);
                      const placement = latestEnr?.classPlacements[0];
                      const portalAcc = st.portalAccount?.account;
                      return (
                        <tr key={st.id}>
                          <td className="px-5 py-3">
                            <p className="font-semibold text-sm">
                              {st.lastName} {st.firstName}
                            </p>
                            <p className="font-mono-tabular text-[var(--text-muted)]">
                              {st.admissionNumber}
                              {st.gender ? ` · ${st.gender}` : ""}
                            </p>
                          </td>
                          <td className="px-4 py-3 hidden sm:table-cell">
                            {latestEnr ? (
                              <div>
                                <p className="font-semibold">
                                  {placement?.schoolClass.name ?? "Unplaced"}
                                  {placement?.classArm ? ` (${placement.classArm.name})` : ""}
                                </p>
                                <p className="text-[11px] text-[var(--text-muted)]">
                                  {latestEnr.academicSession.name}
                                </p>
                              </div>
                            ) : (
                              <span className="text-[var(--text-muted)]">Not enrolled</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {portalAcc ? (
                              <div className="space-y-0.5">
                                <StatusBadge status={portalAcc.status} dot>
                                  {portalAcc.status === "ACTIVE" ? "Enabled" : portalAcc.status}
                                </StatusBadge>
                                <p className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                                  {portalAcc.username}
                                </p>
                              </div>
                            ) : (
                              <span className="text-[var(--text-muted)]">No portal login</span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={st.status} dot>
                              {st.status}
                            </StatusBadge>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {canUpdateStudent && (
                                <SecondaryButton
                                  type="button"
                                  onClick={() => {
                                    const rawGender = (st.gender ?? "").trim().toLowerCase();
                                    const normalizedGender =
                                      rawGender === "male"
                                        ? "Male"
                                        : rawGender === "female"
                                          ? "Female"
                                          : "";
                                    setEditStudentTarget({
                                      id: st.id,
                                      admissionNumber: st.admissionNumber,
                                      initialFirst: st.firstName.trim(),
                                      initialLast: st.lastName.trim(),
                                      initialGender: normalizedGender,
                                      initialEmail: (st.email ?? "").trim(),
                                      initialStatus: st.status,
                                      initialSuspensionReason: (st.suspensionReason ?? "").trim(),
                                    });
                                    setEditStudentFirst(st.firstName);
                                    setEditStudentLast(st.lastName);
                                    setEditStudentGender(normalizedGender);
                                    setEditStudentEmail(st.email ?? "");
                                    setEditStudentStatus(st.status);
                                    setEditStudentSuspensionReason(st.suspensionReason ?? "");
                                  }}
                                  className="py-1 px-2 text-[11px]"
                                >
                                  Edit
                                </SecondaryButton>
                              )}
                              {canUpdateStudent && latestEnr && latestEnr.status === "ACTIVE" && (
                                <SecondaryButton
                                  type="button"
                                  onClick={() => {
                                    setReassignStudentTarget({
                                      enrollmentId: latestEnr.id,
                                      fullName: `${st.lastName} ${st.firstName}`,
                                      admissionNumber: st.admissionNumber,
                                      currentClassId: placement?.schoolClass.id ?? null,
                                      currentClassName: placement?.schoolClass.name ?? "Unplaced",
                                    });
                                    setReassignStudentClassId("");
                                  }}
                                  className="py-1 px-2 text-[11px]"
                                >
                                  {placement ? "Reassign Class" : "Assign Class"}
                                </SecondaryButton>
                              )}
                              {canEnrollStudent &&
                                academicSessions.length > 0 &&
                                detail.schoolClasses.length > 0 && (
                                  <SecondaryButton
                                    type="button"
                                    onClick={() =>
                                      setEnrollStudentTarget({
                                        id: st.id,
                                        fullName: `${st.lastName} ${st.firstName}`,
                                        admissionNumber: st.admissionNumber,
                                      })
                                    }
                                    className="py-1 px-2 text-[11px]"
                                  >
                                    Enroll
                                  </SecondaryButton>
                                )}
                              {portalAcc ? (
                                <>
                                  {canSuspendAccount && (
                                    <SecondaryButton
                                      type="button"
                                      onClick={() =>
                                        void handleToggleAccountStatus(
                                          portalAcc.id,
                                          `${st.firstName} ${st.lastName}`,
                                          portalAcc.status,
                                        )
                                      }
                                      className="py-1 px-2 text-[11px]"
                                    >
                                      {portalAcc.status === "SUSPENDED" ? "Activate" : "Suspend"}
                                    </SecondaryButton>
                                  )}
                                  {canEditAccount && (
                                    <SecondaryButton
                                      type="button"
                                      onClick={() =>
                                        setResetTarget({
                                          id: portalAcc.id,
                                          fullName: `${st.firstName} ${st.lastName}`,
                                          username: portalAcc.username,
                                        })
                                      }
                                      className="py-1 px-2 text-[11px]"
                                    >
                                      Reset Pwd
                                    </SecondaryButton>
                                  )}
                                </>
                              ) : (
                                canManagePortal && (
                                  <SecondaryButton
                                    type="button"
                                    onClick={() =>
                                      setProvisionPortalStudent({
                                        id: st.id,
                                        fullName: `${st.lastName} ${st.firstName}`,
                                        admissionNumber: st.admissionNumber,
                                      })
                                    }
                                    className="py-1 px-2 text-[11px]"
                                  >
                                    <Plus className="w-3 h-3" />
                                    <span>Create Portal</span>
                                  </SecondaryButton>
                                )
                              )}
                              {(canUpdateStudent || canCreateStudent) && (
                                <SecondaryButton
                                  type="button"
                                  onClick={() =>
                                    setDeleteStudentTarget({
                                      id: st.id,
                                      fullName: `${st.lastName} ${st.firstName}`,
                                      admissionNumber: st.admissionNumber,
                                    })
                                  }
                                  className="py-1 px-2 text-[11px] text-[var(--status-error)] hover:border-[var(--status-error)]/40"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Delete</span>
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

      {/* 5. CLASSES & SUBJECTS */}
      {activeTab === "classes" && (
        <ClassesSubjectsSection
          titlePrefix="Classes & Subjects"
          description="Direct named classes and the subjects offered under each class."
          emptyDescription="Create named classes for this branch, then add subjects directly under each class."
          schoolClasses={detail.schoolClasses}
          academicSessions={academicSessions}
          canManageAcademics={canManageAcademics}
          canManageSubjects={canManageSubjects}
          onOpenCreateClass={() => setCreateClassOpen(true)}
          onOpenAddSubject={(classId) => openAddSubjectModal(classId)}
          onRemoveClassSubject={(id, subjectName, className) =>
            void handleRemoveClassSubject(id, subjectName, className)
          }
          onEditClass={(cl) => {
            setEditClassTarget({ id: cl.id, initialName: cl.name.trim() });
            setEditClassName(cl.name);
          }}
          onDeleteClass={handleDeleteClass}
          onUpdateSubject={handleUpdateSubject}
          onReorderClasses={handleReorderClasses}
        />
      )}

      {/* 6. ACADEMIC SESSIONS & TERMS */}
      {activeTab === "academics" && (
        <SectionCard
          title={`Academic Sessions & Terms (${academicSessions.length})`}
          description="Branch-configured sessions and variable-count academic terms."
          actions={
            canManageAcademics ? (
              <PrimaryButton
                type="button"
                onClick={() => {
                  setNewSessionActivate(!academicSessions.some((s) => s.status === "ACTIVE"));
                  setCreateSessionOpen(true);
                }}
                className="py-1.5 px-3 text-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create Session</span>
              </PrimaryButton>
            ) : undefined
          }
        >
          {academicSessions.length === 0 ? (
            <EmptyState
              icon={<Calendar className="w-5 h-5" />}
              title="No academic sessions"
              description="This branch has not configured any academic calendar sessions yet."
            />
          ) : (
            <div className="space-y-4">
              {academicSessions.map((ses) => (
                <div
                  key={ses.id}
                  className="p-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold">{ses.name}</p>
                      <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                        {ses.startDate.slice(0, 10)} → {ses.endDate.slice(0, 10)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={ses.status} dot>
                        {ses.status}
                      </StatusBadge>
                      {canManageAcademics && (
                        <>
                          <SecondaryButton
                            type="button"
                            onClick={() => {
                              const start = ses.startDate.slice(0, 10);
                              const end = ses.endDate.slice(0, 10);
                              setEditSessionTarget({
                                id: ses.id,
                                name: ses.name,
                                initialName: ses.name.trim(),
                                initialStart: start,
                                initialEnd: end,
                              });
                              setEditSessionName(ses.name);
                              setEditSessionStart(start);
                              setEditSessionEnd(end);
                            }}
                            className="py-1 px-2 text-[11px]"
                          >
                            Edit
                          </SecondaryButton>
                          {ses.status === "ACTIVE" ? (
                            <SecondaryButton
                              type="button"
                              onClick={() => void handleCompleteSession(ses.id, ses.name)}
                              className="py-1 px-2 text-[11px]"
                            >
                              Complete
                            </SecondaryButton>
                          ) : ses.status === "DRAFT" ? (
                            <>
                              <SecondaryButton
                                type="button"
                                onClick={() => void handleActivateSession(ses.id, ses.name)}
                                className="py-1 px-2 text-[11px]"
                              >
                                Activate Session
                              </SecondaryButton>
                              <SecondaryButton
                                type="button"
                                onClick={() =>
                                  setDeleteSessionTarget({
                                    id: ses.id,
                                    name: ses.name,
                                    termCount: ses.terms.length,
                                  })
                                }
                                className="py-1 px-2 text-[11px] text-[var(--status-error)] hover:border-[var(--status-error)]/40"
                              >
                                Delete
                              </SecondaryButton>
                            </>
                          ) : null}
                          {(ses.status === "ACTIVE" || ses.status === "DRAFT") && (
                            <SecondaryButton
                              type="button"
                              onClick={() => {
                                setAddTermSession({ id: ses.id, name: ses.name });
                                setNewTermName("");
                                setNewTermStart(resolveDefaultTermStartDate(ses));
                                setNewTermEnd("");
                                setNewTermPromo(false);
                              }}
                              className="py-1 px-2 text-[11px]"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Add Term</span>
                            </SecondaryButton>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    {ses.terms.map((t) => (
                      <div
                        key={t.id}
                        className="p-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-medium truncate">
                            #{t.sequenceNumber} {t.name}
                          </p>
                          <p className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                            {t.startDate.slice(0, 10)} → {t.endDate.slice(0, 10)}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <StatusBadge status={t.status}>{t.status}</StatusBadge>
                          {canManageAcademics && t.status !== "COMPLETED" && (
                            <>
                              <SecondaryButton
                                type="button"
                                onClick={() => {
                                  const seq = String(t.sequenceNumber);
                                  const start = t.startDate.slice(0, 10);
                                  const end = t.endDate.slice(0, 10);
                                  const promo = Boolean(t.isPromotionTerm);
                                  setEditTermTarget({
                                    id: t.id,
                                    name: t.name,
                                    initialName: t.name.trim(),
                                    initialSeq: seq,
                                    initialStart: start,
                                    initialEnd: end,
                                    initialPromo: promo,
                                  });
                                  setEditTermName(t.name);
                                  setEditTermSeq(seq);
                                  setEditTermStart(start);
                                  setEditTermEnd(end);
                                  setEditTermPromo(promo);
                                }}
                                className="py-0.5 px-1.5 text-[10px]"
                              >
                                Edit
                              </SecondaryButton>
                              {t.status !== "ACTIVE" && (
                                <SecondaryButton
                                  type="button"
                                  onClick={() => void handleActivateTerm(t.id, t.name)}
                                  className="py-0.5 px-1.5 text-[10px]"
                                >
                                  Activate
                                </SecondaryButton>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {/* 7. RESULTS OVERVIEW (Per-Student Term & Combined Results Explorer) */}
      {activeTab === "results" && (() => {
        const availableTerms = studentOverview?.availableTerms ?? [];
        const selectedTermNames = availableTerms
          .filter((t) => selectedResultTermIds.includes(t.id))
          .map((t) => t.name);
        const isCombinedMode = selectedResultTermIds.length > 1;
        return (
        <SectionCard
          title={`Student Results (${filteredOwnerStudentResults.length})`}
          description={
            isCombinedMode
              ? `Combined results across ${selectedTermNames.join(" + ")} (${studentOverview?.session?.name ?? ""}).`
              : `Student results for ${selectedTermNames[0] ?? "selected session"} (${studentOverview?.session?.name ?? ""}). Select 2+ terms below to view combined results.`
          }
          noPadding
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {academicSessions.length > 0 && (
                <select
                  aria-label="Filter student results by session"
                  value={resultsSessionId}
                  onChange={(e) => {
                    const nextSid = e.target.value;
                    setResultsSessionId(nextSid);
                    setSelectedResultTermIds([]);
                    void loadStudentOverview(detail.branch.id, {
                      sessionId: nextSid,
                      classId: ownerClassFilter,
                    });
                  }}
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                >
                  {academicSessions.map((ses) => (
                    <option key={ses.id} value={ses.id}>
                      {ses.name} ({ses.status})
                    </option>
                  ))}
                </select>
              )}
              {detail.schoolClasses.length > 0 && (
                <select
                  aria-label="Filter student results by class"
                  value={ownerClassFilter}
                  onChange={(e) => {
                    const nextCid = e.target.value;
                    setOwnerClassFilter(nextCid);
                    void loadStudentOverview(detail.branch.id, {
                      sessionId: resultsSessionId,
                      termIds: selectedResultTermIds,
                      classId: nextCid,
                    });
                  }}
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                >
                  <option value="ALL">Class: All</option>
                  {detail.schoolClasses.map((cl) => (
                    <option key={cl.id} value={cl.id}>
                      {cl.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="relative w-48">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={ownerStudentResultSearch}
                  onChange={(e) => setOwnerStudentResultSearch(e.target.value)}
                  placeholder="Student or Adm #..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                />
              </div>
            </div>
          }
        >
          {availableTerms.length > 0 && (
            <div className="px-5 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/35 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[var(--text-muted)]">Terms to Show:</span>
                {availableTerms.map((term) => {
                  const checked = selectedResultTermIds.includes(term.id);
                  return (
                    <button
                      key={term.id}
                      type="button"
                      onClick={() => void handleToggleResultTerm(term.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold transition cursor-pointer ${
                        checked
                          ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)] hover:border-[var(--border-strong)]"
                      }`}
                    >
                      <span>{term.name}</span>
                      {term.status === "ACTIVE" && (
                        <span className="text-[10px] text-emerald-400">ACTIVE</span>
                      )}
                    </button>
                  );
                })}
              </div>
              {availableTerms.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleSelectAllResultTerms()}
                  className="text-[11px] font-semibold text-[var(--brand-secondary)] hover:underline cursor-pointer"
                >
                  Combine All ({availableTerms.length} Terms)
                </button>
              )}
            </div>
          )}

          {studentOverviewLoading ? (
            <div className="p-8 text-center text-xs text-[var(--text-muted)]">
              Loading student results...
            </div>
          ) : availableTerms.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<ClipboardCheck className="w-5 h-5" />}
                title="No terms configured in selected session"
                description={`Add terms under Sessions & Terms for ${studentOverview?.session?.name ?? "this session"}, or switch to a previous session above to inspect recorded student results.`}
              />
            </div>
          ) : filteredOwnerStudentResults.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<ClipboardCheck className="w-5 h-5" />}
                title="No matching student results"
                description="Enroll students into classes in this session to see their term or combined results here."
              />
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="px-5 py-3">Pos</th>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Class</th>
                      <th className="px-4 py-3 text-right">Subjects Scored</th>
                      <th className="px-4 py-3 text-right">
                        {isCombinedMode ? "Combined Avg" : "Term Avg"}
                      </th>
                      <th className="px-4 py-3">Grade</th>
                      <th className="px-5 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {ownerStudentResultsPagination.paginatedItems.map((stu) => (
                      <tr key={stu.enrollmentId} className="hover:bg-[var(--bg-surface-container)]/40">
                        <td className="px-5 py-3 font-mono-tabular font-semibold text-[var(--text-muted)]">
                          {stu.classPosition ?? "—"}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-sm">{stu.fullName}</p>
                          <p className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                            {stu.admissionNumber}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-medium">
                          {stu.schoolClass.name}
                          {stu.classArm ? ` (${stu.classArm.name})` : ""}
                        </td>
                        <td className="px-4 py-3 text-right font-mono-tabular font-semibold">
                          {stu.scoredSubjectCount}/{stu.offeredSubjectCount}
                        </td>
                        <td className="px-4 py-3 text-right font-mono-tabular font-semibold">
                          {stu.overallAverage !== null ? `${stu.overallAverage.toFixed(1)}%` : "—"}
                        </td>
                        <td className="px-4 py-3 font-semibold">
                          {stu.overallGrade ?? "—"}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <SecondaryButton
                              type="button"
                              onClick={() => setSelectedOwnerStudentResult(stu)}
                              className="py-1 px-2.5 text-[11px]"
                            >
                              <Eye className="w-3 h-3" />
                              <span>View Result</span>
                            </SecondaryButton>
                            {selectedResultTermIds.length > 0 && (
                              <SecondaryButton
                                type="button"
                                disabled={downloadingPdfId === stu.enrollmentId}
                                onClick={() => void handleDownloadStudentCustomPdf(stu)}
                                className="py-1 px-2 text-[11px]"
                              >
                                <Download className="w-3 h-3" />
                                <span>
                                  {downloadingPdfId === stu.enrollmentId ? "..." : "PDF"}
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
              <TablePagination
                page={ownerStudentResultsPagination.page}
                pageSize={ownerStudentResultsPagination.pageSize}
                totalItems={ownerStudentResultsPagination.totalItems}
                totalPages={ownerStudentResultsPagination.totalPages}
                startItem={ownerStudentResultsPagination.startItem}
                endItem={ownerStudentResultsPagination.endItem}
                onPageChange={ownerStudentResultsPagination.setPage}
                onPageSizeChange={ownerStudentResultsPagination.setPageSize}
              />
            </>
          )}
        </SectionCard>
        );
      })()}

      {/* MODALS */}

      {/* Branch Suspend / Activate Modal */}
      <ModalDialog
        open={statusModalOpen}
        onClose={() => setStatusModalOpen(false)}
        title={
          branch.status === "ACTIVE"
            ? `Suspend ${branch.name}?`
            : `Activate ${branch.name}?`
        }
        subtitle={`Branch code: ${branch.code}`}
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            {branch.status === "ACTIVE"
              ? `Suspending ${branch.name} revokes active sessions and blocks logins for branch administrators, teachers, and students while preserving all historical academic records.`
              : `Activating ${branch.name} restores branch access immediately.`}
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <SecondaryButton type="button" onClick={() => setStatusModalOpen(false)}>
              Cancel
            </SecondaryButton>
            {branch.status === "ACTIVE" ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleToggleStatus()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[var(--radius-md)] bg-[var(--status-error)] text-white text-xs font-semibold hover:brightness-95 disabled:opacity-50"
              >
                {submitting ? "Updating..." : "Confirm Suspend"}
              </button>
            ) : (
              <PrimaryButton
                type="button"
                disabled={submitting}
                onClick={() => void handleToggleStatus()}
              >
                {submitting ? "Updating..." : "Confirm Activate"}
              </PrimaryButton>
            )}
          </div>
        </div>
      </ModalDialog>

      {/* Reset Password Modal */}
      <ModalDialog
        open={Boolean(resetTarget)}
        onClose={() => {
          setResetTarget(null);
          setResetTempPassword("");
        }}
        title="Reset Account Password"
        subtitle={resetTarget ? `${resetTarget.fullName} (${resetTarget.username})` : undefined}
      >
        <form onSubmit={handleResetPassword} autoComplete="off" className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">New Password (min 8 chars)</label>
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={resetTempPassword}
              onChange={(e) => setResetTempPassword(e.target.value)}
              placeholder="Enter new password"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setResetTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submitting || resetTempPassword.length < 8}
            >
              {submitting ? "Resetting..." : "Reset Password"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Create Branch Administrator Modal */}
      <ModalDialog
        open={createAdminOpen}
        onClose={() => setCreateAdminOpen(false)}
        title="Create Branch Administrator"
        subtitle={`Scoped strictly to ${branch.name}`}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateAdmin} autoComplete="off" className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">Full Name</label>
              <input
                type="text"
                required
                value={newAdminName}
                onChange={(e) => setNewAdminName(e.target.value)}
                placeholder="Administrator Full Name"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold block">Branch Role Label</label>
              <input
                type="text"
                required
                value={newAdminRoleName}
                onChange={(e) => setNewAdminRoleName(e.target.value)}
                placeholder="e.g. Branch Head, Exam Officer"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <UsernameInput
            value={newAdminUsername}
            onChange={setNewAdminUsername}
            onAvailabilityChange={setNewAdminUsernameValid}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">Email (Optional — for sign-in)</label>
              <input
                type="email"
                autoComplete="off"
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="head@school.edu.ng"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold block">Password (min 8 chars)</label>
              <PasswordInput
                required
                minLength={8}
                autoComplete="new-password"
                value={newAdminPassword}
                onChange={(e) => setNewAdminPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <PermissionSelector
            definitions={assignableBranchPerms}
            selectedKeys={newAdminPermKeys}
            onChange={setNewAdminPermKeys}
            presets={assignableBranchPresets}
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateAdminOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                submitting ||
                !newAdminUsernameValid ||
                !newAdminName.trim() ||
                !newAdminRoleName.trim() ||
                newAdminPassword.length < 8 ||
                newAdminPermKeys.length === 0
              }
            >
              {submitting ? "Creating..." : "Create Administrator"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Edit Branch Administrator Modal */}
      <ModalDialog
        open={Boolean(editAdminTarget)}
        onClose={() => setEditAdminTarget(null)}
        title="Edit Branch Administrator"
        subtitle={editAdminTarget ? editAdminTarget.username : undefined}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleUpdateBranchAdmin} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">Full Name</label>
              <input
                type="text"
                required
                value={editAdminFullName}
                onChange={(e) => setEditAdminFullName(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold block">Branch Role Label</label>
              <input
                type="text"
                required
                value={editAdminRoleName}
                onChange={(e) => setEditAdminRoleName(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Email (Optional)</label>
            <input
              type="email"
              value={editAdminEmail}
              onChange={(e) => setEditAdminEmail(e.target.value)}
              placeholder="head@school.edu.ng"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <PermissionSelector
            definitions={assignableBranchPerms}
            selectedKeys={editAdminPermKeys}
            onChange={setEditAdminPermKeys}
            presets={assignableBranchPresets}
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditAdminTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submitting || !isEditAdminDirty || editAdminPermKeys.length === 0}
            >
              {submitting ? "Saving..." : "Save Changes"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Create Teacher Modal */}
      <ModalDialog
        open={createTeacherOpen}
        onClose={() => setCreateTeacherOpen(false)}
        title="Create Branch Teacher"
        subtitle={`Scoped to ${branch.name}`}
      >
        <form onSubmit={handleCreateTeacher} autoComplete="off" className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Full Name</label>
            <input
              type="text"
              required
              value={newTeacherName}
              onChange={(e) => setNewTeacherName(e.target.value)}
              placeholder="Teacher Full Name"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <UsernameInput
            value={newTeacherUsername}
            onChange={setNewTeacherUsername}
            onAvailabilityChange={setNewTeacherUsernameValid}
          />
          <div className="space-y-1">
            <label className="font-semibold block">Email (Optional — for sign-in)</label>
            <input
              type="email"
              autoComplete="off"
              value={newTeacherEmail}
              onChange={(e) => setNewTeacherEmail(e.target.value)}
              placeholder="teacher@school.edu.ng"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Password (min 8 chars)</label>
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={newTeacherPassword}
              onChange={(e) => setNewTeacherPassword(e.target.value)}
              placeholder="Min 8 characters"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateTeacherOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                submitting ||
                !newTeacherUsernameValid ||
                !newTeacherName.trim() ||
                newTeacherPassword.length < 8
              }
            >
              {submitting ? "Creating..." : "Create Teacher"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Edit Teacher Modal */}
      <ModalDialog
        open={Boolean(editTeacherTarget)}
        onClose={() => setEditTeacherTarget(null)}
        title="Edit Teacher Details"
        subtitle={editTeacherTarget ? editTeacherTarget.username : undefined}
      >
        <form onSubmit={handleUpdateTeacher} className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Full Name</label>
            <input
              type="text"
              required
              value={editTeacherName}
              onChange={(e) => setEditTeacherName(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Email (Optional)</label>
            <input
              type="email"
              value={editTeacherEmail}
              onChange={(e) => setEditTeacherEmail(e.target.value)}
              placeholder="teacher@school.edu.ng"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditTeacherTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submitting || !isEditTeacherDirty || !editTeacherName.trim()}
            >
              {submitting ? "Saving..." : "Save Changes"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Assign Teacher to Class Modal */}
      <ModalDialog
        open={Boolean(assignClassTarget)}
        onClose={() => setAssignClassTarget(null)}
        title="Assign Teacher to Class"
        subtitle={assignClassTarget?.fullName}
      >
        <form onSubmit={handleAssignClass} className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Academic Session</label>
            <select
              required
              value={assignClassSessionId}
              onChange={(e) => setAssignClassSessionId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              {(() => {
                const active = academicSessions.filter((s) => s.status === "ACTIVE");
                const list = active.length > 0 ? active : academicSessions;
                return list.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.status})
                  </option>
                ));
              })()}
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Class</label>
            <select
              required
              value={assignClassId}
              onChange={(e) => setAssignClassId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              {detail.schoolClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Effective From</label>
            <input
              type="date"
              required
              value={assignClassDate}
              onChange={(e) => setAssignClassDate(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setAssignClassTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submitting || !assignClassSessionId || !assignClassId}
            >
              {submitting ? "Assigning..." : "Confirm Class Assignment"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Assign Teacher to Subject Modal */}
      <ModalDialog
        open={Boolean(assignSubjectTarget)}
        onClose={() => setAssignSubjectTarget(null)}
        title="Assign Teacher to Subject"
        subtitle={assignSubjectTarget?.fullName}
      >
        <form onSubmit={handleAssignSubject} className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Academic Session</label>
            <select
              required
              value={assignSubSessionId}
              onChange={(e) => setAssignSubSessionId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              {academicSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.status})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Class</label>
            <select
              required
              value={assignSubClassId}
              onChange={(e) => setAssignSubClassId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              {detail.schoolClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Subject</label>
            <select
              required
              value={assignSubSubjectId}
              onChange={(e) => setAssignSubSubjectId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              {detail.subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Effective From</label>
            <input
              type="date"
              required
              value={assignSubDate}
              onChange={(e) => setAssignSubDate(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setAssignSubjectTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                submitting || !assignSubSessionId || !assignSubClassId || !assignSubSubjectId
              }
            >
              {submitting ? "Assigning..." : "Confirm Subject Assignment"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Register Student Modal */}
      <ModalDialog
        open={createStudentOpen}
        onClose={() => setCreateStudentOpen(false)}
        title="Register Student"
        subtitle={`Enrolling into ${branch.name}`}
      >
        <form onSubmit={handleCreateStudent} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">Admission Number</label>
              <input
                type="text"
                required
                value={newStudentAdmNo}
                onChange={(e) => setNewStudentAdmNo(e.target.value)}
                placeholder="ADM-2026-001"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="new-student-gender" className="font-semibold block">
                Gender
              </label>
              <select
                id="new-student-gender"
                aria-label="Gender"
                required
                value={newStudentGender}
                onChange={(e) => setNewStudentGender(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="">Select gender...</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">First Name</label>
              <input
                type="text"
                required
                value={newStudentFirst}
                onChange={(e) => setNewStudentFirst(e.target.value)}
                placeholder="First Name"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold block">Last Name</label>
              <input
                type="text"
                required
                value={newStudentLast}
                onChange={(e) => setNewStudentLast(e.target.value)}
                placeholder="Last Name"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Email (Optional)</label>
            <input
              type="email"
              value={newStudentEmail}
              onChange={(e) => setNewStudentEmail(e.target.value)}
              placeholder="student@school.edu.ng"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>

          {academicSessions.length > 0 && detail.schoolClasses.length > 0 && (
            <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 space-y-2.5">
              <label className="flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={newStudentEnrollNow}
                  onChange={(e) => setNewStudentEnrollNow(e.target.checked)}
                />
                <span>Enroll in Academic Session &amp; Class now</span>
              </label>
              {newStudentEnrollNow && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <select
                    value={newStudentSessionId}
                    onChange={(e) => setNewStudentSessionId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  >
                    {academicSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.status})
                      </option>
                    ))}
                  </select>
                  <select
                    value={newStudentClassId}
                    onChange={(e) => setNewStudentClassId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                  >
                    {detail.schoolClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={newStudentEnrollDate}
                    onChange={(e) => setNewStudentEnrollDate(e.target.value)}
                    className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] font-mono-tabular sm:col-span-2"
                  />
                </div>
              )}
            </div>
          )}

          {canManagePortal && (
            <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 space-y-2">
              <label className="flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={newStudentPortalNow}
                  onChange={(e) => setNewStudentPortalNow(e.target.checked)}
                />
                <span>Create Student Portal Login now</span>
              </label>
              {newStudentPortalNow && (
                <div className="space-y-2.5 pt-1">
                  <UsernameInput
                    value={newStudentPortalUsername}
                    onChange={setNewStudentPortalUsername}
                    onAvailabilityChange={setNewStudentPortalUsernameValid}
                  />
                  <PasswordInput
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={newStudentPortalPwd}
                    onChange={(e) => setNewStudentPortalPwd(e.target.value)}
                    placeholder="Student Portal Password (min 8 chars)"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateStudentOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                submitting ||
                !newStudentAdmNo.trim() ||
                !newStudentFirst.trim() ||
                !newStudentLast.trim() ||
                !newStudentGender ||
                (newStudentEnrollNow &&
                  (!newStudentSessionId || !newStudentClassId || !newStudentEnrollDate)) ||
                (newStudentPortalNow &&
                  (!newStudentPortalUsernameValid || newStudentPortalPwd.length < 8))
              }
            >
              {submitting ? "Registering..." : "Register Student"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Edit Student Modal */}
      <ModalDialog
        open={Boolean(editStudentTarget)}
        onClose={() => setEditStudentTarget(null)}
        title="Edit Student Profile"
        subtitle={editStudentTarget?.admissionNumber}
      >
        <form onSubmit={handleUpdateStudent} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">First Name</label>
              <input
                type="text"
                required
                value={editStudentFirst}
                onChange={(e) => setEditStudentFirst(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold block">Last Name</label>
              <input
                type="text"
                required
                value={editStudentLast}
                onChange={(e) => setEditStudentLast(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="edit-student-gender" className="font-semibold block">
                Gender
              </label>
              <select
                id="edit-student-gender"
                aria-label="Gender"
                required
                value={editStudentGender}
                onChange={(e) => setEditStudentGender(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="">Select gender...</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-semibold block">Status</label>
              <select
                value={editStudentStatus}
                onChange={(e) => setEditStudentStatus(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="SUSPENDED">SUSPENDED</option>
                <option value="INACTIVE">INACTIVE</option>
                <option value="WITHDRAWN">WITHDRAWN</option>
                <option value="TRANSFERRED">TRANSFERRED</option>
                <option value="GRADUATED">GRADUATED</option>
              </select>
            </div>
          </div>
          {editStudentStatus === "SUSPENDED" && (
            <div className="space-y-1">
              <label className="font-semibold block">Suspension Reason (Optional)</label>
              <input
                type="text"
                maxLength={500}
                value={editStudentSuspensionReason}
                onChange={(e) => setEditStudentSuspensionReason(e.target.value)}
                placeholder="e.g. Outstanding school fees due"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          )}
          <div className="space-y-1">
            <label className="font-semibold block">Email (Optional)</label>
            <input
              type="email"
              value={editStudentEmail}
              onChange={(e) => setEditStudentEmail(e.target.value)}
              placeholder="student@school.edu.ng"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditStudentTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                submitting ||
                !isEditStudentDirty ||
                !editStudentFirst.trim() ||
                !editStudentLast.trim() ||
                !editStudentGender
              }
            >
              {submitting ? "Saving..." : "Save Changes"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Enroll Existing Student Modal */}
      <ModalDialog
        open={Boolean(enrollStudentTarget)}
        onClose={() => setEnrollStudentTarget(null)}
        title="Enroll Student into Session & Class"
        subtitle={
          enrollStudentTarget
            ? `${enrollStudentTarget.fullName} · ${enrollStudentTarget.admissionNumber}`
            : undefined
        }
      >
        <form onSubmit={handleEnrollExistingStudent} className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Academic Session</label>
            <select
              required
              value={enrollSessionId}
              onChange={(e) => setEnrollSessionId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              {academicSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.status})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Class</label>
            <select
              required
              value={enrollClassId}
              onChange={(e) => setEnrollClassId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              {detail.schoolClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Enrollment Date</label>
            <input
              type="date"
              required
              value={enrollDate}
              onChange={(e) => setEnrollDate(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEnrollStudentTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submitting || !enrollSessionId || !enrollClassId || !enrollDate}
            >
              {submitting ? "Enrolling..." : "Confirm Enrollment"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Reassign Student Class Modal */}
      <ModalDialog
        open={Boolean(reassignStudentTarget)}
        onClose={() => setReassignStudentTarget(null)}
        title={reassignStudentTarget?.currentClassId ? "Reassign Student Class" : "Assign Student Class"}
        subtitle={
          reassignStudentTarget
            ? `${reassignStudentTarget.fullName} · ${reassignStudentTarget.admissionNumber}`
            : undefined
        }
      >
        <form onSubmit={handleReassignStudentClass} className="space-y-4 text-xs">
          <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 flex justify-between items-center">
            <span className="text-[var(--text-muted)]">Current Class</span>
            <span className="font-semibold text-sm">{reassignStudentTarget?.currentClassName}</span>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">New Class</label>
            <select
              required
              value={reassignStudentClassId}
              onChange={(e) => setReassignStudentClassId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              <option value="">Select new class...</option>
              {detail.schoolClasses
                .filter((c) => c.id !== reassignStudentTarget?.currentClassId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setReassignStudentTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={submitting || !reassignStudentClassId}>
              {submitting ? "Reassigning..." : "Confirm Reassignment"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Provision Student Portal Modal */}
      <ModalDialog
        open={Boolean(provisionPortalStudent)}
        onClose={() => {
          setProvisionPortalStudent(null);
          setProvisionPortalUsername("");
          setProvisionPortalPwd("");
        }}
        title="Provision Student Portal Account"
        subtitle={
          provisionPortalStudent
            ? `${provisionPortalStudent.fullName} · ${provisionPortalStudent.admissionNumber}`
            : undefined
        }
      >
        <form onSubmit={handleProvisionPortal} autoComplete="off" className="space-y-4">
          <UsernameInput
            value={provisionPortalUsername}
            onChange={setProvisionPortalUsername}
            onAvailabilityChange={setProvisionPortalUsernameValid}
          />
          <div className="space-y-1">
            <label className="text-xs font-semibold">Password (min 8 chars)</label>
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={provisionPortalPwd}
              onChange={(e) => setProvisionPortalPwd(e.target.value)}
              placeholder="Enter password"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setProvisionPortalStudent(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                submitting || !provisionPortalUsernameValid || provisionPortalPwd.length < 8
              }
            >
              {submitting ? "Provisioning..." : "Create Portal Account"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Create Class Modal */}
      <ModalDialog
        open={createClassOpen}
        onClose={() => setCreateClassOpen(false)}
        title="Create Branch Class"
        subtitle={`Scoped to ${branch.name}`}
      >
        <form onSubmit={handleCreateClass} className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Class Name</label>
            <input
              type="text"
              required
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              placeholder="e.g. SS 1 Science or JSS 2"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
            <p className="text-[11px] text-[var(--text-muted)]">
              Enter a direct class name such as SS 1 Science, SS 1 Art, or JSS 2.
            </p>
          </div>
          <label className="flex items-start gap-2.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={newClassIsGraduating}
              onChange={(e) => {
                const checked = e.target.checked;
                setNewClassIsGraduating(checked);
                if (!checked) {
                  setNewClassAllowNextPromotion(false);
                  setNewClassDefaultNextClassId("");
                }
              }}
              className="mt-0.5 rounded border-[var(--border-subtle)] bg-[var(--bg-canvas)] accent-[var(--accent-primary)]"
            />
            <span>Graduating Class (e.g. Primary 6, JSS 3, SS 3)</span>
          </label>
          {newClassIsGraduating && (
            <div className="space-y-3 pl-5 border-l-2 border-[var(--border-subtle)]">
              <label className="flex items-start gap-2.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={newClassAllowNextPromotion}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setNewClassAllowNextPromotion(checked);
                    if (!checked) setNewClassDefaultNextClassId("");
                  }}
                  className="mt-0.5 rounded border-[var(--border-subtle)] bg-[var(--bg-canvas)] accent-[var(--accent-primary)]"
                />
                <span>Also allow moving to next class (e.g. JSS 3 to SS 1 in this school)</span>
              </label>
            </div>
          )}
          {(!newClassIsGraduating || newClassAllowNextPromotion) && detail.schoolClasses.length > 0 && (
            <div className="space-y-1">
              <label className="font-semibold block">Default Next Class (Optional)</label>
              <select
                value={newClassDefaultNextClassId}
                onChange={(e) => setNewClassDefaultNextClassId(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="">Auto-detect (Name match / Class order)</option>
                {detail.schoolClasses.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateClassOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={submitting || !newClassName.trim()}>
              {submitting ? "Creating..." : "Create Class"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Edit Class Modal */}
      <ModalDialog
        open={Boolean(editClassTarget)}
        onClose={() => setEditClassTarget(null)}
        title="Edit Branch Class"
        subtitle={editClassTarget?.initialName}
      >
        <form onSubmit={handleUpdateClass} className="space-y-3.5 text-xs">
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
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditClassTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submitting || !isEditClassDirty || !editClassName.trim()}
            >
              {submitting ? "Saving..." : "Save Changes"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Add Subject to Class Modal */}
      <ModalDialog
        open={addSubjectOpen}
        onClose={() => setAddSubjectOpen(false)}
        title="Add Subject to Class"
        subtitle={`Scoped to ${branch.name}`}
      >
        <form onSubmit={handleCreateSubjectUnderClasses} className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Subject Name</label>
            <input
              type="text"
              required
              list="org-branch-subject-suggestions"
              value={newSubjectName}
              onChange={(e) => setNewSubjectName(e.target.value)}
              placeholder="e.g. Further Mathematics"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
            <datalist id="org-branch-subject-suggestions">
              {detail.subjects.map((sub) => (
                <option key={sub.id} value={sub.name} />
              ))}
            </datalist>
            <p className="text-[11px] text-[var(--text-muted)]">
              Subject code is generated automatically.
            </p>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Academic Session</label>
            <select
              required
              value={subjectSessionId}
              onChange={(e) => setSubjectSessionId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              {academicSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.status})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="font-semibold block">Classes Offering This Subject</label>
              {detail.schoolClasses.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedSubjectClassIds(
                      selectedSubjectClassIds.length === detail.schoolClasses.length
                        ? []
                        : detail.schoolClasses.map((c) => c.id),
                    )
                  }
                  className="text-[11px] font-semibold text-[var(--brand-secondary)] hover:underline"
                >
                  {selectedSubjectClassIds.length === detail.schoolClasses.length
                    ? "Clear All"
                    : "Select All"}
                </button>
              )}
            </div>
            <div className="max-h-40 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {detail.schoolClasses.map((c) => {
                const checked = selectedSubjectClassIds.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className={`flex items-center gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 cursor-pointer border text-xs ${
                      checked
                        ? "border-[var(--brand-primary)] bg-[var(--bg-surface-container)] font-semibold"
                        : "border-transparent hover:bg-[var(--bg-surface-container)]"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSubjectClass(c.id)}
                      className="rounded border-[var(--border-subtle)]"
                    />
                    <span>{c.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Description (Optional)</label>
            <input
              type="text"
              value={newSubjectDesc}
              onChange={(e) => setNewSubjectDesc(e.target.value)}
              placeholder="Optional department note"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setAddSubjectOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                submitting ||
                !newSubjectName.trim() ||
                selectedSubjectClassIds.length === 0 ||
                !subjectSessionId
              }
            >
              {submitting ? "Adding..." : "Add Subject"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Create Academic Session Modal */}
      <ModalDialog
        open={createSessionOpen}
        onClose={() => setCreateSessionOpen(false)}
        title="Create Academic Session"
        subtitle={`Branch: ${branch.name}`}
      >
        <form onSubmit={handleCreateSession} className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Session Name</label>
            <input
              type="text"
              required
              value={newSessionName}
              onChange={(e) => setNewSessionName(e.target.value)}
              placeholder="e.g. 2026/2027 Session"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">Start Date</label>
              <input
                type="date"
                required
                value={newSessionStart}
                onChange={(e) => setNewSessionStart(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold block">End Date</label>
              <input
                type="date"
                required
                value={newSessionEnd}
                onChange={(e) => setNewSessionEnd(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 font-semibold">
            <input
              type="checkbox"
              checked={newSessionActivate}
              onChange={(e) => setNewSessionActivate(e.target.checked)}
            />
            <span>Activate this session immediately</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateSessionOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submitting || !newSessionName.trim() || !newSessionStart || !newSessionEnd}
            >
              {submitting ? "Creating..." : "Create Session"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Edit Academic Session Modal */}
      <ModalDialog
        open={Boolean(editSessionTarget)}
        onClose={() => setEditSessionTarget(null)}
        title="Edit Academic Session"
        subtitle={editSessionTarget?.name}
      >
        <form onSubmit={handleUpdateSession} className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Session Name</label>
            <input
              type="text"
              required
              value={editSessionName}
              onChange={(e) => setEditSessionName(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">Start Date</label>
              <input
                type="date"
                required
                value={editSessionStart}
                onChange={(e) => setEditSessionStart(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold block">End Date</label>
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
            <SecondaryButton type="button" onClick={() => setEditSessionTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={submitting || !isEditSessionDirty}>
              {submitting ? "Saving..." : "Save Session"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Delete Academic Session Confirmation */}
      <ModalDialog
        open={Boolean(deleteSessionTarget)}
        onClose={() => setDeleteSessionTarget(null)}
        title="Delete Academic Session"
        subtitle={deleteSessionTarget?.name}
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            Remove academic session <strong>{deleteSessionTarget?.name}</strong>? Sessions referenced
            by student enrollments, subjects, teacher assignments, results, report cards, or billing
            cannot be deleted.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setDeleteSessionTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="button"
              disabled={submitting}
              onClick={() => void handleDeleteSession()}
            >
              {submitting ? "Deleting..." : "Delete Session"}
            </PrimaryButton>
          </div>
        </div>
      </ModalDialog>

      {/* Add Academic Term Modal */}
      <ModalDialog
        open={Boolean(addTermSession)}
        onClose={() => setAddTermSession(null)}
        title="Add Academic Term"
        subtitle={addTermSession ? `Session: ${addTermSession.name}` : undefined}
      >
        <form onSubmit={handleAddTerm} className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Term Name</label>
            <input
              type="text"
              required
              value={newTermName}
              onChange={(e) => setNewTermName(e.target.value)}
              placeholder="e.g. Second Term"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">Start Date</label>
              <input
                type="date"
                required
                value={newTermStart}
                onChange={(e) => setNewTermStart(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold block">End Date</label>
              <input
                type="date"
                required
                value={newTermEnd}
                onChange={(e) => setNewTermEnd(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 font-semibold">
            <input
              type="checkbox"
              checked={newTermPromo}
              onChange={(e) => setNewTermPromo(e.target.checked)}
            />
            <span>Promotion / Final Term</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setAddTermSession(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={submitting || !newTermName.trim() || !newTermStart || !newTermEnd}
            >
              {submitting ? "Adding..." : "Add Term"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Edit Academic Term Modal */}
      <ModalDialog
        open={Boolean(editTermTarget)}
        onClose={() => setEditTermTarget(null)}
        title="Edit Academic Term"
        subtitle={editTermTarget?.name}
      >
        <form onSubmit={handleUpdateTerm} className="space-y-3.5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">Term Name</label>
              <input
                type="text"
                required
                value={editTermName}
                onChange={(e) => setEditTermName(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold block">Sequence #</label>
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">Start Date</label>
              <input
                type="date"
                required
                value={editTermStart}
                onChange={(e) => setEditTermStart(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold block">End Date</label>
              <input
                type="date"
                required
                value={editTermEnd}
                onChange={(e) => setEditTermEnd(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
          </div>
          <label className="flex items-center gap-2 font-semibold">
            <input
              type="checkbox"
              checked={editTermPromo}
              onChange={(e) => setEditTermPromo(e.target.checked)}
            />
            <span>Promotion / Final Term</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditTermTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={submitting || !isEditTermDirty}>
              {submitting ? "Saving..." : "Save Term"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      <SessionReadinessWarningModal
        prompt={sessionReadinessPrompt}
        busy={submitting}
        onClose={() => setSessionReadinessPrompt(null)}
      />

      <ModalDialog
        open={Boolean(deleteStudentTarget)}
        onClose={() => setDeleteStudentTarget(null)}
        title="Delete Student"
        subtitle={
          deleteStudentTarget
            ? `${deleteStudentTarget.fullName} · ${deleteStudentTarget.admissionNumber}`
            : undefined
        }
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            Permanently delete <strong>{deleteStudentTarget?.fullName}</strong>? Students with
            recorded scores, billing charges, promotions, or report cards cannot be deleted—use{" "}
            <strong>Suspend</strong> or <strong>Withdraw</strong> instead.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setDeleteStudentTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="button"
              disabled={submitting}
              onClick={() => void handleDeleteStudent()}
            >
              {submitting ? "Deleting..." : "Delete Student"}
            </PrimaryButton>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog
        open={Boolean(selectedOwnerStudentResult)}
        onClose={() => setSelectedOwnerStudentResult(null)}
        title={
          selectedOwnerStudentResult
            ? `${selectedOwnerStudentResult.fullName} (${selectedOwnerStudentResult.admissionNumber})`
            : "Student Result"
        }
        subtitle={
          selectedOwnerStudentResult
            ? `${selectedOwnerStudentResult.schoolClass.name}${
                selectedOwnerStudentResult.classArm
                  ? ` (${selectedOwnerStudentResult.classArm.name})`
                  : ""
              } · ${studentOverview?.session?.name ?? ""} · ${
                (studentOverview?.availableTerms ?? [])
                  .filter((t) => selectedResultTermIds.includes(t.id))
                  .map((t) => t.name)
                  .join(" + ") || "Selected Term"
              }`
            : undefined
        }
      >
        {selectedOwnerStudentResult && (() => {
          const activeTerms = (studentOverview?.availableTerms ?? []).filter((t) =>
            selectedResultTermIds.includes(t.id),
          );
          const isSingleTerm = activeTerms.length === 1;
          const singleTermComps = isSingleTerm
            ? Array.from(
                new Map(
                  selectedOwnerStudentResult.subjects.flatMap((sub) =>
                    (sub.termScores[0]?.components ?? []).map((c) => [c.code, c]),
                  ),
                ).values(),
              )
            : [];
          return (
            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-3 gap-3 p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Class Position
                  </p>
                  <p className="text-sm font-bold font-mono-tabular mt-0.5">
                    {selectedOwnerStudentResult.classPosition ?? "—"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Overall Average
                  </p>
                  <p className="text-sm font-bold font-mono-tabular mt-0.5">
                    {selectedOwnerStudentResult.overallAverage !== null
                      ? `${selectedOwnerStudentResult.overallAverage.toFixed(1)}%`
                      : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                    Overall Grade
                  </p>
                  <p className="text-sm font-bold mt-0.5">
                    {selectedOwnerStudentResult.overallGrade ?? "—"}
                  </p>
                </div>
              </div>

              <div className="max-h-[55vh] overflow-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
                <table className="w-full text-left border-collapse">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="px-3.5 py-2.5">Subject</th>
                      {isSingleTerm ? (
                        <>
                          {singleTermComps.map((c) => (
                            <th key={c.code} className="px-2.5 py-2.5 text-right font-mono-tabular">
                              {c.code} ({c.maxScore})
                            </th>
                          ))}
                          <th className="px-3 py-2.5 text-right">Total</th>
                        </>
                      ) : (
                        <>
                          {activeTerms.map((t) => (
                            <th key={t.id} className="px-3 py-2.5 text-right whitespace-nowrap">
                              {t.name}
                            </th>
                          ))}
                          <th className="px-3 py-2.5 text-right">Combined</th>
                        </>
                      )}
                      <th className="px-3 py-2.5">Grade</th>
                      <th className="px-3 py-2.5 text-right">Pos</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {selectedOwnerStudentResult.subjects.map((sub) => {
                      const singleEntry = isSingleTerm ? sub.termScores[0] : null;
                      return (
                        <tr key={sub.classSubjectId} className="hover:bg-[var(--bg-surface-container)]/35">
                          <td className="px-3.5 py-2.5 font-semibold whitespace-nowrap">
                            {sub.subjectName}
                          </td>
                          {isSingleTerm ? (
                            <>
                              {singleTermComps.map((comp) => {
                                const found = singleEntry?.components.find(
                                  (c) => c.code === comp.code,
                                );
                                return (
                                  <td
                                    key={comp.code}
                                    className="px-2.5 py-2.5 text-right font-mono-tabular"
                                  >
                                    {found?.entryStatus === "SCORED" && found.score !== null
                                      ? found.score
                                      : found?.entryStatus ?? "—"}
                                  </td>
                                );
                              })}
                              <td className="px-3 py-2.5 text-right font-mono-tabular font-semibold">
                                {singleEntry?.totalScore !== null &&
                                singleEntry?.totalScore !== undefined
                                  ? singleEntry.totalScore
                                  : "—"}
                              </td>
                            </>
                          ) : (
                            <>
                              {activeTerms.map((term) => {
                                const te = sub.termScores.find((x) => x.termId === term.id);
                                return (
                                  <td
                                    key={term.id}
                                    className="px-3 py-2.5 text-right font-mono-tabular"
                                  >
                                    {te?.percentage !== null && te?.percentage !== undefined
                                      ? `${te.percentage.toFixed(1)}%`
                                      : "—"}
                                  </td>
                                );
                              })}
                              <td className="px-3 py-2.5 text-right font-mono-tabular font-bold">
                                {sub.combinedPercentage !== null
                                  ? `${sub.combinedPercentage.toFixed(1)}%`
                                  : "—"}
                              </td>
                            </>
                          )}
                          <td className="px-3 py-2.5 font-semibold">
                            {sub.combinedGradeLabel ?? "—"}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono-tabular text-[var(--text-muted)]">
                            {sub.subjectPosition ?? "—"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {selectedResultTermIds.length > 0 ? (
                  <PrimaryButton
                    type="button"
                    disabled={downloadingPdfId === selectedOwnerStudentResult.enrollmentId}
                    onClick={() => void handleDownloadStudentCustomPdf(selectedOwnerStudentResult)}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {downloadingPdfId === selectedOwnerStudentResult.enrollmentId
                        ? "Preparing PDF..."
                        : "Download PDF"}
                    </span>
                  </PrimaryButton>
                ) : (
                  <span />
                )}
                <SecondaryButton
                  type="button"
                  onClick={() => setSelectedOwnerStudentResult(null)}
                >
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
