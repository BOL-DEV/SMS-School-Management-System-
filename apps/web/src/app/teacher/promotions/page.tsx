"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { GraduationCap, ShieldAlert, TrendingUp } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  KpiCard,
  PageHeader,
  PrimaryButton,
  SectionCard,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";

interface SessionItem {
  id: string;
  name: string;
  terms: Array<{ id: string; name: string; isPromotionTerm: boolean }>;
}

interface ClassItem {
  id: string;
  name: string;
  arms: Array<{ id: string; name: string }>;
}

interface StudentItem {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  enrollments: Array<{ id: string; academicSession: { id: string; name: string }; status: string }>;
}

export default function TeacherPromotionsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [students, setStudents] = useState<StudentItem[]>([]);
  const [promoTermId, setPromoTermId] = useState("");
  const [targetSessionId, setTargetSessionId] = useState("");
  const [targetClassId, setTargetClassId] = useState("");
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [sRes, cRes, stRes] = await Promise.all([
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
      apiFetch<{ classes: ClassItem[] }>("/api/v1/academics/classes"),
      apiFetch<{ students: StudentItem[] }>("/api/v1/students"),
    ]);
    setSessions(sRes.sessions);
    setClasses(cRes.classes);
    setStudents(stRes.students);
    const promoTerms = sRes.sessions.flatMap((s) => s.terms).filter((t) => t.isPromotionTerm);
    if (!promoTermId && promoTerms[0]) setPromoTermId(promoTerms[0].id);
    if (!targetSessionId && sRes.sessions[0]) setTargetSessionId(sRes.sessions[0].id);
    if (!targetClassId && cRes.classes[0]) setTargetClassId(cRes.classes[0].id);
    if (!selectedStudentId && stRes.students[0]) setSelectedStudentId(stRes.students[0].id);
  }, [promoTermId, targetSessionId, targetClassId, selectedStudentId]);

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

  const handlePromote = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const st = students.find((s) => s.id === selectedStudentId);
    const activeEnroll = st?.enrollments.find((en) => en.status === "ACTIVE") ?? st?.enrollments[0];
    if (!st || !activeEnroll) {
      setError("Selected student has no active source enrollment");
      return;
    }

    try {
      await apiFetch("/api/v1/students/promotions", {
        method: "POST",
        body: JSON.stringify({
          promotionTermId: promoTermId,
          targetAcademicSessionId: targetSessionId,
          items: [
            {
              studentId: st.id,
              sourceEnrollmentId: activeEnroll.id,
              decision: "PROMOTED",
              targetClassId,
              note: "Manual Class Teacher promotion",
            },
          ],
        }),
      });
      setNotice(`Promoted ${st.firstName} ${st.lastName} cleanly.`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Promotion rejected");
    }
  };

  const promoTerms = sessions.flatMap((s) => s.terms).filter((t) => t.isPromotionTerm);

  return (
    <AppShell activeNav="promotions" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Student Promotions"]}
        title="Manual Student Promotions"
        subtitle="Explicit Class Teacher promotion decisions during a Promotion Term — zero automated pass/fail logic."
        meta={<StatusBadge tone="lime">NO AUTOMATED PASS/FAIL</StatusBadge>}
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
          label="Promotion Terms"
          value={promoTerms.length}
          subtext="Configured terminal terms"
          icon={<TrendingUp className="w-4 h-4" />}
          tone={promoTerms.length > 0 ? "success" : "warning"}
        />
        <KpiCard
          label="Eligible Branch Students"
          value={students.length}
          icon={<GraduationCap className="w-4 h-4" />}
        />
        <KpiCard
          label="Target Classes"
          value={classes.length}
          icon={<ShieldAlert className="w-4 h-4" />}
          tone="info"
        />
      </section>

      {loading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading promotion data...</p>
      ) : (
        <SectionCard
          title="Execute Individual Student Promotion"
          description="Creates target session enrollment while preserving historical source session results and class placements."
          className="max-w-2xl"
        >
          <form onSubmit={handlePromote} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Promotion Term</label>
              <select
                required
                value={promoTermId}
                onChange={(e) => setPromoTermId(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                {promoTerms.length === 0 ? (
                  <option value="">No promotion term configured yet</option>
                ) : (
                  promoTerms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Student</label>
              <select
                required
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                {students.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.lastName}, {st.firstName} ({st.admissionNumber})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Target Academic Session</label>
                <select
                  required
                  value={targetSessionId}
                  onChange={(e) => setTargetSessionId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">Destination Class</label>
                <select
                  required
                  value={targetClassId}
                  onChange={(e) => setTargetClassId(e.target.value)}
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
            <PrimaryButton type="submit">Confirm Promotion</PrimaryButton>
          </form>
        </SectionCard>
      )}
    </AppShell>
  );
}
