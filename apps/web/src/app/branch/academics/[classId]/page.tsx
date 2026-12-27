"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  ArrowLeft,
  BookOpen,
  GraduationCap,
  Search,
  UserCheck,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  KpiCard,
  PageHeader,
  PageLoadingState,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

interface SessionItem {
  id: string;
  name: string;
  status: string;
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

interface ClassSubjectItem {
  id: string;
  schoolClass: { id: string; name: string };
  subject: { id: string; name: string; code: string };
  academicSession?: { id: string; name: string; status: string };
}

interface TeacherRow {
  id: string;
  account: { id: string; username: string; fullName: string; status: string };
  classTeacherAssignments: Array<{
    id: string;
    schoolClass: { id: string; name: string };
    academicSession: { id: string; name: string };
  }>;
  teachingAssignments: Array<{
    id: string;
    classSubject: {
      id: string;
      schoolClass: { id: string; name: string };
      subject: { id: string; name: string; code: string };
    };
  }>;
}

interface StudentRow {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  gender?: string | null;
  status: string;
  enrollments: Array<{
    id: string;
    status: string;
    academicSession: { id: string; name: string; status: string };
    classPlacements: Array<{
      id: string;
      effectiveTo: string | null;
      schoolClass: { id: string; name: string };
    }>;
  }>;
}

export default function BranchClassDetailsPage() {
  const router = useRouter();
  const params = useParams<{ classId: string }>();
  const classId = params.classId;
  const { setError } = useFeedback();

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>("");
  const [targetClass, setTargetClass] = useState<ClassItem | null>(null);
  const [classSubjects, setClassSubjects] = useState<ClassSubjectItem[]>([]);
  const [teachers, setTeachers] = useState<TeacherRow[]>([]);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [studentSearch, setStudentSearch] = useState("");

  const loadDetails = useCallback(async () => {
    if (!classId) return;
    const [sRes, cRes, csRes, tRes, stRes] = await Promise.all([
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
      apiFetch<{ classSubjects: ClassSubjectItem[] }>(
        `/api/v1/academics/class-subjects?schoolClassId=${encodeURIComponent(classId)}`,
      ),
      apiFetch<{ teachers: TeacherRow[] }>("/api/v1/teachers"),
      apiFetch<{ students: StudentRow[] }>(
        `/api/v1/students?schoolClassId=${encodeURIComponent(classId)}`,
      ),
    ]);

    setSessions(sRes.sessions);
    const activeSes = sRes.sessions.find((s) => s.status === "ACTIVE") ?? sRes.sessions[0];
    setSelectedSessionId((prev) => prev || activeSes?.id || "");
    setTargetClass(cRes.classes.find((c) => c.id === classId) ?? null);
    setClassSubjects(csRes.classSubjects);
    setTeachers(tRes.teachers);
    setStudents(stRes.students);
  }, [classId]);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        await loadDetails();
        if (active) setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(err instanceof ApiClientError ? err.message : "Failed to load class details");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router, loadDetails, setError]);

  const offerings = useMemo(
    () =>
      classSubjects
        .filter(
          (cs) =>
            !selectedSessionId || !cs.academicSession?.id || cs.academicSession.id === selectedSessionId,
        )
        .sort((a, b) => a.subject.name.localeCompare(b.subject.name)),
    [classSubjects, selectedSessionId],
  );

  const classTeachers = useMemo(
    () =>
      teachers.filter((t) =>
        t.classTeacherAssignments.some(
          (cta) =>
            cta.schoolClass.id === classId &&
            (!selectedSessionId || cta.academicSession.id === selectedSessionId),
        ),
      ),
    [teachers, classId, selectedSessionId],
  );

  const sessionStudents = useMemo(() => {
    return students.filter((st) => {
      if (!selectedSessionId) return true;
      return st.enrollments.some(
        (enr) =>
          enr.academicSession.id === selectedSessionId &&
          enr.classPlacements.some((p) => p.schoolClass.id === classId && p.effectiveTo === null),
      );
    });
  }, [students, selectedSessionId, classId]);

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return sessionStudents.filter((st) => {
      if (!q) return true;
      return (
        st.admissionNumber.toLowerCase().includes(q) ||
        `${st.lastName} ${st.firstName}`.toLowerCase().includes(q) ||
        `${st.firstName} ${st.lastName}`.toLowerCase().includes(q)
      );
    });
  }, [sessionStudents, studentSearch]);

  const studentPagination = usePagination(filteredStudents, 15);

  const assignedSubjectCount = useMemo(
    () =>
      offerings.filter((cs) =>
        teachers.some((t) => t.teachingAssignments.some((ta) => ta.classSubject.id === cs.id)),
      ).length,
    [offerings, teachers],
  );

  if (loading) {
    return (
      <AppShell activeNav="academics" account={account}>
        <PageLoadingState label="Loading class details..." />
      </AppShell>
    );
  }

  if (!targetClass) {
    return (
      <AppShell activeNav="academics" account={account}>
        <PageHeader
          breadcrumbs={[account?.branchName ?? "Branch", "Classes & Subjects", "Not Found"]}
          title="Class Not Found"
          subtitle="This class could not be found in the current branch."
          actions={
            <Link href="/branch/academics">
              <SecondaryButton type="button">
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Classes &amp; Subjects</span>
              </SecondaryButton>
            </Link>
          }
        />
      </AppShell>
    );
  }

  const isSubjectTeacherMode = account?.branchResultEntryMode !== "CLASS_TEACHER";

  const selectedSessionName =
    sessions.find((s) => s.id === selectedSessionId)?.name ?? "All Sessions";
  const progressionLabel = targetClass.isGraduatingClass
    ? targetClass.allowNextClassPromotion
      ? targetClass.defaultNextClass
        ? `Graduating → ${targetClass.defaultNextClass.name}`
        : "Graduating + Next Class"
      : "Terminal Graduating"
    : targetClass.defaultNextClass
      ? `Standard → ${targetClass.defaultNextClass.name}`
      : "Standard Progression";

  return (
    <AppShell activeNav="academics" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Classes & Subjects", targetClass.name]}
        title={targetClass.name}
        subtitle={
          isSubjectTeacherMode
            ? `Class roster, Class Teacher, and subject teacher assignments (${selectedSessionName}).`
            : `Class roster and Class Teacher (${selectedSessionName}).`
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {sessions.length > 0 && (
              <select
                aria-label="Select Academic Session"
                value={selectedSessionId}
                onChange={(e) => setSelectedSessionId(e.target.value)}
                className="px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.status})
                  </option>
                ))}
              </select>
            )}
            <Link href="/branch/academics">
              <SecondaryButton type="button" className="py-1.5 px-3 text-xs">
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Classes</span>
              </SecondaryButton>
            </Link>
          </div>
        }
      />

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Class Teacher"
          value={
            classTeachers.length > 0
              ? classTeachers.map((ct) => ct.account.fullName).join(", ")
              : "Not Assigned"
          }
          subtext={
            classTeachers.length > 0
              ? "Assigned for active session"
              : "Assign in Branch Teachers"
          }
          icon={<UserCheck className="w-4 h-4" />}
          tone={classTeachers.length > 0 ? "success" : "warning"}
        />
        <KpiCard
          label="Enrolled Students"
          value={sessionStudents.length}
          subtext={`Placed in ${targetClass.name}`}
          icon={<Users className="w-4 h-4" />}
        />
        <KpiCard
          label="Subjects Offered"
          value={offerings.length}
          subtext={
            isSubjectTeacherMode
              ? `${assignedSubjectCount} assigned · ${offerings.length - assignedSubjectCount} unassigned`
              : `${offerings.length} curriculum subject(s)`
          }
          icon={<BookOpen className="w-4 h-4" />}
        />
        <KpiCard
          label="Progression Rule"
          value={progressionLabel}
          subtext="End-of-session promotion setting"
          icon={<GraduationCap className="w-4 h-4" />}
        />
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Subjects */}
        <div className="xl:col-span-6">
          <SectionCard
            title={
              isSubjectTeacherMode
                ? `Subjects & Subject Teachers (${offerings.length})`
                : `Subjects Offered (${offerings.length})`
            }
            description={`Subjects configured under ${targetClass.name} for ${selectedSessionName}.`}
            noPadding
            actions={
              isSubjectTeacherMode ? (
                <Link href="/branch/teachers">
                  <SecondaryButton type="button" className="py-1.5 px-3 text-xs">
                    Manage Assignments
                  </SecondaryButton>
                </Link>
              ) : undefined
            }
          >
            {offerings.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<BookOpen className="w-5 h-5" />}
                  title="No subjects configured"
                  description={`No subjects are linked to ${targetClass.name} for ${selectedSessionName}.`}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="px-5 py-3">Subject</th>
                      {isSubjectTeacherMode && (
                        <>
                          <th className="px-4 py-3">Assigned Subject Teacher(s)</th>
                          <th className="px-5 py-3 text-right">Status</th>
                        </>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {offerings.map((cs) => {
                      const assignedTeachers = teachers.filter((t) =>
                        t.teachingAssignments.some((ta) => ta.classSubject.id === cs.id),
                      );
                      return (
                        <tr key={cs.id} className="hover:bg-[var(--bg-surface-container)]/35">
                          <td className="px-5 py-3 font-semibold">{cs.subject.name}</td>
                          {isSubjectTeacherMode && (
                            <>
                              <td className="px-4 py-3 text-[var(--text-muted)]">
                                {assignedTeachers.length > 0
                                  ? assignedTeachers
                                      .map((t) => t.account.fullName)
                                      .join(", ")
                                  : "—"}
                              </td>
                              <td className="px-5 py-3 text-right">
                                {assignedTeachers.length > 0 ? (
                                  <StatusBadge tone="success">Assigned</StatusBadge>
                                ) : (
                                  <StatusBadge tone="warning">Unassigned</StatusBadge>
                                )}
                              </td>
                            </>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>

        {/* Enrolled Students */}
        <div className="xl:col-span-6">
          <SectionCard
            title={`Enrolled Students (${filteredStudents.length})`}
            description={`Students actively placed in ${targetClass.name} for ${selectedSessionName}.`}
            noPadding
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-44">
                  <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Search student..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                  />
                </div>
                <Link href="/branch/students">
                  <SecondaryButton type="button" className="py-1.5 px-3 text-xs">
                    Manage Students
                  </SecondaryButton>
                </Link>
              </div>
            }
          >
            {filteredStudents.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Users className="w-5 h-5" />}
                  title="No students enrolled"
                  description={`No students are placed in ${targetClass.name} for ${selectedSessionName}.`}
                />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Admission #</th>
                        <th className="px-4 py-3">Student Name</th>
                        <th className="px-4 py-3">Gender</th>
                        <th className="px-5 py-3 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {studentPagination.paginatedItems.map((st) => {
                        const sessionEnroll = st.enrollments.find(
                          (enr) => !selectedSessionId || enr.academicSession.id === selectedSessionId,
                        );
                        const enrollStatus = sessionEnroll?.status ?? st.status;
                        return (
                          <tr key={st.id} className="hover:bg-[var(--bg-surface-container)]/35">
                            <td className="px-5 py-3 font-mono-tabular text-[var(--text-muted)]">
                              {st.admissionNumber}
                            </td>
                            <td className="px-4 py-3 font-semibold">
                              {st.lastName} {st.firstName}
                            </td>
                            <td className="px-4 py-3 text-[var(--text-muted)]">
                              {st.gender ?? "—"}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <StatusBadge status={enrollStatus}>{enrollStatus}</StatusBadge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  page={studentPagination.page}
                  pageSize={studentPagination.pageSize}
                  totalItems={studentPagination.totalItems}
                  totalPages={studentPagination.totalPages}
                  startItem={studentPagination.startItem}
                  endItem={studentPagination.endItem}
                  onPageChange={studentPagination.setPage}
                  onPageSizeChange={studentPagination.setPageSize}
                />
              </>
            )}
          </SectionCard>
        </div>
      </div>
    </AppShell>
  );
}
