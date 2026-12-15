"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { Award, CheckCircle2, FileWarning, Layers } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  KpiCard,
  PageHeader,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";

interface SessionOption {
  id: string;
  name: string;
  status: string;
}

interface StudentEnrollmentRow {
  id: string;
  firstName: string;
  lastName: string;
  admissionNumber: string;
  enrollments: Array<{
    id: string;
    academicSession: { id: string; name: string };
  }>;
}

export default function BranchAnnualPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [sessions, setSessions] = useState<SessionOption[]>([]);
  const [students, setStudents] = useState<StudentEnrollmentRow[]>([]);
  const [sessionId, setSessionId] = useState("");
  const [ssrId, setSsrId] = useState("");
  const [resolutionStatus, setResolutionStatus] = useState<"EXEMPTED" | "NOT_APPLICABLE">("EXEMPTED");
  const [reason, setReason] = useState("");
  const [cumulativePreview, setCumulativePreview] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [sRes, stRes] = await Promise.all([
      apiFetch<{ sessions: SessionOption[] }>("/api/v1/academics/sessions"),
      apiFetch<{ students: StudentEnrollmentRow[] }>("/api/v1/students"),
    ]);
    setSessions(sRes.sessions);
    setStudents(stRes.students);
    if (!sessionId && sRes.sessions[0]) setSessionId(sRes.sessions[0].id);
  }, [sessionId]);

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

  const handleFinalizeSession = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ annualResults: Array<{ id: string; versionNumber: number }> }>(
        "/api/v1/results/annual/finalize",
        {
          method: "POST",
          body: JSON.stringify({ academicSessionId: sessionId }),
        },
      );
      setNotice(`Finalized/recalculated ${res.annualResults.length} annual result(s).`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Finalization blocked");
    }
  };

  const handleResolveException = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/results/subject-results/${ssrId}/resolve-exception`, {
        method: "POST",
        body: JSON.stringify({ resolutionStatus, reason }),
      });
      setSsrId("");
      setReason("");
      setNotice("Exception resolved and audit trail recorded.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Resolution failed");
    }
  };

  const handleInspectCumulative = async (enrollmentId: string) => {
    setError(null);
    try {
      const res = await apiFetch<Record<string, unknown>>(
        `/api/v1/results/enrollments/${enrollmentId}/cumulative`,
      );
      setCumulativePreview(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to compute cumulative");
    }
  };

  const enrollmentCount = students.reduce((acc, st) => acc + st.enrollments.length, 0);

  return (
    <AppShell activeNav="annual" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Cumulative & Annual"]}
        title="Cumulative & Annual Results Console"
        subtitle="Inspect §50 equal-weight progressive cumulative calculations, resolve exceptions, and finalize annual summaries."
        meta={<StatusBadge tone="lime">EQUAL-WEIGHT CUMULATIVE ENGINE</StatusBadge>}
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

      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <KpiCard
          label="Configured Sessions"
          value={sessions.length}
          icon={<Layers className="w-4 h-4" />}
        />
        <KpiCard
          label="Student Enrollments"
          value={enrollmentCount}
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Standard Policy"
          value="Equal-Weight"
          subtext="Unrounded precision grading · 2dp display"
          icon={<Award className="w-4 h-4" />}
          tone="success"
        />
      </section>

      {loading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading cumulative &amp; annual controls...</p>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SectionCard
              title="Finalize / Recalculate Session Annual Results"
              description="Requires all term sheets resolved; produces immutable versioned AnnualResult records."
            >
              <form onSubmit={handleFinalizeSession} className="space-y-3">
                <select
                  required
                  value={sessionId}
                  onChange={(e) => setSessionId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.status})
                    </option>
                  ))}
                </select>
                <PrimaryButton type="submit">Finalize Session Annual Results</PrimaryButton>
              </form>
            </SectionCard>

            <SectionCard
              title="Resolve Missing / Absent Exception"
              description="Reclassify unresolved entries to EXEMPTED or NOT_APPLICABLE with mandatory reason."
              actions={<FileWarning className="w-4 h-4 text-[var(--status-warning)]" />}
            >
              <form onSubmit={handleResolveException} className="space-y-3">
                <input
                  type="text"
                  required
                  value={ssrId}
                  onChange={(e) => setSsrId(e.target.value)}
                  placeholder="StudentSubjectResult ID"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    value={resolutionStatus}
                    onChange={(e) =>
                      setResolutionStatus(e.target.value as "EXEMPTED" | "NOT_APPLICABLE")
                    }
                    className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    <option value="EXEMPTED">EXEMPTED</option>
                    <option value="NOT_APPLICABLE">NOT_APPLICABLE</option>
                  </select>
                  <input
                    type="text"
                    required
                    minLength={5}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Audit justification..."
                    className="px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
                <SecondaryButton type="submit">Resolve Exception with Audit Log</SecondaryButton>
              </form>
            </SectionCard>
          </div>

          <SectionCard
            title="Live Cumulative Calculation Inspector"
            description="Select any student enrollment to evaluate real-time progressive cumulative results."
          >
            <div className="flex flex-wrap gap-2">
              {students.map((st) =>
                st.enrollments.map((enr) => (
                  <SecondaryButton
                    key={enr.id}
                    type="button"
                    onClick={() => void handleInspectCumulative(enr.id)}
                  >
                    {st.lastName}, {st.firstName} · {enr.academicSession.name}
                  </SecondaryButton>
                )),
              )}
            </div>

            {cumulativePreview && (
              <pre className="mt-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)] p-4 text-xs font-mono-tabular overflow-x-auto max-h-96">
                {JSON.stringify(cumulativePreview, null, 2)}
              </pre>
            )}
          </SectionCard>
        </div>
      )}
    </AppShell>
  );
}
