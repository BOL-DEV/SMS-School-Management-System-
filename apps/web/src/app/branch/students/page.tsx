"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  ArrowLeftRight,
  CheckCircle2,
  GraduationCap,
  KeyRound,
  PauseCircle,
  Plus,
  RotateCcw,
  Search,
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

interface StudentRow {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  previousAdmissionReference: string | null;
  status: string;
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

export default function BranchStudentsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("ALL");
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
  const [portalTarget, setPortalTarget] = useState<{
    studentId: string;
    studentName: string;
    admissionNumber: string;
    existingAccountId?: string;
    existingUsername?: string;
  } | null>(null);
  const [portalUsername, setPortalUsername] = useState("");
  const [portalUsernameValid, setPortalUsernameValid] = useState(true);
  const [portalPassword, setPortalPassword] = useState("");
  const [selectedEnrollmentIds, setSelectedEnrollmentIds] = useState<string[]>([]);
  const [bulkReassignOpen, setBulkReassignOpen] = useState(false);
  const [bulkClassId, setBulkClassId] = useState("");
  const [submittingAction, setSubmittingAction] = useState(false);

  const refreshData = useCallback(async () => {
    const [stRes, sRes, cRes] = await Promise.all([
      apiFetch<{ students: StudentRow[] }>("/api/v1/students"),
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
    ]);
    setStudents(stRes.students);
    setSessions(sRes.sessions);
    setClasses(cRes.classes);
  }, []);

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

  const activeStudents = students.filter((s) => s.status === "ACTIVE").length;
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

  const filteredStudents = students.filter((st) => {
    const activePlacement = st.enrollments[0]?.classPlacements.find((p) => p.effectiveTo === null);
    const fullName = `${st.firstName} ${st.lastName}`.toLowerCase();
    const matchesSearch =
      !search ||
      fullName.includes(search.toLowerCase()) ||
      st.admissionNumber.toLowerCase().includes(search.toLowerCase());
    const matchesClass =
      classFilter === "ALL" || activePlacement?.schoolClass.id === classFilter;
    return matchesSearch && matchesClass;
  });

  const studentsPagination = usePagination(filteredStudents, 10);

  const pageActiveEnrollmentIds = studentsPagination.paginatedItems
    .map((st) => {
      const latest = st.enrollments[0];
      return latest?.status === "ACTIVE" ? latest.id : null;
    })
    .filter((id): id is string => Boolean(id));

  const allPageSelected =
    pageActiveEnrollmentIds.length > 0 &&
    pageActiveEnrollmentIds.every((id) => selectedEnrollmentIds.includes(id));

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

      <SectionCard
        title={`Student Directory (${filteredStudents.length})`}
        description="Effective-dated class placement preserves complete historical session trajectories."
        noPadding
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-60">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name or admission #..."
                className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
              />
            </div>
            <select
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
                <PrimaryButton type="button" onClick={() => setAdmitModalOpen(true)}>
                  Admit Student
                </PrimaryButton>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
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
                  const latestEnrollment = st.enrollments[0];
                  const activePlacement = latestEnrollment?.classPlacements.find(
                    (p) => p.effectiveTo === null,
                  );
                  const selectableEnrollmentId =
                    latestEnrollment?.status === "ACTIVE" ? latestEnrollment.id : null;
                  const isChecked = selectableEnrollmentId
                    ? selectedEnrollmentIds.includes(selectableEnrollmentId)
                    : false;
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
                        {latestEnrollment?.academicSession.name ?? "—"}
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        {activePlacement
                          ? `${activePlacement.schoolClass.name}${
                              activePlacement.classArm ? ` · ${activePlacement.classArm.name}` : ""
                            }`
                          : "Unplaced"}
                      </td>
                      <td className="px-5 py-3.5 text-xs">
                        {st.portalAccount && !st.portalAccount.deactivatedAt ? (
                          <StatusBadge tone="success" dot>
                            Enabled
                          </StatusBadge>
                        ) : (
                          <StatusBadge tone="neutral">Not enabled</StatusBadge>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        {(() => {
                          const effectiveStatus =
                            latestEnrollment && latestEnrollment.status !== "ACTIVE"
                              ? latestEnrollment.status
                              : st.status;
                          return (
                            <StatusBadge status={effectiveStatus} dot>
                              {effectiveStatus}
                            </StatusBadge>
                          );
                        })()}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {(!st.portalAccount || st.portalAccount.deactivatedAt) &&
                            canManagePortal && (
                              <SecondaryButton
                                type="button"
                                disabled={submittingAction}
                                onClick={() => {
                                  setPortalTarget({
                                    studentId: st.id,
                                    studentName: `${st.lastName} ${st.firstName}`,
                                    admissionNumber: st.admissionNumber,
                                  });
                                  setPortalUsername("");
                                  setPortalPassword("");
                                }}
                                className="py-1 px-2 text-[11px]"
                              >
                                <KeyRound className="w-3 h-3" />
                                <span>Create Login</span>
                              </SecondaryButton>
                            )}
                          {st.portalAccount &&
                            !st.portalAccount.deactivatedAt &&
                            canResetPortalPassword && (
                              <SecondaryButton
                                type="button"
                                disabled={submittingAction}
                                onClick={() => {
                                  setPortalTarget({
                                    studentId: st.id,
                                    studentName: `${st.lastName} ${st.firstName}`,
                                    admissionNumber: st.admissionNumber,
                                    existingAccountId: st.portalAccount!.account.id,
                                    existingUsername: st.portalAccount!.account.username,
                                  });
                                  setPortalUsername(st.portalAccount!.account.username);
                                  setPortalUsernameValid(true);
                                  setPortalPassword("");
                                }}
                                className="py-1 px-2 text-[11px]"
                              >
                                <KeyRound className="w-3 h-3" />
                                <span>Manage Login</span>
                              </SecondaryButton>
                            )}
                          {latestEnrollment &&
                            latestEnrollment.status === "ACTIVE" &&
                            canReassignClass && (
                              <SecondaryButton
                                type="button"
                                disabled={submittingAction}
                                onClick={() => {
                                  setReassignTarget({
                                    enrollmentId: latestEnrollment.id,
                                    studentName: `${st.lastName} ${st.firstName}`,
                                    admissionNumber: st.admissionNumber,
                                    currentClassId: activePlacement?.schoolClass.id ?? null,
                                    currentClassName: activePlacement?.schoolClass.name ?? "Unplaced",
                                  });
                                  setReassignClassId("");
                                }}
                                className="py-1 px-2 text-[11px]"
                              >
                                <ArrowLeftRight className="w-3 h-3" />
                                <span>{activePlacement ? "Reassign Class" : "Assign Class"}</span>
                              </SecondaryButton>
                            )}
                          {latestEnrollment && latestEnrollment.status === "ACTIVE" && (
                            <SecondaryButton
                              type="button"
                              disabled={submittingAction}
                              onClick={() =>
                                setWithdrawTarget({
                                  enrollmentId: latestEnrollment.id,
                                  studentName: `${st.lastName} ${st.firstName}`,
                                  admissionNumber: st.admissionNumber,
                                  sessionName: latestEnrollment.academicSession.name,
                                })
                              }
                              className="py-1 px-2 text-[11px]"
                            >
                              Withdraw
                            </SecondaryButton>
                          )}
                          {latestEnrollment && latestEnrollment.status === "WITHDRAWN" && (
                            <SecondaryButton
                              type="button"
                              disabled={submittingAction}
                              onClick={() =>
                                void handleReinstateEnrollment(
                                  latestEnrollment.id,
                                  `${st.lastName} ${st.firstName}`,
                                )
                              }
                              className="py-1 px-2 text-[11px]"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Undo Withdraw</span>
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
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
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
                sessions.length === 0
                  ? "Create an academic session and term first."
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
    </AppShell>
  );
}
