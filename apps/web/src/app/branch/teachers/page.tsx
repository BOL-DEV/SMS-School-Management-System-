"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { BookOpen, CheckCircle2, Plus, Search, UserCheck, Users } from "lucide-react";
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

interface TeacherRow {
  id: string;
  employeeNumber: string | null;
  account: {
    id: string;
    username: string;
    fullName: string;
    status: string;
    accountRoles: Array<{ role: { id: string; name: string } }>;
  };
  classTeacherAssignments: Array<{
    id: string;
    schoolClass: { name: string };
    classArm: { name: string } | null;
    academicSession: { name: string };
  }>;
  teachingAssignments: Array<{
    id: string;
    classSubject: { schoolClass: { name: string }; subject: { name: string; code: string } };
    classArm: { name: string } | null;
  }>;
}

interface SessionItem {
  id: string;
  name: string;
}

interface ClassItem {
  id: string;
  name: string;
  arms: Array<{ id: string; name: string }>;
}

interface ClassSubjectItem {
  id: string;
  schoolClass: { id: string; name: string };
  subject: { name: string; code: string };
}

export default function BranchTeachersPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [classSubjects, setClassSubjects] = useState<ClassSubjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("ALL");
  const [addModalOpen, setAddModalOpen] = useState(false);

  const [fullName, setFullName] = useState("");
  const [tempPass, setTempPass] = useState("");
  const [isClassTeacher, setIsClassTeacher] = useState(true);
  const [isSubjectTeacher, setIsSubjectTeacher] = useState(true);

  const [ctaTeacherId, setCtaTeacherId] = useState("");
  const [ctaSessionId, setCtaSessionId] = useState("");
  const [ctaClassId, setCtaClassId] = useState("");
  const [ctaArmId, setCtaArmId] = useState("");

  const [stTeacherId, setStTeacherId] = useState("");
  const [stClassSubjectId, setStClassSubjectId] = useState("");

  const refreshData = useCallback(async () => {
    const [tRes, sRes, cRes, csRes] = await Promise.all([
      apiFetch<{ teachers: TeacherRow[] }>("/api/v1/teachers"),
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
      apiFetch<{ classSubjects: ClassSubjectItem[] }>("/api/v1/academics/class-subjects"),
    ]);
    setTeachers(tRes.teachers);
    setSessions(sRes.sessions);
    setClasses(cRes.classes);
    setClassSubjects(csRes.classSubjects);
    if (!ctaTeacherId && tRes.teachers[0]) setCtaTeacherId(tRes.teachers[0].id);
    if (!stTeacherId && tRes.teachers[0]) setStTeacherId(tRes.teachers[0].id);
    if (!ctaSessionId && sRes.sessions[0]) setCtaSessionId(sRes.sessions[0].id);
    if (!ctaClassId && cRes.classes[0]) setCtaClassId(cRes.classes[0].id);
    if (!stClassSubjectId && csRes.classSubjects[0]) setStClassSubjectId(csRes.classSubjects[0].id);
  }, [ctaTeacherId, stTeacherId, ctaSessionId, ctaClassId, stClassSubjectId]);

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

  const handleCreateTeacher = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const roleNames: Array<"Class Teacher" | "Subject Teacher"> = [];
    if (isClassTeacher) roleNames.push("Class Teacher");
    if (isSubjectTeacher) roleNames.push("Subject Teacher");

    try {
      const res = await apiFetch<{ account: { username: string } }>("/api/v1/teachers", {
        method: "POST",
        body: JSON.stringify({
          fullName,
          temporaryPassword: tempPass,
          roleNames: roleNames.length > 0 ? roleNames : ["Subject Teacher"],
        }),
      });
      setFullName("");
      setTempPass("");
      setAddModalOpen(false);
      setNotice(`Teacher onboarded with username @${res.account.username}`);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create teacher");
    }
  };

  const handleAssignClassTeacher = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/teachers/class-assignments", {
        method: "POST",
        body: JSON.stringify({
          teacherProfileId: ctaTeacherId,
          academicSessionId: ctaSessionId,
          schoolClassId: ctaClassId,
          classArmId: ctaArmId || null,
          effectiveFrom: new Date().toISOString().slice(0, 10),
        }),
      });
      setNotice("Class Teacher assignment saved.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to assign Class Teacher");
    }
  };

  const handleAssignSubjectTeacher = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/teachers/teaching-assignments", {
        method: "POST",
        body: JSON.stringify({
          teacherProfileId: stTeacherId,
          classSubjectId: stClassSubjectId,
          effectiveFrom: new Date().toISOString().slice(0, 10),
        }),
      });
      setNotice("Subject teaching assignment saved.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to assign Subject Teacher");
    }
  };

  const selectedCtaClass = classes.find((c) => c.id === ctaClassId);
  const activeTeachers = teachers.filter((t) => t.account.status === "ACTIVE").length;
  const classTeacherHolders = teachers.filter((t) => t.classTeacherAssignments.length > 0).length;
  const subjectTeacherHolders = teachers.filter((t) => t.teachingAssignments.length > 0).length;

  const filteredTeachers = teachers.filter((t) => {
    const matchesSearch =
      !search ||
      t.account.fullName.toLowerCase().includes(search.toLowerCase()) ||
      t.account.username.toLowerCase().includes(search.toLowerCase());
    const hasCt = t.classTeacherAssignments.length > 0;
    const hasSt = t.teachingAssignments.length > 0;
    const matchesRole =
      roleFilter === "ALL" ||
      (roleFilter === "CT" && hasCt) ||
      (roleFilter === "ST" && hasSt) ||
      (roleFilter === "BOTH" && hasCt && hasSt);
    return matchesSearch && matchesRole;
  });

  const teachersPagination = usePagination(filteredTeachers, 10);

  return (
    <AppShell activeNav="teachers" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Teachers"]}
        title="Teachers"
        subtitle="Non-mutually-exclusive Class Teacher and Subject Teacher responsibilities within this branch."
        actions={
          <PrimaryButton type="button" onClick={() => setAddModalOpen(true)}>
            <Plus className="w-3.5 h-3.5" />
            <span>Add Teacher</span>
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

      {/* Stitch 4-Card KPI Summary */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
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
          subtext="May also hold subject assignments"
          icon={<UserCheck className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Subject Teachers"
          value={subjectTeacherHolders}
          subtext="Independent subject allocations"
          icon={<BookOpen className="w-4 h-4" />}
        />
      </section>

      {loading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading teachers...</p>
      ) : (
        <div className="space-y-6">
          {/* Quick Assignment Forms Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SectionCard
              title="Assign Class Teacher Responsibility"
              description="Grants class oversight & review authority for a session and class."
            >
              <form onSubmit={handleAssignClassTeacher} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    required
                    value={ctaTeacherId}
                    onChange={(e) => setCtaTeacherId(e.target.value)}
                    className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    {teachers.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.account.fullName}
                      </option>
                    ))}
                  </select>
                  <select
                    required
                    value={ctaSessionId}
                    onChange={(e) => setCtaSessionId(e.target.value)}
                    className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    required
                    value={ctaClassId}
                    onChange={(e) => {
                      setCtaClassId(e.target.value);
                      setCtaArmId("");
                    }}
                    className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={ctaArmId}
                    onChange={(e) => setCtaArmId(e.target.value)}
                    className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    <option value="">All Arms / Single Class</option>
                    {selectedCtaClass?.arms.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <SecondaryButton type="submit">Assign Class Teacher</SecondaryButton>
              </form>
            </SectionCard>

            <SectionCard
              title="Assign Subject Teaching Responsibility"
              description="Authorizes subject score entry and submission in SUBJECT_TEACHER mode."
            >
              <form onSubmit={handleAssignSubjectTeacher} className="space-y-3">
                <select
                  required
                  value={stTeacherId}
                  onChange={(e) => setStTeacherId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  {teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.account.fullName}
                    </option>
                  ))}
                </select>
                <select
                  required
                  value={stClassSubjectId}
                  onChange={(e) => setStClassSubjectId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  {classSubjects.map((cs) => (
                    <option key={cs.id} value={cs.id}>
                      {cs.schoolClass.name} · {cs.subject.code} ({cs.subject.name})
                    </option>
                  ))}
                </select>
                <SecondaryButton type="submit">Assign Subject Teacher</SecondaryButton>
              </form>
            </SectionCard>
          </div>

          <SectionCard
            title={`Teacher Directory (${filteredTeachers.length})`}
            noPadding
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-56">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search teacher or @username..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                  />
                </div>
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                >
                  <option value="ALL">Responsibility: All</option>
                  <option value="CT">Class Teachers</option>
                  <option value="ST">Subject Teachers</option>
                  <option value="BOTH">Class &amp; Subject Teachers</option>
                </select>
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
                    <PrimaryButton type="button" onClick={() => setAddModalOpen(true)}>
                      Add Teacher
                    </PrimaryButton>
                  }
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="px-5 py-3">Teacher</th>
                      <th className="px-5 py-3">Class Assignments</th>
                      <th className="px-5 py-3">Subject Allocations</th>
                      <th className="px-5 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {teachersPagination.paginatedItems.map((t) => (
                      <tr key={t.id} className="hover:bg-[var(--bg-surface-container)]/50">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold">{t.account.fullName}</p>
                          <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                            @{t.account.username}
                          </p>
                        </td>
                        <td className="px-5 py-3.5">
                          {t.classTeacherAssignments.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {t.classTeacherAssignments.map((a) => (
                                <StatusBadge key={a.id} tone="info">
                                  {a.schoolClass.name}
                                  {a.classArm ? ` (${a.classArm.name})` : ""}
                                </StatusBadge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-xs text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          {t.teachingAssignments.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {t.teachingAssignments.map((a) => (
                                <StatusBadge key={a.id}>
                                  {a.classSubject.schoolClass.name} {a.classSubject.subject.code}
                                </StatusBadge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-xs text-[var(--text-muted)]">—</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          <StatusBadge status={t.account.status} dot>
                            {t.account.status}
                          </StatusBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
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
        subtitle="Provisions user account with temporary password and TeacherProfile."
      >
        <form onSubmit={handleCreateTeacher} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Mrs. Grace Okafor"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Temporary Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={tempPass}
              onChange={(e) => setTempPass(e.target.value)}
              placeholder="Temporary Password"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex flex-wrap gap-4 text-xs font-medium pt-1">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={isClassTeacher}
                onChange={(e) => setIsClassTeacher(e.target.checked)}
              />
              Class Teacher Role
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={isSubjectTeacher}
                onChange={(e) => setIsSubjectTeacher(e.target.checked)}
              />
              Subject Teacher Role
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setAddModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Create Teacher</PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
