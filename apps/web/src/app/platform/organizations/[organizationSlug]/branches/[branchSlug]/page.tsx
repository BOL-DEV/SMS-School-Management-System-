"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  BRANCH_ADMIN_PERMISSION_DEFINITIONS,
  type AuthAccountDto,
} from "@bolxolve/contracts";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  GraduationCap,
  KeyRound,
  Pencil,
  Plus,
  Save,
  School,
  Settings,
  ShieldCheck,
  UserCheck,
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
} from "@/components/ui/permission-selector";
import { useFeedback } from "@/components/ui/toast";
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
import { resolveDefaultTermStartDate } from "@/lib/academic-calendar";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import { BranchReportTemplateStudio } from "@/components/reports/branch-template-studio";
import type {
  OrganizationBranchControlDetail,
} from "@/lib/platform-types";

type BranchSection =
  | "overview"
  | "profile"
  | "administrators"
  | "teachers"
  | "students"
  | "classes"
  | "academics"
  | "results"
  | "settings"
  | "activity";

export default function PlatformBranchDetailPage() {
  const router = useRouter();
  const params = useParams<{ organizationSlug: string; branchSlug: string }>();
  const organizationSlug = params?.organizationSlug ?? "";
  const branchSlug = params?.branchSlug ?? "";

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [detail, setDetail] = useState<OrganizationBranchControlDetail | null>(null);
  const [activeSection, setActiveSection] = useState<BranchSection>("overview");
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  // Branch Profile edit
  const [branchName, setBranchName] = useState("");
  const [branchCode, setBranchCode] = useState("");
  const [branchAddress, setBranchAddress] = useState("");
  const [branchPhone, setBranchPhone] = useState("");
  const [branchStatus, setBranchStatus] = useState<"ACTIVE" | "SUSPENDED">("ACTIVE");
  const [confirmSuspendOpen, setConfirmSuspendOpen] = useState(false);

  // Create Branch Administrator modal
  const [createAdminOpen, setCreateAdminOpen] = useState(false);
  const [newAdminName, setNewAdminName] = useState("");
  const [newAdminUsername, setNewAdminUsername] = useState("");
  const [newAdminUsernameValid, setNewAdminUsernameValid] = useState(true);
  const [newAdminRoleName, setNewAdminRoleName] = useState("");
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminPassword, setNewAdminPassword] = useState("");
  const [newAdminPermKeys, setNewAdminPermKeys] = useState<string[]>([]);

  // Edit Branch Administrator modal
  const [editAdminTarget, setEditAdminTarget] = useState<{
    id: string;
    username: string;
  } | null>(null);
  const [editAdminFullName, setEditAdminFullName] = useState("");
  const [editAdminRoleName, setEditAdminRoleName] = useState("");
  const [editAdminEmail, setEditAdminEmail] = useState("");
  const [editAdminPermKeys, setEditAdminPermKeys] = useState<string[]>([]);

  // Create Teacher modal
  const [createTeacherOpen, setCreateTeacherOpen] = useState(false);
  const [newTeacherName, setNewTeacherName] = useState("");
  const [newTeacherUsername, setNewTeacherUsername] = useState("");
  const [newTeacherUsernameValid, setNewTeacherUsernameValid] = useState(true);
  const [newTeacherEmail, setNewTeacherEmail] = useState("");
  const [newTeacherPassword, setNewTeacherPassword] = useState("");

  // Assign Teacher to Class / Subject modals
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

  // Class-first Subject modal (no manual code input; server generates code)
  const [addSubjectOpen, setAddSubjectOpen] = useState(false);
  const [newSubjectName, setNewSubjectName] = useState("");
  const [newSubjectDesc, setNewSubjectDesc] = useState("");
  const [subjectSessionId, setSubjectSessionId] = useState("");
  const [selectedSubjectClassIds, setSelectedSubjectClassIds] = useState<string[]>([]);

  // Register Student modal (+ optional initial enrollment & portal)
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

  // Existing student portal provisioning modal
  const [provisionPortalStudent, setProvisionPortalStudent] = useState<{
    id: string;
    fullName: string;
    admissionNumber: string;
  } | null>(null);
  const [provisionPortalUsername, setProvisionPortalUsername] = useState("");
  const [provisionPortalUsernameValid, setProvisionPortalUsernameValid] = useState(true);
  const [provisionPortalPwd, setProvisionPortalPwd] = useState("");
  const [reassignStudentTarget, setReassignStudentTarget] = useState<{
    enrollmentId: string;
    fullName: string;
    admissionNumber: string;
    currentClassId: string | null;
    currentClassName: string;
  } | null>(null);
  const [reassignStudentClassId, setReassignStudentClassId] = useState("");

  // Create Class modal
  const [createClassOpen, setCreateClassOpen] = useState(false);
  const [newClassName, setNewClassName] = useState("");
  const [newClassIsGraduating, setNewClassIsGraduating] = useState(false);
  const [newClassAllowNextPromotion, setNewClassAllowNextPromotion] = useState(false);
  const [newClassDefaultNextClassId, setNewClassDefaultNextClassId] = useState("");

  // Create Session & Term modals
  const [createSessionOpen, setCreateSessionOpen] = useState(false);
  const [newSessionName, setNewSessionName] = useState("");
  const [newSessionStart, setNewSessionStart] = useState("");
  const [newSessionEnd, setNewSessionEnd] = useState("");
  const [newSessionActivate, setNewSessionActivate] = useState(true);
  const [addTermSession, setAddTermSession] = useState<{ id: string; name: string } | null>(null);
  const [newTermName, setNewTermName] = useState("");
  const [newTermStart, setNewTermStart] = useState("");
  const [newTermEnd, setNewTermEnd] = useState("");
  const [newTermPromo, setNewTermPromo] = useState(false);

  // Edit Session & Edit Term modals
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
  const [deleteSessionTarget, setDeleteSessionTarget] = useState<{
    id: string;
    name: string;
    termCount: number;
  } | null>(null);
  const [sessionReadinessPrompt, setSessionReadinessPrompt] =
    useState<SessionReadinessPromptState | null>(null);

  const [actionBusy, setActionBusy] = useState(false);
  const [editAdminInitial, setEditAdminInitial] = useState<{
    fullName: string;
    roleName: string;
    email: string;
    permKeysKey: string;
  } | null>(null);

  // Branch Workflow Settings
  const [resultEntryMode, setResultEntryMode] = useState<"CLASS_TEACHER" | "SUBJECT_TEACHER">(
    "SUBJECT_TEACHER",
  );
  const [approvalMode, setApprovalMode] = useState<"DIRECT_PUBLISH" | "REQUIRES_APPROVAL">(
    "REQUIRES_APPROVAL",
  );
  const [cumulativeVisibilityMode, setCumulativeVisibilityMode] = useState<
    "AFTER_EACH_TERM_PUBLICATION" | "MANUAL_RELEASE" | "ANNUAL_ONLY"
  >("AFTER_EACH_TERM_PUBLICATION");
  const [annualResultMode, setAnnualResultMode] = useState<"REQUIRED" | "OPTIONAL">("REQUIRED");

  // Password Reset modal
  const [resetTarget, setResetTarget] = useState<{
    id: string;
    fullName: string;
    username: string;
  } | null>(null);
  const [resetTempPassword, setResetTempPassword] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const sec = new URLSearchParams(window.location.search).get("section");
    if (
      sec === "overview" ||
      sec === "profile" ||
      sec === "administrators" ||
      sec === "teachers" ||
      sec === "students" ||
      sec === "classes" ||
      sec === "academics" ||
      sec === "results" ||
      sec === "settings" ||
      sec === "activity"
    ) {
      setActiveSection(sec);
    }
  }, []);

  const loadDetail = useCallback(async () => {
    if (!organizationSlug || !branchSlug) return;
    const res = await apiFetch<OrganizationBranchControlDetail>(
      `/api/v1/organizations/${encodeURIComponent(organizationSlug)}/branches/${encodeURIComponent(branchSlug)}/detail`,
    );

    setDetail(res);
    setBranchName(res.branch.name);
    setBranchCode(res.branch.code);
    setBranchAddress(res.branch.address ?? "");
    setBranchPhone(res.branch.phoneNumber ?? "");
    setBranchStatus(res.branch.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE");

    if (res.academicSessions.length > 0) {
      const activeSes =
        res.academicSessions.find((s) => s.status === "ACTIVE") ?? res.academicSessions[0];
      setNewStudentSessionId((prev) => prev || activeSes.id);
      setAssignClassSessionId((prev) => prev || activeSes.id);
      setAssignSubSessionId((prev) => prev || activeSes.id);
      setSubjectSessionId((prev) => prev || activeSes.id);
    }
    if (res.schoolClasses.length > 0) {
      setNewStudentClassId((prev) => prev || res.schoolClasses[0].id);
      setAssignClassId((prev) => prev || res.schoolClasses[0].id);
      setAssignSubClassId((prev) => prev || res.schoolClasses[0].id);
    }
    if (res.subjects && res.subjects.length > 0) {
      setAssignSubSubjectId((prev) => prev || res.subjects[0].id);
    }

    if (res.branch.branchSettings) {
      setResultEntryMode(
        res.branch.branchSettings.resultEntryMode as "CLASS_TEACHER" | "SUBJECT_TEACHER",
      );
      setApprovalMode(
        res.branch.branchSettings.approvalMode as "DIRECT_PUBLISH" | "REQUIRES_APPROVAL",
      );
      setCumulativeVisibilityMode(
        res.branch.branchSettings.cumulativeVisibilityMode as
          | "AFTER_EACH_TERM_PUBLICATION"
          | "MANUAL_RELEASE"
          | "ANNUAL_ONLY",
      );
      setAnnualResultMode(res.branch.branchSettings.annualResultMode as "REQUIRED" | "OPTIONAL");
    }
  }, [organizationSlug, branchSlug]);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        if (res.account.scopeType !== "PLATFORM") {
          router.replace(routePathForAccount(res.account));
          return;
        }
        setAccount(res.account);
        await loadDetail();
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(err instanceof ApiClientError ? err.message : "Failed to load branch detail");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadDetail, router]);

  const executeSaveProfile = async () => {
    if (!detail) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/branches/${detail.branch.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: branchName,
          code: branchCode.toUpperCase(),
          address: branchAddress || null,
          phoneNumber: branchPhone || null,
          status: branchStatus,
        }),
      });
      setNotice("Branch profile and lifecycle status updated.");
      setConfirmSuspendOpen(false);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update branch profile");
    }
  };

  const handleProfileFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    if (branchStatus !== detail.branch.status && branchStatus === "SUSPENDED") {
      setConfirmSuspendOpen(true);
      return;
    }
    void executeSaveProfile();
  };

  const handleSaveBranchSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/branches/${detail.branch.id}/settings`, {
        method: "PUT",
        body: JSON.stringify({
          resultEntryMode,
          approvalMode,
          cumulativeVisibilityMode,
          annualResultMode,
        }),
      });
      setNotice("Branch academic workflow settings saved.");
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update branch settings");
    }
  };

  const handleToggleAccountStatus = async (
    targetId: string,
    fullName: string,
    currentStatus: string,
  ) => {
    setError(null);
    setNotice(null);
    const nextStatus = currentStatus === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    try {
      await apiFetch(`/api/v1/accounts/${targetId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(`${fullName} access status set to ${nextStatus}.`);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update account access");
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/accounts/${resetTarget.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ password: resetTempPassword }),
      });
      setNotice(`Password reset for ${resetTarget.fullName} (${resetTarget.username}).`);
      setResetTarget(null);
      setResetTempPassword("");
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to reset password");
    }
  };

  const handleCreateAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    if (newAdminPermKeys.length === 0) {
      setError("Select at least one permission for the branch administrator.");
      return;
    }
    setActionBusy(true);
    setError(null);
    setNotice(null);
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
      setNotice(`Created branch administrator ${res.account.fullName} (${res.account.username}).`);
      setCreateAdminOpen(false);
      setNewAdminName("");
      setNewAdminUsername("");
      setNewAdminRoleName("");
      setNewAdminEmail("");
      setNewAdminPassword("");
      setNewAdminPermKeys([]);
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create branch administrator",
      );
    } finally {
      setActionBusy(false);
    }
  };

  const openEditBranchAdmin = (acc: OrganizationBranchControlDetail["branchAccounts"][number]) => {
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
    if (!editAdminTarget) return;
    if (editAdminPermKeys.length === 0) {
      setError("Select at least one permission.");
      return;
    }
    setActionBusy(true);
    setError(null);
    setNotice(null);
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
      setNotice(`Updated branch administrator ${editAdminFullName.trim()} (${editAdminTarget.username}).`);
      setEditAdminTarget(null);
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to update branch administrator",
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleCreateTeacher = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ account: { username: string; fullName: string } }>(
        "/api/v1/teachers",
        {
          method: "POST",
          body: JSON.stringify({
            branchId: detail.branch.id,
            fullName: newTeacherName,
            ...(newTeacherUsername.trim() ? { username: newTeacherUsername.trim() } : {}),
            ...(newTeacherEmail.trim() ? { email: newTeacherEmail.trim() } : {}),
            password: newTeacherPassword,
            roleNames: ["Class Teacher", "Subject Teacher"],
          }),
        },
      );
      setNotice(`Created teacher ${res.account.fullName} (${res.account.username}).`);
      setCreateTeacherOpen(false);
      setNewTeacherName("");
      setNewTeacherUsername("");
      setNewTeacherEmail("");
      setNewTeacherPassword("");
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create teacher");
    } finally {
      setActionBusy(false);
    }
  };

  const handleEndClassAssignment = async (assignmentId: string, label: string) => {
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/teachers/class-assignments/${assignmentId}/end`, {
        method: "POST",
        body: JSON.stringify({ effectiveTo: new Date().toISOString().slice(0, 10) }),
      });
      setNotice(`Ended Class Teacher assignment for ${label}.`);
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to end class teacher assignment",
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleEndSubjectAssignment = async (assignmentId: string, label: string) => {
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/teachers/teaching-assignments/${assignmentId}/end`, {
        method: "POST",
        body: JSON.stringify({ effectiveTo: new Date().toISOString().slice(0, 10) }),
      });
      setNotice(`Ended subject teaching assignment for ${label}.`);
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to end subject teaching assignment",
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleAssignClass = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !assignClassTarget || !assignClassSessionId || !assignClassId) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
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
      setNotice(`Assigned ${assignClassTarget.fullName} as Class Teacher.`);
      setAssignClassTarget(null);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to assign teacher to class");
    } finally {
      setActionBusy(false);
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
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const targetClass = detail.schoolClasses.find((c) => c.id === assignSubClassId);
      let classSubjectId =
        targetClass?.classSubjects.find(
          (cs) =>
            cs.subject.id === assignSubSubjectId &&
            cs.academicSession.id === assignSubSessionId,
        )?.id ?? null;

      if (!classSubjectId) {
        const linked = await apiFetch<{ classSubject: { id: string } }>(
          "/api/v1/academics/class-subjects",
          {
            method: "POST",
            body: JSON.stringify({
              branchId: detail.branch.id,
              schoolClassId: assignSubClassId,
              subjectId: assignSubSubjectId,
              academicSessionId: assignSubSessionId,
            }),
          },
        );
        classSubjectId = linked.classSubject.id;
      }

      await apiFetch("/api/v1/teachers/teaching-assignments", {
        method: "POST",
        body: JSON.stringify({
          branchId: detail.branch.id,
          teacherProfileId: assignSubjectTarget.teacherProfileId,
          classSubjectId,
          effectiveFrom: assignSubDate,
        }),
      });
      setNotice(`Assigned subject teaching to ${assignSubjectTarget.fullName}.`);
      setAssignSubjectTarget(null);
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to assign teacher to subject",
      );
    } finally {
      setActionBusy(false);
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
    setActionBusy(true);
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
          branchId: detail.branch.id,
          subjectName: newSubjectName.trim(),
          ...(newSubjectDesc.trim() ? { description: newSubjectDesc.trim() } : {}),
          academicSessionId: subjectSessionId,
          schoolClassIds: selectedSubjectClassIds,
        }),
      });
      const classWord = res.createdOfferings.length === 1 ? "class" : "classes";
      setNotice(
        res.skippedCount > 0
          ? `Added ${res.subject.name} to ${res.createdOfferings.length} ${classWord} (${res.skippedCount} already assigned).`
          : `Added ${res.subject.name} to ${res.createdOfferings.length} ${classWord}.`,
      );
      setAddSubjectOpen(false);
      setNewSubjectName("");
      setNewSubjectDesc("");
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to add subject");
    } finally {
      setActionBusy(false);
    }
  };

  const handleRemoveClassSubject = async (
    classSubjectId: string,
    subjectName: string,
    className: string,
  ) => {
    if (!detail) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/academics/class-subjects/${encodeURIComponent(classSubjectId)}?branchId=${encodeURIComponent(detail.branch.id)}`,
        { method: "DELETE" },
      );
      setNotice(`Removed ${subjectName} from ${className}.`);
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : `Failed to remove ${subjectName} from ${className}`,
      );
    } finally {
      setActionBusy(false);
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
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save class order");
      throw err;
    }
  };

  const handleDeleteClass = async (cls: { id: string; name: string }) => {
    if (!detail) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/academics/classes/${encodeURIComponent(cls.id)}?branchId=${encodeURIComponent(detail.branch.id)}`,
        { method: "DELETE" },
      );
      setNotice(`Deleted class ${cls.name}.`);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : `Failed to delete class ${cls.name}`);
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
      setNotice(`Updated subject to ${name}.`);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update subject");
      throw err;
    }
  };

  const handleCreateStudent = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        student: { id: string; firstName: string; lastName: string; admissionNumber: string };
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

      setNotice(
        `Registered student ${res.student.lastName} ${res.student.firstName} (${res.student.admissionNumber})${portalUsername ? ` with portal ${portalUsername}` : ""}.`,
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
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to register student");
    } finally {
      setActionBusy(false);
    }
  };

  const handleProvisionPortal = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !provisionPortalStudent) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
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
      setNotice(
        `Provisioned portal login (${res.account.username}) for ${provisionPortalStudent.fullName}.`,
      );
      setProvisionPortalStudent(null);
      setProvisionPortalUsername("");
      setProvisionPortalPwd("");
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to provision student portal account",
      );
    } finally {
      setActionBusy(false);
    }
  };

  const handleReassignStudentClass = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !reassignStudentTarget || !reassignStudentClassId) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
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
      setNotice(`Reassigned ${reassignStudentTarget.fullName} to ${nextName}.`);
      setReassignStudentTarget(null);
      setReassignStudentClassId("");
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to reassign student class");
    } finally {
      setActionBusy(false);
    }
  };

  const handleCreateClass = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
    const derivedCode =
      newClassName
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, "")
        .slice(0, 40) || "CLASS";
    try {
      const created = await apiFetch<{ schoolClass: { id: string; name: string; code: string } }>(
        "/api/v1/academics/classes",
        {
          method: "POST",
          body: JSON.stringify({
            branchId: detail.branch.id,
            name: newClassName.trim(),
            code: derivedCode,
            isGraduatingClass: newClassIsGraduating,
            allowNextClassPromotion: newClassIsGraduating ? newClassAllowNextPromotion : false,
            defaultNextClassId:
              !newClassIsGraduating || newClassAllowNextPromotion
                ? newClassDefaultNextClassId || null
                : null,
          }),
        },
      );

      setNotice(`Created class ${created.schoolClass.name}.`);
      setCreateClassOpen(false);
      setNewClassName("");
      setNewClassIsGraduating(false);
      setNewClassAllowNextPromotion(false);
      setNewClassDefaultNextClassId("");
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create class");
    } finally {
      setActionBusy(false);
    }
  };

  const handleCreateSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiFetch<{ session: { id: string; name: string } }>(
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
      setNotice(`Created academic session ${created.session.name}.`);
      setCreateSessionOpen(false);
      setNewSessionName("");
      setNewSessionStart("");
      setNewSessionEnd("");
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create academic session");
    } finally {
      setActionBusy(false);
    }
  };

  const handleUpdateSession = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !editSessionTarget) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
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
      setNotice(`Updated academic session ${res.session.name}.`);
      setEditSessionTarget(null);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update academic session");
    } finally {
      setActionBusy(false);
    }
  };

  const executeCompleteSession = async (sessionId: string, name: string) => {
    if (!detail) return;
    await apiFetch(
      `/api/v1/academics/sessions/${encodeURIComponent(sessionId)}/complete?branchId=${encodeURIComponent(detail.branch.id)}`,
      { method: "POST", body: JSON.stringify({}) },
    );
    setNotice(`Marked academic session ${name} as COMPLETED.`);
    await loadDetail();
  };

  const handleCompleteSession = async (sessionId: string, name: string) => {
    if (!detail) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const readiness = await fetchSessionCompletionReadiness(sessionId, detail.branch.id);
      if (readiness.totalPendingStudents > 0) {
        setActionBusy(false);
        setSessionReadinessPrompt({
          readiness,
          actionTitle: "Complete Session With Pending Promotions?",
          confirmLabel: "Complete Anyway",
          onConfirm: async () => {
            setActionBusy(true);
            try {
              await executeCompleteSession(sessionId, name);
              setSessionReadinessPrompt(null);
            } catch (err) {
              setError(
                err instanceof ApiClientError ? err.message : "Failed to complete session",
              );
            } finally {
              setActionBusy(false);
            }
          },
        });
        return;
      }
      await executeCompleteSession(sessionId, name);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to complete session");
    } finally {
      setActionBusy(false);
    }
  };

  const handleAddTerm = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !addTermSession) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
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
      setNotice(`Added term "${newTermName.trim()}" to ${addTermSession.name}.`);
      setAddTermSession(null);
      setNewTermName("");
      setNewTermStart("");
      setNewTermEnd("");
      setNewTermPromo(false);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to add academic term");
    } finally {
      setActionBusy(false);
    }
  };

  const handleActivateSession = async (sessionId: string, name: string) => {
    if (!detail) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/academics/sessions/${sessionId}/activate?branchId=${encodeURIComponent(detail.branch.id)}`,
        { method: "POST", body: JSON.stringify({ completePreviousActive: false }) },
      );
      setNotice(`Activated academic session ${name}.`);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to activate session");
    }
  };

  const handleUpdateTerm = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !editTermTarget) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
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
      setNotice(`Updated term ${res.term.name}.`);
      setEditTermTarget(null);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update term");
    } finally {
      setActionBusy(false);
    }
  };

  const handleDeleteSession = async () => {
    if (!detail || !deleteSessionTarget) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/academics/sessions/${encodeURIComponent(deleteSessionTarget.id)}?branchId=${encodeURIComponent(detail.branch.id)}`,
        { method: "DELETE" },
      );
      setNotice(`Deleted academic session ${deleteSessionTarget.name}.`);
      setDeleteSessionTarget(null);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to delete academic session");
    } finally {
      setActionBusy(false);
    }
  };

  const handleActivateTerm = async (termId: string, name: string) => {
    if (!detail) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/academics/terms/${termId}/activate?branchId=${encodeURIComponent(detail.branch.id)}`,
        { method: "POST", body: JSON.stringify({}) },
      );
      setNotice(`Activated academic term ${name}.`);
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to activate term");
    }
  };

  const adminAccounts =
    detail?.branchAccounts.filter((a) => !a.teacherProfile && !a.studentPortalAccount) ?? [];

  const adminsPagination = usePagination(adminAccounts, 10);
  const teachersPagination = usePagination(detail?.teachers ?? [], 10);
  const studentsPagination = usePagination(detail?.students ?? [], 10);
  const activityPagination = usePagination(detail?.branchActivity ?? [], 15);

  const isSubjectTeacherMode =
    (detail?.branch.branchSettings?.resultEntryMode ?? resultEntryMode) === "SUBJECT_TEACHER";

  const orgName = detail?.branch.organization?.name ?? organizationSlug;

  return (
    <AppShell activeNav="platform-orgs" account={account}>
      <PageHeader
        title={detail?.branch.name ?? "Branch Workspace"}
        subtitle={
          detail
            ? `${orgName} · ${detail.branch.code} · ${detail.branch.slug}`
            : "Loading branch management workspace..."
        }
        meta={
          detail ? (
            <StatusBadge status={detail.branch.status} dot>
              {detail.branch.status}
            </StatusBadge>
          ) : undefined
        }
        actions={
          <Link href={`/platform/organizations/${organizationSlug}?tab=branches`}>
            <SecondaryButton type="button">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to {orgName}</span>
            </SecondaryButton>
          </Link>
        }
      />

      {/* Required 10 Branch Detail Sections */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-subtle)] pb-3">
        {(
          [
            { id: "overview", label: "Branch Overview" },
            { id: "profile", label: "Branch Profile" },
            { id: "administrators", label: `Branch Administrators (${adminAccounts.length})` },
            { id: "teachers", label: `Teachers (${detail?.teachers.length ?? 0})` },
            { id: "students", label: `Students (${detail?.students.length ?? 0})` },
            { id: "classes", label: `Classes (${detail?.schoolClasses.length ?? 0})` },
            { id: "academics", label: "Academic Sessions & Terms" },
            { id: "results", label: "Result Management Overview" },
            { id: "settings", label: "Branch Settings" },
            { id: "activity", label: "Branch Activity" },
          ] as const
        ).map((sec) => (
          <button
            key={sec.id}
            type="button"
            onClick={() => setActiveSection(sec.id)}
            className={`px-3 py-1.5 rounded-[var(--radius-md)] text-xs font-semibold transition-colors ${
              activeSection === sec.id
                ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
                : "bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {sec.label}
          </button>
        ))}
      </div>

      {loading ? (
        <InlineLoadingState label="Loading branch detail..." />
      ) : !detail ? (
        <EmptyState
          icon={<School className="w-5 h-5" />}
          title="Branch not found"
          description="Return to the organization workspace to select a valid campus branch."
        />
      ) : (
        <>
          {/* 1. BRANCH OVERVIEW */}
          {activeSection === "overview" && (
            <div className="space-y-6">
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiCard
                  label="Registered Students"
                  value={detail.branch._count.students}
                  subtext={`${detail.students.filter((s) => s.portalAccount).length} with portal accounts`}
                  icon={<GraduationCap className="w-4 h-4" />}
                  tone="info"
                />
                <KpiCard
                  label="Teachers"
                  value={detail.branch._count.teacherProfiles}
                  subtext={`${adminAccounts.length} branch admin account(s)`}
                  icon={<UserCheck className="w-4 h-4" />}
                />
                <KpiCard
                  label="Classes"
                  value={detail.schoolClasses.length}
                  subtext={`${detail.academicSessions.length} academic session(s)`}
                  icon={<BookOpen className="w-4 h-4" />}
                />
                <KpiCard
                  label="Student Portal"
                  value={detail.branch.studentPortalSettings?.portalEnabled ? "OPEN" : "CLOSED"}
                  subtext={
                    detail.branch.branchSettings
                      ? `${detail.branch.branchSettings.resultEntryMode} · ${detail.branch.branchSettings.approvalMode}`
                      : "Default policy"
                  }
                  icon={<Settings className="w-4 h-4" />}
                  tone={detail.branch.studentPortalSettings?.portalEnabled ? "success" : "warning"}
                />
              </section>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <SectionCard
                  title="Branch Summary"
                  description="Core operational policies and location context."
                >
                  <div className="space-y-2.5 text-xs">
                    <div className="flex justify-between py-1 border-b border-[var(--border-subtle)]">
                      <span className="text-[var(--text-muted)]">Parent Organization</span>
                      <Link
                        href={`/platform/organizations/${organizationSlug}`}
                        className="font-semibold hover:underline"
                      >
                        {orgName}
                      </Link>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[var(--border-subtle)]">
                      <span className="text-[var(--text-muted)]">Location / Address</span>
                      <span>{detail.branch.address ?? "Not specified"}</span>
                    </div>
                    <div className="flex justify-between py-1 border-b border-[var(--border-subtle)]">
                      <span className="text-[var(--text-muted)]">Contact Phone</span>
                      <span className="font-mono-tabular">
                        {detail.branch.phoneNumber ?? "Not specified"}
                      </span>
                    </div>
                    <div className="flex justify-between py-1">
                      <span className="text-[var(--text-muted)]">Result Entry Mode</span>
                      <span className="font-mono-tabular font-semibold">
                        {detail.branch.branchSettings?.resultEntryMode ?? "CLASS_TEACHER"}
                      </span>
                    </div>
                  </div>
                </SectionCard>

                <SectionCard
                  title="Latest Branch Activity"
                  description="Recent audited actions inside this branch."
                  noPadding
                  actions={
                    <SecondaryButton
                      type="button"
                      onClick={() => setActiveSection("activity")}
                      className="py-1 px-2.5 text-xs"
                    >
                      View All
                    </SecondaryButton>
                  }
                >
                  {detail.branchActivity.length === 0 ? (
                    <div className="p-5 text-xs text-[var(--text-muted)]">
                      No activity events recorded yet for this branch.
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border-subtle)]">
                      {detail.branchActivity.slice(0, 5).map((ev) => (
                        <div key={ev.id} className="px-5 py-3 text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <StatusBadge>{ev.action}</StatusBadge>
                            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                              {new Date(ev.occurredAt).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-[var(--text-muted)]">{ev.summary}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </SectionCard>
              </div>
            </div>
          )}

          {/* 2. BRANCH PROFILE */}
          {activeSection === "profile" && (
            <SectionCard
              title="Branch Profile & Access Lifecycle"
              description="Edit branch metadata or suspend/reactivate branch access."
              className="max-w-2xl"
            >
              <form onSubmit={handleProfileFormSubmit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Branch Name</label>
                    <input
                      type="text"
                      required
                      value={branchName}
                      onChange={(e) => setBranchName(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Branch Code</label>
                    <input
                      type="text"
                      required
                      value={branchCode}
                      onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Location / Address</label>
                    <input
                      type="text"
                      value={branchAddress}
                      onChange={(e) => setBranchAddress(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Contact Phone</label>
                    <input
                      type="text"
                      value={branchPhone}
                      onChange={(e) => setBranchPhone(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Branch Status</label>
                  <select
                    value={branchStatus}
                    onChange={(e) => setBranchStatus(e.target.value as "ACTIVE" | "SUSPENDED")}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    <option value="ACTIVE">ACTIVE — Normal branch access</option>
                    <option value="SUSPENDED">SUSPENDED — Lock branch access &amp; revoke sessions</option>
                  </select>
                </div>
                <PrimaryButton
                  type="submit"
                  disabled={
                    branchName.trim() === detail.branch.name.trim() &&
                    branchCode.trim().toUpperCase() === detail.branch.code.trim().toUpperCase() &&
                    branchAddress.trim() === (detail.branch.address ?? "").trim() &&
                    branchPhone.trim() === (detail.branch.phoneNumber ?? "").trim() &&
                    branchStatus === (detail.branch.status === "SUSPENDED" ? "SUSPENDED" : "ACTIVE")
                  }
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Branch Profile</span>
                </PrimaryButton>
              </form>
            </SectionCard>
          )}

          {/* 3. BRANCH ADMINISTRATORS */}
          {activeSection === "administrators" && (
            <SectionCard
              title={`Branch Administrators & Staff (${adminAccounts.length})`}
              description="Branch Heads and non-teaching administrative accounts scoped to this branch."
              noPadding
              actions={
                <PrimaryButton
                  type="button"
                  onClick={() => setCreateAdminOpen(true)}
                  className="py-1.5 px-3 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Administrator</span>
                </PrimaryButton>
              }
            >
              {adminAccounts.length === 0 ? (
                <EmptyState
                  icon={<ShieldCheck className="w-5 h-5" />}
                  title="No branch administrators found"
                  description="Branch Heads and administrative staff appear here once provisioned."
                />
              ) : (
                <>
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
                              <SecondaryButton
                                type="button"
                                onClick={() => openEditBranchAdmin(acc)}
                                className="py-1 px-2 text-[11px]"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </SecondaryButton>
                              <SecondaryButton
                                type="button"
                                onClick={() =>
                                  void handleToggleAccountStatus(acc.id, acc.fullName, acc.status)
                                }
                                className="py-1 px-2 text-[11px]"
                              >
                                {acc.status === "SUSPENDED" ? "Activate" : "Suspend"}
                              </SecondaryButton>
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
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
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

          {/* 4. TEACHERS */}
          {activeSection === "teachers" && (
            <SectionCard
              title={`Teachers (${detail.teachers.length})`}
              description="Class teacher assignments, subject teaching allocations, and account access controls."
              noPadding
              actions={
                <PrimaryButton
                  type="button"
                  onClick={() => setCreateTeacherOpen(true)}
                  className="py-1.5 px-3 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Teacher</span>
                </PrimaryButton>
              }
            >
              {detail.teachers.length === 0 ? (
                <EmptyState
                  icon={<Users className="w-5 h-5" />}
                  title="No teachers registered"
                  description="Teachers registered inside this branch appear here."
                />
              ) : (
                <>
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
                              {t.employeeNumber ? ` · ${t.employeeNumber}` : ""}
                            </p>
                          </td>
                          <td className="px-4 py-3 hidden sm:table-cell">
                            {t.classTeacherAssignments.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {t.classTeacherAssignments.map((a) => {
                                  const label = `${a.schoolClass.name}${a.classArm ? ` (${a.classArm.name})` : ""}`;
                                  return (
                                    <StatusBadge key={a.id} tone="info">
                                      <span>{label}</span>
                                      <button
                                        type="button"
                                        disabled={actionBusy}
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
                                    </StatusBadge>
                                  );
                                })}
                              </div>
                            ) : (
                              "—"
                            )}
                          </td>
                          {isSubjectTeacherMode && (
                            <td className="px-4 py-3 hidden md:table-cell">
                              {t.teachingAssignments.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {t.teachingAssignments.map((a) => {
                                    const label = `${a.classSubject.schoolClass.name}${a.classArm ? ` (${a.classArm.name})` : ""} · ${a.classSubject.subject.code}`;
                                    return (
                                      <StatusBadge key={a.id}>
                                        <span>{label}</span>
                                        <button
                                          type="button"
                                          disabled={actionBusy}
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
                                      </StatusBadge>
                                    );
                                  })}
                                </div>
                              ) : (
                                "—"
                              )}
                            </td>
                          )}
                          <td className="px-4 py-3">
                            <StatusBadge status={t.account.status} dot>
                              {t.account.status}
                            </StatusBadge>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              <SecondaryButton
                                type="button"
                                onClick={() => {
                                  setAssignClassTarget({
                                    teacherProfileId: t.id,
                                    fullName: t.account.fullName,
                                  });
                                }}
                                className="py-1 px-2 text-[11px]"
                              >
                                Assign Class
                              </SecondaryButton>
                              {isSubjectTeacherMode && (
                                <SecondaryButton
                                  type="button"
                                  onClick={() => {
                                    setAssignSubjectTarget({
                                      teacherProfileId: t.id,
                                      fullName: t.account.fullName,
                                    });
                                  }}
                                  className="py-1 px-2 text-[11px]"
                                >
                                  Assign Subject
                                </SecondaryButton>
                              )}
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
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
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

          {/* 5. STUDENTS */}
          {activeSection === "students" && (
            <SectionCard
              title={`Students (${detail.students.length})`}
              description="Student enrollment & placement overview with portal account controls (private marks remain restricted)."
              noPadding
              actions={
                <PrimaryButton
                  type="button"
                  onClick={() => setCreateStudentOpen(true)}
                  className="py-1.5 px-3 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Register Student</span>
                </PrimaryButton>
              }
            >
              {detail.students.length === 0 ? (
                <EmptyState
                  icon={<GraduationCap className="w-5 h-5" />}
                  title="No students registered"
                  description="Registered students in this branch appear here."
                />
              ) : (
                <>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Admission #</th>
                        <th className="px-4 py-3">Student</th>
                        <th className="px-4 py-3 hidden sm:table-cell">Session &amp; Class</th>
                        <th className="px-4 py-3 hidden md:table-cell">Portal Account</th>
                        <th className="px-5 py-3 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {studentsPagination.paginatedItems.map((st) => {
                        const latest = st.enrollments[0];
                        const placement = latest?.classPlacements[0];
                        const portalAcc = st.portalAccount?.account ?? null;
                        return (
                          <tr key={st.id}>
                            <td className="px-5 py-3 font-mono-tabular font-medium">
                              {st.admissionNumber}
                            </td>
                            <td className="px-4 py-3 font-semibold text-sm">
                              {st.lastName} {st.firstName}
                            </td>
                            <td className="px-4 py-3 text-[var(--text-muted)] hidden sm:table-cell">
                              {latest
                                ? `${latest.academicSession.name} · ${
                                    placement
                                      ? `${placement.schoolClass.name}${
                                          placement.classArm ? ` (${placement.classArm.name})` : ""
                                        }`
                                      : "Unplaced"
                                  }`
                                : "Not enrolled"}
                            </td>
                            <td className="px-4 py-3 hidden md:table-cell">
                              {portalAcc ? (
                                <div className="flex items-center gap-2">
                                  <StatusBadge status={portalAcc.status}>
                                    {portalAcc.status === "ACTIVE" ? "Enabled" : portalAcc.status}
                                  </StatusBadge>
                                  <span className="font-mono-tabular text-[var(--text-muted)]">
                                    {portalAcc.username}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-[var(--text-muted)]">Not provisioned</span>
                              )}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <div className="inline-flex flex-wrap justify-end gap-1.5">
                                {latest && latest.status === "ACTIVE" && (
                                  <SecondaryButton
                                    type="button"
                                    onClick={() => {
                                      setReassignStudentTarget({
                                        enrollmentId: latest.id,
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
                                {portalAcc ? (
                                  <>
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
                                  </>
                                ) : (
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
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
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

          {/* 6. CLASSES (includes direct class-first Subject management) */}
          {activeSection === "classes" && (
            <ClassesSubjectsSection
              titlePrefix="Classes"
              description="Direct named academic classes and the subjects offered under each class."
              emptyDescription="Create direct named classes above for this branch, then add subjects under them."
              schoolClasses={detail.schoolClasses}
              academicSessions={detail.academicSessions}
              onOpenCreateClass={() => setCreateClassOpen(true)}
              onOpenAddSubject={(classId) => openAddSubjectModal(classId)}
              onRemoveClassSubject={(id, subjectName, className) =>
                void handleRemoveClassSubject(id, subjectName, className)
              }
              onUpdateSubject={handleUpdateSubject}
              onDeleteClass={handleDeleteClass}
              onReorderClasses={handleReorderClasses}
            />
          )}

          {/* 7. ACADEMIC SESSIONS & TERMS */}
          {activeSection === "academics" && (
            <SectionCard
              title={`Academic Sessions & Terms (${detail.academicSessions.length})`}
              description="Branch-configured sessions and variable-count academic terms."
              actions={
                <PrimaryButton
                  type="button"
                  onClick={() => {
                    setNewSessionActivate(
                      !detail.academicSessions.some((s) => s.status === "ACTIVE"),
                    );
                    setCreateSessionOpen(true);
                  }}
                  className="py-1.5 px-3 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Session</span>
                </PrimaryButton>
              }
            >
              {detail.academicSessions.length === 0 ? (
                <EmptyState
                  icon={<CalendarDays className="w-5 h-5" />}
                  title="No academic sessions yet"
                  description="Create an academic session above to configure terms for this branch."
                />
              ) : (
                <div className="space-y-4">
                  {detail.academicSessions.map((ses) => (
                    <div
                      key={ses.id}
                      className="p-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-semibold">{ses.name}</h3>
                          <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                            {ses.startDate.slice(0, 10)} → {ses.endDate.slice(0, 10)}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={ses.status} dot>
                            {ses.status}
                          </StatusBadge>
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
                          ) : (
                            ses.status === "DRAFT" && (
                              <SecondaryButton
                                type="button"
                                onClick={() => void handleActivateSession(ses.id, ses.name)}
                                className="py-1 px-2 text-[11px]"
                              >
                                Activate Session
                              </SecondaryButton>
                            )
                          )}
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
                              {t.status !== "COMPLETED" && (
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

          {/* 8. RESULT MANAGEMENT OVERVIEW (Aggregate Workflow Counts Only) */}
          {activeSection === "results" && (
            <SectionCard
              title="Result Management Overview"
              description="Aggregate result-sheet submission, approval, and publication workflow progress. Individual student scores are kept private to authorized branch educators."
              noPadding
            >
              {detail.resultManagementOverview.length === 0 ? (
                <EmptyState
                  icon={<ClipboardCheck className="w-5 h-5" />}
                  title="No result sheets created yet"
                  description="Submission and publication progress counts appear automatically as teachers record term results."
                />
              ) : (
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="px-5 py-3">Academic Session &amp; Term</th>
                      <th className="px-4 py-3">Workflow Status</th>
                      <th className="px-5 py-3 text-right">Result Sheets</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {detail.resultManagementOverview.map((row) => (
                      <tr key={`${row.academicTermId}-${row.status}`}>
                        <td className="px-5 py-3 font-semibold">{row.termLabel}</td>
                        <td className="px-4 py-3">
                          <StatusBadge status={row.status}>{row.status}</StatusBadge>
                        </td>
                        <td className="px-5 py-3 text-right font-mono-tabular font-bold">
                          {row.sheetCount}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </SectionCard>
          )}

          {/* 9. BRANCH SETTINGS */}
          {activeSection === "settings" && (
            <div className="space-y-6">
              <SectionCard
                title="Branch Workflow Settings"
                description="Configure result-entry mode, approval gates, and cumulative/annual rules for this branch."
                className="max-w-2xl"
              >
                <form onSubmit={handleSaveBranchSettings} className="space-y-4 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-semibold block">Result Entry Mode</label>
                      <select
                        value={resultEntryMode}
                        onChange={(e) =>
                          setResultEntryMode(e.target.value as "CLASS_TEACHER" | "SUBJECT_TEACHER")
                        }
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      >
                        <option value="SUBJECT_TEACHER">SUBJECT_TEACHER</option>
                        <option value="CLASS_TEACHER">CLASS_TEACHER</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold block">Approval Mode</label>
                      <select
                        value={approvalMode}
                        onChange={(e) =>
                          setApprovalMode(e.target.value as "DIRECT_PUBLISH" | "REQUIRES_APPROVAL")
                        }
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      >
                        <option value="REQUIRES_APPROVAL">REQUIRES_APPROVAL</option>
                        <option value="DIRECT_PUBLISH">DIRECT_PUBLISH</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-semibold block">Cumulative Visibility Policy</label>
                      <select
                        value={cumulativeVisibilityMode}
                        onChange={(e) =>
                          setCumulativeVisibilityMode(
                            e.target.value as
                              | "AFTER_EACH_TERM_PUBLICATION"
                              | "MANUAL_RELEASE"
                              | "ANNUAL_ONLY",
                          )
                        }
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      >
                        <option value="AFTER_EACH_TERM_PUBLICATION">AFTER_EACH_TERM_PUBLICATION</option>
                        <option value="MANUAL_RELEASE">MANUAL_RELEASE</option>
                        <option value="ANNUAL_ONLY">ANNUAL_ONLY</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="font-semibold block">Annual Result Policy</label>
                      <select
                        value={annualResultMode}
                        onChange={(e) =>
                          setAnnualResultMode(e.target.value as "REQUIRED" | "OPTIONAL")
                        }
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      >
                        <option value="REQUIRED">REQUIRED</option>
                        <option value="OPTIONAL">OPTIONAL</option>
                      </select>
                    </div>
                  </div>

                  <PrimaryButton
                    type="submit"
                    disabled={
                      !detail.branch.branchSettings ||
                      (resultEntryMode === detail.branch.branchSettings.resultEntryMode &&
                        approvalMode === detail.branch.branchSettings.approvalMode &&
                        cumulativeVisibilityMode ===
                          detail.branch.branchSettings.cumulativeVisibilityMode &&
                        annualResultMode === detail.branch.branchSettings.annualResultMode)
                    }
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save Branch Settings</span>
                  </PrimaryButton>
                </form>
              </SectionCard>

              <BranchReportTemplateStudio
                mode="platform"
                branchId={detail.branch.id}
                branchName={detail.branch.name}
                canEdit
              />
            </div>
          )}

          {/* 10. BRANCH ACTIVITY */}
          {activeSection === "activity" && (
            <SectionCard
              title={`Branch Activity (${detail.branchActivity.length})`}
              description="Audited events and result workflow transitions for this branch."
              noPadding
            >
              {detail.branchActivity.length === 0 ? (
                <EmptyState
                  icon={<Activity className="w-5 h-5" />}
                  title="No branch activity yet"
                  description="Branch lifecycle updates, account actions, and result publications appear here."
                />
              ) : (
                <>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Date &amp; Time</th>
                        <th className="px-4 py-3">Action</th>
                        <th className="px-4 py-3">Summary</th>
                        <th className="px-5 py-3 hidden sm:table-cell">Actor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {activityPagination.paginatedItems.map((ev) => (
                        <tr key={ev.id}>
                          <td className="px-5 py-3 font-mono-tabular text-[var(--text-muted)]">
                            {new Date(ev.occurredAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge>{ev.action}</StatusBadge>
                          </td>
                          <td className="px-4 py-3">{ev.summary}</td>
                          <td className="px-5 py-3 hidden sm:table-cell">
                            <span>{ev.actorName}</span>
                            {ev.actorUsername && (
                              <span className="ml-1 font-mono-tabular text-[var(--text-muted)]">
                                {ev.actorUsername}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <TablePagination
                    page={activityPagination.page}
                    pageSize={activityPagination.pageSize}
                    totalItems={activityPagination.totalItems}
                    totalPages={activityPagination.totalPages}
                    startItem={activityPagination.startItem}
                    endItem={activityPagination.endItem}
                    onPageChange={activityPagination.setPage}
                    onPageSizeChange={activityPagination.setPageSize}
                  />
                </>
              )}
            </SectionCard>
          )}
        </>
      )}

      {/* Confirm Branch Suspend / Archive */}
      <ModalDialog
        open={confirmSuspendOpen}
        onClose={() => setConfirmSuspendOpen(false)}
        title={`Confirm ${branchStatus} Transition`}
        subtitle={detail?.branch.name}
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            Changing branch status to <strong>{branchStatus}</strong> revokes active sessions and
            blocks sign-ins for all accounts scoped to this branch while preserving historical
            records.
          </p>
          <div className="flex justify-end gap-2">
            <SecondaryButton type="button" onClick={() => setConfirmSuspendOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="button" onClick={() => void executeSaveProfile()}>
              Confirm {branchStatus}
            </PrimaryButton>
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
              autoComplete="new-password"
              required
              minLength={8}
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
            <PrimaryButton type="submit" disabled={resetTempPassword.length < 8}>
              Reset Password
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Create Branch Administrator Modal */}
      <ModalDialog
        open={createAdminOpen}
        onClose={() => setCreateAdminOpen(false)}
        title="Create Branch Administrator"
        subtitle={detail ? `Scoped to ${detail.branch.name}` : undefined}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateAdmin} autoComplete="off" className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">Full Name</label>
              <input
                type="text"
                name="branch_admin_full_name"
                autoComplete="off"
                required
                value={newAdminName}
                onChange={(e) => setNewAdminName(e.target.value)}
                placeholder="Administrator Full Name"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold block">Branch Role</label>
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
                name="branch_admin_email"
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
                name="branch_admin_temp_password"
                autoComplete="new-password"
                required
                minLength={8}
                value={newAdminPassword}
                onChange={(e) => setNewAdminPassword(e.target.value)}
                placeholder="Password (min 8 chars)"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <PermissionSelector
            definitions={BRANCH_ADMIN_PERMISSION_DEFINITIONS}
            selectedKeys={newAdminPermKeys}
            onChange={setNewAdminPermKeys}
            presets={BRANCH_PERMISSION_PRESETS}
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateAdminOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                actionBusy ||
                !newAdminUsernameValid ||
                !newAdminName.trim() ||
                !newAdminRoleName.trim() ||
                newAdminPassword.length < 8 ||
                newAdminPermKeys.length === 0
              }
            >
              {actionBusy ? "Creating..." : "Create Administrator"}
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
              <label className="font-semibold block">Branch Role</label>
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
            <label className="font-semibold block">Email</label>
            <input
              type="email"
              value={editAdminEmail}
              onChange={(e) => setEditAdminEmail(e.target.value)}
              placeholder="head@school.edu.ng"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <PermissionSelector
            definitions={BRANCH_ADMIN_PERMISSION_DEFINITIONS}
            selectedKeys={editAdminPermKeys}
            onChange={setEditAdminPermKeys}
            presets={BRANCH_PERMISSION_PRESETS}
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditAdminTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                actionBusy ||
                !editAdminInitial ||
                (editAdminFullName.trim() === editAdminInitial.fullName &&
                  editAdminRoleName.trim() === editAdminInitial.roleName &&
                  editAdminEmail.trim() === editAdminInitial.email &&
                  [...editAdminPermKeys].sort().join(",") === editAdminInitial.permKeysKey)
              }
            >
              {actionBusy ? "Saving..." : "Save Changes"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Create Teacher Modal */}
      <ModalDialog
        open={createTeacherOpen}
        onClose={() => setCreateTeacherOpen(false)}
        title="Create Branch Teacher"
        subtitle={detail ? `Scoped to ${detail.branch.name}` : undefined}
      >
        <form onSubmit={handleCreateTeacher} autoComplete="off" className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Full Name</label>
            <input
              type="text"
              name="branch_teacher_full_name"
              autoComplete="off"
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
              name="branch_teacher_email"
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
              name="branch_teacher_temp_password"
              autoComplete="new-password"
              required
              minLength={8}
              value={newTeacherPassword}
              onChange={(e) => setNewTeacherPassword(e.target.value)}
              placeholder="Teacher Password"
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
                actionBusy ||
                !newTeacherUsernameValid ||
                !newTeacherName.trim() ||
                newTeacherPassword.length < 8
              }
            >
              {actionBusy ? "Creating..." : "Create Teacher"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Register Student Modal */}
      <ModalDialog
        open={createStudentOpen}
        onClose={() => setCreateStudentOpen(false)}
        title="Register Student"
        subtitle={detail ? `Enrolling into ${detail.branch.name}` : undefined}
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
              <label htmlFor="platform-new-student-gender" className="font-semibold block">
                Gender
              </label>
              <select
                id="platform-new-student-gender"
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
              name="branch_student_email"
              autoComplete="off"
              value={newStudentEmail}
              onChange={(e) => setNewStudentEmail(e.target.value)}
              placeholder="student@school.edu.ng"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>

          {detail && detail.academicSessions.length > 0 && detail.schoolClasses.length > 0 && (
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
                    {detail.academicSessions.map((s) => (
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

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateStudentOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                actionBusy ||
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
              {actionBusy ? "Registering..." : "Register Student"}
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
              {(detail?.schoolClasses ?? [])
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
            <PrimaryButton type="submit" disabled={actionBusy || !reassignStudentClassId}>
              {actionBusy ? "Reassigning..." : "Confirm Reassignment"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Provision Portal Modal for existing student */}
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
              autoComplete="new-password"
              required
              minLength={8}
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
                actionBusy || !provisionPortalUsernameValid || provisionPortalPwd.length < 8
              }
            >
              {actionBusy ? "Provisioning..." : "Create Portal Account"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Create Class Modal */}
      <ModalDialog
        open={createClassOpen}
        onClose={() => setCreateClassOpen(false)}
        title="Create Branch Class"
        subtitle={detail ? `Scoped to ${detail.branch.name}` : undefined}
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
          {(!newClassIsGraduating || newClassAllowNextPromotion) &&
            (detail?.schoolClasses ?? []).length > 0 && (
              <div className="space-y-1">
                <label className="font-semibold block">Default Next Class (Optional)</label>
                <select
                  value={newClassDefaultNextClassId}
                  onChange={(e) => setNewClassDefaultNextClassId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="">Auto-detect (Name match / Class order)</option>
                  {(detail?.schoolClasses ?? []).map((cls) => (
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
            <PrimaryButton type="submit" disabled={actionBusy || !newClassName.trim()}>
              {actionBusy ? "Creating..." : "Create Class"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Create Academic Session Modal */}
      <ModalDialog
        open={createSessionOpen}
        onClose={() => setCreateSessionOpen(false)}
        title="Create Academic Session"
        subtitle={detail ? `Branch: ${detail.branch.name}` : undefined}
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
          <div className="space-y-1">
            <label className="flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={newSessionActivate}
                onChange={(e) => setNewSessionActivate(e.target.checked)}
              />
              <span>Activate this session immediately</span>
            </label>
            {newSessionActivate &&
              detail?.academicSessions.some((s) => s.status === "ACTIVE") && (
                <p className="text-[11px] text-[var(--status-warning)] pl-5">
                  Only one session can be ACTIVE at a time. Complete{" "}
                  {detail.academicSessions.find((s) => s.status === "ACTIVE")?.name} first or
                  uncheck this option.
                </p>
              )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateSessionOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                actionBusy || !newSessionName.trim() || !newSessionStart || !newSessionEnd
              }
            >
              {actionBusy ? "Creating..." : "Create Session"}
            </PrimaryButton>
          </div>
        </form>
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
              disabled={actionBusy || !newTermName.trim() || !newTermStart || !newTermEnd}
            >
              {actionBusy ? "Adding..." : "Add Term"}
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
                const sessions = detail?.academicSessions ?? [];
                const active = sessions.filter((s) => s.status === "ACTIVE");
                const list = active.length > 0 ? active : sessions;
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
              {(detail?.schoolClasses ?? []).map((c) => (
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
              disabled={actionBusy || !assignClassSessionId || !assignClassId}
            >
              {actionBusy ? "Assigning..." : "Confirm Class Assignment"}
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
              {(detail?.academicSessions ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.status})
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">Class</label>
              <select
                required
                value={assignSubClassId}
                onChange={(e) => setAssignSubClassId(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                {(detail?.schoolClasses ?? []).map((c) => (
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
                {(detail?.subjects ?? []).map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name} ({sub.code})
                  </option>
                ))}
              </select>
            </div>
          </div>
          {(detail?.subjects?.length ?? 0) === 0 && (
            <p className="text-[11px] text-[var(--status-warning)]">
              Add a subject under a class in the Classes tab first.
            </p>
          )}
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
                actionBusy || !assignSubSessionId || !assignSubClassId || !assignSubSubjectId
              }
            >
              {actionBusy ? "Assigning..." : "Confirm Subject Assignment"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Add Subject to Class Modal (auto-generates code server-side) */}
      <ModalDialog
        open={addSubjectOpen}
        onClose={() => setAddSubjectOpen(false)}
        title="Add Subject to Class"
        subtitle={detail ? `Scoped to ${detail.branch.name}` : undefined}
      >
        <form onSubmit={handleCreateSubjectUnderClasses} className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Subject Name</label>
            <input
              type="text"
              required
              list="branch-subject-suggestions"
              value={newSubjectName}
              onChange={(e) => setNewSubjectName(e.target.value)}
              placeholder="e.g. Further Mathematics"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
            <datalist id="branch-subject-suggestions">
              {(detail?.subjects ?? []).map((sub) => (
                <option key={sub.id} value={sub.name} />
              ))}
            </datalist>
            <p className="text-[11px] text-[var(--text-muted)]">
              Subject code is generated automatically. Matching an existing subject reuses it for the selected classes.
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
              {(detail?.academicSessions ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.status})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="font-semibold block">Classes Offering This Subject</label>
              {(detail?.schoolClasses ?? []).length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedSubjectClassIds(
                      selectedSubjectClassIds.length === (detail?.schoolClasses ?? []).length
                        ? []
                        : (detail?.schoolClasses ?? []).map((c) => c.id),
                    )
                  }
                  className="text-[11px] font-semibold text-[var(--brand-secondary)] hover:underline"
                >
                  {selectedSubjectClassIds.length === (detail?.schoolClasses ?? []).length
                    ? "Clear All"
                    : "Select All"}
                </button>
              )}
            </div>
            <div className="max-h-40 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(detail?.schoolClasses ?? []).map((c) => {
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
              placeholder="Optional department or curriculum note"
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
                actionBusy ||
                !newSubjectName.trim() ||
                selectedSubjectClassIds.length === 0 ||
                !subjectSessionId
              }
            >
              {actionBusy ? "Adding..." : "Add Subject"}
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
            <PrimaryButton
              type="submit"
              disabled={
                actionBusy ||
                !editSessionTarget ||
                (editSessionName.trim() === editSessionTarget.initialName &&
                  editSessionStart === editSessionTarget.initialStart &&
                  editSessionEnd === editSessionTarget.initialEnd)
              }
            >
              {actionBusy ? "Saving..." : "Save Session"}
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
            <PrimaryButton
              type="submit"
              disabled={
                actionBusy ||
                !editTermTarget ||
                (editTermName.trim() === editTermTarget.initialName &&
                  editTermSeq === editTermTarget.initialSeq &&
                  editTermStart === editTermTarget.initialStart &&
                  editTermEnd === editTermTarget.initialEnd &&
                  editTermPromo === editTermTarget.initialPromo)
              }
            >
              {actionBusy ? "Saving..." : "Save Term"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Delete Academic Session Confirmation Modal */}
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
            <PrimaryButton
              type="button"
              disabled={actionBusy}
              onClick={() => void handleDeleteSession()}
            >
              {actionBusy ? "Deleting..." : "Delete Session"}
            </PrimaryButton>
          </div>
        </div>
      </ModalDialog>

      <SessionReadinessWarningModal
        prompt={sessionReadinessPrompt}
        busy={actionBusy}
        onClose={() => setSessionReadinessPrompt(null)}
      />
    </AppShell>
  );
}
