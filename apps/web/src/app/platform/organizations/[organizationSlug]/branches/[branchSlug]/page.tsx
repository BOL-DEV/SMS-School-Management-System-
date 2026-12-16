"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  Activity,
  ArrowLeft,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  GraduationCap,
  KeyRound,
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
import { useFeedback } from "@/components/ui/toast";
import {
  EmptyState,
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
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import type {
  OrganizationBranchControlDetail,
  OrganizationControlRole,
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
  const [branchRoles, setBranchRoles] = useState<OrganizationControlRole[]>([]);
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
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminPhone, setNewAdminPhone] = useState("");
  const [newAdminRoleId, setNewAdminRoleId] = useState("");
  const [newAdminPassword, setNewAdminPassword] = useState("");

  // Create Teacher modal
  const [createTeacherOpen, setCreateTeacherOpen] = useState(false);
  const [newTeacherName, setNewTeacherName] = useState("");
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
  const [newStudentPortalPwd, setNewStudentPortalPwd] = useState("");

  // Existing student portal provisioning modal
  const [provisionPortalStudent, setProvisionPortalStudent] = useState<{
    id: string;
    fullName: string;
    admissionNumber: string;
  } | null>(null);
  const [provisionPortalPwd, setProvisionPortalPwd] = useState("");

  // Create Class modal
  const [createClassOpen, setCreateClassOpen] = useState(false);
  const [newClassName, setNewClassName] = useState("");

  // Create Session & Term modals
  const [createSessionOpen, setCreateSessionOpen] = useState(false);
  const [newSessionName, setNewSessionName] = useState("");
  const [newSessionStart, setNewSessionStart] = useState("");
  const [newSessionEnd, setNewSessionEnd] = useState("");
  const [newSessionActivate, setNewSessionActivate] = useState(true);
  const [addTermSession, setAddTermSession] = useState<{ id: string; name: string } | null>(null);
  const [newTermName, setNewTermName] = useState("");
  const [newTermSeq, setNewTermSeq] = useState("1");
  const [newTermStart, setNewTermStart] = useState("");
  const [newTermEnd, setNewTermEnd] = useState("");
  const [newTermPromo, setNewTermPromo] = useState(false);

  // Edit Session & Edit Term modals
  const [editSessionTarget, setEditSessionTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [editSessionName, setEditSessionName] = useState("");
  const [editSessionStart, setEditSessionStart] = useState("");
  const [editSessionEnd, setEditSessionEnd] = useState("");
  const [editTermTarget, setEditTermTarget] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [editTermName, setEditTermName] = useState("");
  const [editTermSeq, setEditTermSeq] = useState("1");
  const [editTermStart, setEditTermStart] = useState("");
  const [editTermEnd, setEditTermEnd] = useState("");
  const [editTermPromo, setEditTermPromo] = useState(false);

  const [actionBusy, setActionBusy] = useState(false);

  // Branch Settings + Student Portal Settings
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
  const [portalEnabled, setPortalEnabled] = useState(false);
  const [showPublishedResults, setShowPublishedResults] = useState(true);
  const [showPublishedReportCards, setShowPublishedReportCards] = useState(true);
  const [showHistoricalRecords, setShowHistoricalRecords] = useState(true);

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
    const rolesRes = await apiFetch<{ roles: OrganizationControlRole[] }>(
      `/api/v1/access-control/roles?branchId=${encodeURIComponent(res.branch.id)}`,
    );
    const adminRoles = rolesRes.roles.filter(
      (r) => r.scopeType === "BRANCH" && !/teacher|student/i.test(r.name),
    );
    setBranchRoles(adminRoles);
    if (adminRoles.length > 0) {
      const preferred = adminRoles.find((r) => r.name === "Branch Head") ?? adminRoles[0];
      setNewAdminRoleId((prev) => prev || preferred.id);
    }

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
    if (res.branch.studentPortalSettings) {
      setPortalEnabled(res.branch.studentPortalSettings.portalEnabled);
      setShowPublishedResults(res.branch.studentPortalSettings.showPublishedResults);
      setShowPublishedReportCards(res.branch.studentPortalSettings.showPublishedReportCards);
      setShowHistoricalRecords(res.branch.studentPortalSettings.showHistoricalRecords);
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
      await Promise.all([
        apiFetch(`/api/v1/branches/${detail.branch.id}/settings`, {
          method: "PUT",
          body: JSON.stringify({
            resultEntryMode,
            approvalMode,
            cumulativeVisibilityMode,
            annualResultMode,
          }),
        }),
        apiFetch("/api/v1/portal/settings", {
          method: "PUT",
          body: JSON.stringify({
            branchId: detail.branch.id,
            portalEnabled,
            showPublishedResults,
            showPublishedReportCards,
            showHistoricalRecords,
          }),
        }),
      ]);
      setNotice("Branch academic workflow settings and student portal controls saved.");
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
      setNotice(`Password reset for @${resetTarget.username}.`);
      setResetTarget(null);
      setResetTempPassword("");
      await loadDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to reset password");
    }
  };

  const handleCreateAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !newAdminRoleId) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ account: { username: string; fullName: string } }>(
        "/api/v1/accounts",
        {
          method: "POST",
          body: JSON.stringify({
            fullName: newAdminName,
            ...(newAdminEmail.trim() ? { email: newAdminEmail.trim() } : {}),
            ...(newAdminPhone.trim() ? { phoneNumber: newAdminPhone.trim() } : {}),
            password: newAdminPassword,
            scopeType: "BRANCH",
            branchId: detail.branch.id,
            roleIds: [newAdminRoleId],
          }),
        },
      );
      setNotice(`Created branch administrator @${res.account.username} (${res.account.fullName}).`);
      setCreateAdminOpen(false);
      setNewAdminName("");
      setNewAdminEmail("");
      setNewAdminPhone("");
      setNewAdminPassword("");
      await loadDetail();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to create branch administrator",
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
            ...(newTeacherEmail.trim() ? { email: newTeacherEmail.trim() } : {}),
            password: newTeacherPassword,
            roleNames: ["Class Teacher", "Subject Teacher"],
          }),
        },
      );
      setNotice(`Created teacher @${res.account.username} (${res.account.fullName}).`);
      setCreateTeacherOpen(false);
      setNewTeacherName("");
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
          ...(newStudentGender.trim() ? { gender: newStudentGender.trim() } : {}),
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
              password: newStudentPortalPwd,
            }),
          },
        );
        portalUsername = portalRes.account.username;
      }

      setNotice(
        `Registered student ${res.student.lastName} ${res.student.firstName} (${res.student.admissionNumber})${portalUsername ? ` with portal @${portalUsername}` : ""}.`,
      );
      setCreateStudentOpen(false);
      setNewStudentAdmNo("");
      setNewStudentFirst("");
      setNewStudentLast("");
      setNewStudentGender("");
      setNewStudentEmail("");
      setNewStudentEnrollNow(false);
      setNewStudentPortalNow(false);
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
            password: provisionPortalPwd,
          }),
        },
      );
      setNotice(
        `Provisioned portal @${res.account.username} for ${provisionPortalStudent.fullName}.`,
      );
      setProvisionPortalStudent(null);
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
          }),
        },
      );

      setNotice(`Created class ${created.schoolClass.name}.`);
      setCreateClassOpen(false);
      setNewClassName("");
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

  const handleCompleteSession = async (sessionId: string, name: string) => {
    if (!detail) return;
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(
        `/api/v1/academics/sessions/${encodeURIComponent(sessionId)}/complete?branchId=${encodeURIComponent(detail.branch.id)}`,
        { method: "POST", body: JSON.stringify({}) },
      );
      setNotice(`Marked academic session ${name} as COMPLETED.`);
      await loadDetail();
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
            sequenceNumber: Number(newTermSeq) || 1,
            startDate: newTermStart,
            endDate: newTermEnd,
            isPromotionTerm: newTermPromo,
          }),
        },
      );
      setNotice(`Added term "${newTermName.trim()}" to ${addTermSession.name}.`);
      setAddTermSession(null);
      setNewTermName("");
      setNewTermSeq("1");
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
  const classesPagination = usePagination(detail?.schoolClasses ?? [], 10);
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
        <div className="p-6 text-xs text-[var(--text-muted)]">Loading branch detail...</div>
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
                <PrimaryButton type="submit">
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
                              @{acc.username}
                            </p>
                          </td>
                          <td className="px-4 py-3 hidden sm:table-cell">
                            {acc.accountRoles.map((ar) => ar.role.name).join(", ") || "—"}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={acc.status} dot>
                              {acc.status}
                            </StatusBadge>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <div className="inline-flex gap-1.5">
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
                        <th className="px-4 py-3 hidden md:table-cell">Subject Teaching</th>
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
                              @{t.account.username}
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
                              <SecondaryButton
                                type="button"
                                disabled={!isSubjectTeacherMode}
                                title={
                                  isSubjectTeacherMode
                                    ? "Assign a subject offering to this teacher"
                                    : "Enable SUBJECT_TEACHER mode in Branch Settings to assign subjects"
                                }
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
                                  <span className="font-mono-tabular">@{portalAcc.username}</span>
                                  <StatusBadge status={portalAcc.status}>
                                    {portalAcc.status}
                                  </StatusBadge>
                                </div>
                              ) : (
                                <span className="text-[var(--text-muted)]">Not provisioned</span>
                              )}
                            </td>
                            <td className="px-5 py-3 text-right">
                              {portalAcc ? (
                                <div className="inline-flex gap-1.5">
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
                                </div>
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
            <SectionCard
              title={`Classes (${detail.schoolClasses.length})`}
              description="Direct named academic classes and the subjects offered under each class."
              noPadding
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <SecondaryButton
                    type="button"
                    disabled={detail.schoolClasses.length === 0 || detail.academicSessions.length === 0}
                    onClick={() => openAddSubjectModal()}
                    className="py-1.5 px-3 text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Subject</span>
                  </SecondaryButton>
                  <PrimaryButton
                    type="button"
                    onClick={() => setCreateClassOpen(true)}
                    className="py-1.5 px-3 text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create Class</span>
                  </PrimaryButton>
                </div>
              }
            >
              {detail.schoolClasses.length === 0 ? (
                <EmptyState
                  icon={<BookOpen className="w-5 h-5" />}
                  title="No classes configured"
                  description="Create direct named classes above for this branch, then add subjects under them."
                />
              ) : (
                <>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Class</th>
                        <th className="px-4 py-3">Subjects Offered</th>
                        <th className="px-5 py-3 text-right">Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {classesPagination.paginatedItems.map((cl) => (
                        <tr key={cl.id}>
                          <td className="px-5 py-3.5 font-semibold text-sm">{cl.name}</td>
                          <td className="px-4 py-3.5">
                            {cl.classSubjects.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {cl.classSubjects.map((cs) => (
                                  <StatusBadge key={cs.id} tone="info">
                                    <span>
                                      {cs.subject.name} · {cs.academicSession.name}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleRemoveClassSubject(
                                          cs.id,
                                          cs.subject.name,
                                          cl.name,
                                        )
                                      }
                                      title={`Remove ${cs.subject.name} from ${cl.name}`}
                                      aria-label={`Remove ${cs.subject.name} from ${cl.name}`}
                                      className="ml-1 inline-flex items-center justify-center rounded-full hover:bg-black/15 dark:hover:bg-white/15 p-0.5"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </StatusBadge>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[var(--text-muted)]">No subjects added yet</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <SecondaryButton
                              type="button"
                              disabled={detail.academicSessions.length === 0}
                              onClick={() => openAddSubjectModal(cl.id)}
                              className="py-1 px-2.5 text-[11px]"
                            >
                              + Add Subject
                            </SecondaryButton>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <TablePagination
                    page={classesPagination.page}
                    pageSize={classesPagination.pageSize}
                    totalItems={classesPagination.totalItems}
                    totalPages={classesPagination.totalPages}
                    startItem={classesPagination.startItem}
                    endItem={classesPagination.endItem}
                    onPageChange={classesPagination.setPage}
                    onPageSizeChange={classesPagination.setPageSize}
                  />
                </>
              )}
            </SectionCard>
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
                              setEditSessionTarget({ id: ses.id, name: ses.name });
                              setEditSessionName(ses.name);
                              setEditSessionStart(ses.startDate.slice(0, 10));
                              setEditSessionEnd(ses.endDate.slice(0, 10));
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
                            <SecondaryButton
                              type="button"
                              onClick={() => void handleActivateSession(ses.id, ses.name)}
                              className="py-1 px-2 text-[11px]"
                            >
                              Activate Session
                            </SecondaryButton>
                          )}
                          <SecondaryButton
                            type="button"
                            onClick={() => {
                              setAddTermSession({ id: ses.id, name: ses.name });
                              setNewTermSeq(String(ses.terms.length + 1));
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
                              <SecondaryButton
                                type="button"
                                onClick={() => {
                                  setEditTermTarget({ id: t.id, name: t.name });
                                  setEditTermName(t.name);
                                  setEditTermSeq(String(t.sequenceNumber));
                                  setEditTermStart(t.startDate.slice(0, 10));
                                  setEditTermEnd(t.endDate.slice(0, 10));
                                  setEditTermPromo(Boolean(t.isPromotionTerm));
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
            <SectionCard
              title="Branch Workflow & Student Portal Settings"
              description="Configure result-entry mode, approval gates, cumulative/annual rules, and self-service portal controls for this branch."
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

                <div className="pt-2 space-y-2">
                  <p className="font-semibold">Student Portal Access Controls</p>
                  <label className="flex items-center justify-between p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50">
                    <span className="font-semibold">Student Portal Master Switch</span>
                    <input
                      type="checkbox"
                      checked={portalEnabled}
                      onChange={(e) => setPortalEnabled(e.target.checked)}
                    />
                  </label>
                  <label className="flex items-center justify-between p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
                    <span>Show Published Term &amp; Cumulative Results</span>
                    <input
                      type="checkbox"
                      checked={showPublishedResults}
                      onChange={(e) => setShowPublishedResults(e.target.checked)}
                    />
                  </label>
                  <label className="flex items-center justify-between p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
                    <span>Show Published Report Cards (Signed PDF)</span>
                    <input
                      type="checkbox"
                      checked={showPublishedReportCards}
                      onChange={(e) => setShowPublishedReportCards(e.target.checked)}
                    />
                  </label>
                  <label className="flex items-center justify-between p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
                    <span>Show Historical Academic Sessions</span>
                    <input
                      type="checkbox"
                      checked={showHistoricalRecords}
                      onChange={(e) => setShowHistoricalRecords(e.target.checked)}
                    />
                  </label>
                </div>

                <PrimaryButton type="submit">
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Branch Settings</span>
                </PrimaryButton>
              </form>
            </SectionCard>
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
                                @{ev.actorUsername}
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
        subtitle={resetTarget ? `${resetTarget.fullName} (@${resetTarget.username})` : undefined}
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">New Password (min 8 chars)</label>
            <input
              type="password"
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
            <PrimaryButton type="submit">Reset Password</PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Create Branch Administrator Modal */}
      <ModalDialog
        open={createAdminOpen}
        onClose={() => setCreateAdminOpen(false)}
        title="Create Branch Administrator"
        subtitle={detail ? `Scoped to ${detail.branch.name}` : undefined}
      >
        <form onSubmit={handleCreateAdmin} autoComplete="off" className="space-y-3.5 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Full Name</label>
            <input
              type="text"
              name="branch_admin_full_name"
              autoComplete="off"
              required
              value={newAdminName}
              onChange={(e) => setNewAdminName(e.target.value)}
              placeholder="Principal Full Name"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="font-semibold block">Email (Optional)</label>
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
              <label className="font-semibold block">Phone (Optional)</label>
              <input
                type="tel"
                name="branch_admin_phone"
                autoComplete="off"
                value={newAdminPhone}
                onChange={(e) => setNewAdminPhone(e.target.value)}
                placeholder="+234 800 000 0000"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Branch Role</label>
            <select
              required
              value={newAdminRoleId}
              onChange={(e) => setNewAdminRoleId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              {branchRoles.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="font-semibold block">Password (min 8 chars)</label>
            <input
              type="password"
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
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateAdminOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={actionBusy || !newAdminRoleId}>
              {actionBusy ? "Creating..." : "Create Administrator"}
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
          <div className="space-y-1">
            <label className="font-semibold block">Email (Optional)</label>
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
            <input
              type="password"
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
            <PrimaryButton type="submit" disabled={actionBusy}>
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
              <label className="font-semibold block">Gender (Optional)</label>
              <input
                type="text"
                value={newStudentGender}
                onChange={(e) => setNewStudentGender(e.target.value)}
                placeholder="Female / Male"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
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
              <input
                type="password"
                required
                minLength={8}
                value={newStudentPortalPwd}
                onChange={(e) => setNewStudentPortalPwd(e.target.value)}
                placeholder="Student Portal Password (min 8 chars)"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateStudentOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={actionBusy}>
              {actionBusy ? "Registering..." : "Register Student"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Provision Portal Modal for existing student */}
      <ModalDialog
        open={Boolean(provisionPortalStudent)}
        onClose={() => {
          setProvisionPortalStudent(null);
          setProvisionPortalPwd("");
        }}
        title="Provision Student Portal Account"
        subtitle={
          provisionPortalStudent
            ? `${provisionPortalStudent.fullName} · ${provisionPortalStudent.admissionNumber}`
            : undefined
        }
      >
        <form onSubmit={handleProvisionPortal} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Password (min 8 chars)</label>
            <input
              type="password"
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
            <PrimaryButton type="submit" disabled={actionBusy}>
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
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateClassOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={actionBusy}>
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
            <PrimaryButton type="submit" disabled={actionBusy}>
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
            <div className="space-y-1">
              <label className="font-semibold block">Sequence #</label>
              <input
                type="number"
                required
                min={1}
                max={12}
                value={newTermSeq}
                onChange={(e) => setNewTermSeq(e.target.value)}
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
            <PrimaryButton type="submit" disabled={actionBusy}>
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
              {(detail?.academicSessions ?? []).map((s) => (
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
            <label className="font-semibold block">Classes Offering This Subject</label>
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
              disabled={actionBusy || selectedSubjectClassIds.length === 0 || !subjectSessionId}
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
            <PrimaryButton type="submit" disabled={actionBusy}>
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
            <PrimaryButton type="submit" disabled={actionBusy}>
              {actionBusy ? "Saving..." : "Save Term"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
