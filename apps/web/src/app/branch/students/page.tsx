"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { CheckCircle2, GraduationCap, PauseCircle, Plus, Search, UserPlus } from "lucide-react";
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
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";

interface StudentRow {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  previousAdmissionReference: string | null;
  status: string;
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
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("ALL");
  const [admitModalOpen, setAdmitModalOpen] = useState(false);

  const [admNo, setAdmNo] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [prevRef, setPrevRef] = useState("");
  const [sessionId, setSessionId] = useState("");
  const [classId, setClassId] = useState("");
  const [armId, setArmId] = useState("");

  const refreshData = useCallback(async () => {
    const [stRes, sRes, cRes] = await Promise.all([
      apiFetch<{ students: StudentRow[] }>("/api/v1/students"),
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
    ]);
    setStudents(stRes.students);
    setSessions(sRes.sessions);
    setClasses(cRes.classes);
    if (!sessionId && sRes.sessions[0]) setSessionId(sRes.sessions[0].id);
    if (!classId && cRes.classes[0]) setClassId(cRes.classes[0].id);
  }, [sessionId, classId]);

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

  const handleRegisterStudent = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/students", {
        method: "POST",
        body: JSON.stringify({
          admissionNumber: admNo,
          firstName,
          lastName,
          ...(prevRef ? { previousAdmissionReference: prevRef } : {}),
          ...(sessionId && classId
            ? {
                initialEnrollment: {
                  academicSessionId: sessionId,
                  schoolClassId: classId,
                  classArmId: armId || null,
                  enrollmentDate: new Date().toISOString().slice(0, 10),
                },
              }
            : {}),
        }),
      });
      setAdmNo("");
      setFirstName("");
      setLastName("");
      setPrevRef("");
      setAdmitModalOpen(false);
      setNotice("Student admitted and placed cleanly.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to register student");
    }
  };

  const handleWithdrawEnrollment = async (enrollmentId: string) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/students/enrollments/${enrollmentId}/withdraw`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setNotice(
        "Student enrollment marked WITHDRAWN. Prior term billing charges remain preserved unless credited by Platform Admin.",
      );
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to withdraw enrollment");
    }
  };

  const selectedClass = classes.find((c) => c.id === classId);
  const activeStudents = students.filter((s) => s.status === "ACTIVE").length;
  const inactiveStudents = students.length - activeStudents;
  const enrolledCurrentCount = students.filter((s) => s.enrollments.length > 0).length;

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

  return (
    <AppShell activeNav="students" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Students"]}
        title="Students"
        subtitle={`Manage student records and session-aware enrollments within ${account?.branchName ?? "this branch"}.`}
        actions={
          <PrimaryButton type="button" onClick={() => setAdmitModalOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            <span>Add Student</span>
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
          </div>
        }
      >
        {loading ? (
          <div className="p-6 text-sm text-[var(--text-muted)]">Loading students...</div>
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
                  <th className="px-5 py-3">Admission #</th>
                  <th className="px-5 py-3">Student Name</th>
                  <th className="px-5 py-3">Session</th>
                  <th className="px-5 py-3">Current Placement</th>
                  <th className="px-5 py-3">Transfer Ref</th>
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
                  return (
                    <tr key={st.id} className="hover:bg-[var(--bg-surface-container)]/50">
                      <td className="px-5 py-3.5 font-mono-tabular text-xs font-medium">
                        {st.admissionNumber}
                      </td>
                      <td className="px-5 py-3.5 font-semibold">
                        {st.lastName}, {st.firstName}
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
                      <td className="px-5 py-3.5 font-mono-tabular text-xs text-[var(--text-muted)]">
                        {st.previousAdmissionReference ?? "—"}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={latestEnrollment?.status ?? st.status} dot>
                          {latestEnrollment ? `${st.status} · ${latestEnrollment.status}` : st.status}
                        </StatusBadge>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {latestEnrollment && latestEnrollment.status === "ACTIVE" && (
                          <SecondaryButton
                            type="button"
                            onClick={() => void handleWithdrawEnrollment(latestEnrollment.id)}
                            className="py-1 px-2 text-[11px]"
                          >
                            Withdraw
                          </SecondaryButton>
                        )}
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
        subtitle="Creates a branch-scoped student profile with optional initial session placement."
      >
        <form onSubmit={handleRegisterStudent} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Admission Number</label>
            <input
              type="text"
              required
              value={admNo}
              onChange={(e) => setAdmNo(e.target.value)}
              placeholder="e.g. ADM-2026-001"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
            />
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
          <div className="space-y-1">
            <label className="text-xs font-semibold">Previous Branch Ref (Optional)</label>
            <input
              type="text"
              value={prevRef}
              onChange={(e) => setPrevRef(e.target.value)}
              placeholder="Transfer reference if migrating from another branch"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Initial Session</label>
              <select
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="">No initial enrollment</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Initial Class</label>
              <select
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setArmId("");
                }}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {selectedClass && selectedClass.arms.length > 0 && (
            <div className="space-y-1">
              <label className="text-xs font-semibold">Class Arm (Optional)</label>
              <select
                value={armId}
                onChange={(e) => setArmId(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="">No specific arm</option>
                {selectedClass.arms.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setAdmitModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Admit Student</PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
