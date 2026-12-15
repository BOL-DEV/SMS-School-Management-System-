"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { Award, CheckCircle2, ClipboardCheck, Layers, Sliders } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  KpiCard,
  PageHeader,
  PrimaryButton,
  SectionCard,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";

interface GradingScaleRow {
  id: string;
  name: string;
  version: number;
  status: string;
  bands: Array<{ gradeLabel: string; minPercentage: string; maxPercentage: string }>;
}

interface StructureRow {
  id: string;
  status: string;
  classSubject: { schoolClass: { name: string }; subject: { name: string; code: string } };
  academicTerm: { name: string };
  components: Array<{ id: string; code: string; name: string; maxScore: string }>;
}

interface ClassSubjectOption {
  id: string;
  schoolClass: { name: string };
  subject: { name: string; code: string };
}

interface SessionItem {
  id: string;
  terms: Array<{ id: string; name: string }>;
}

export default function BranchAssessmentsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [scales, setScales] = useState<GradingScaleRow[]>([]);
  const [structures, setStructures] = useState<StructureRow[]>([]);
  const [classSubjects, setClassSubjects] = useState<ClassSubjectOption[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [scaleName, setScaleName] = useState("Standard 5-Grade Scale");
  const [csId, setCsId] = useState("");
  const [termId, setTermId] = useState("");
  const [scaleId, setScaleId] = useState("");
  const [caMax, setCaMax] = useState("30");
  const [examMax, setExamMax] = useState("70");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refreshData = useCallback(async () => {
    const [gsRes, stRes, csRes, sessRes] = await Promise.all([
      apiFetch<{ gradingScales: GradingScaleRow[] }>("/api/v1/assessments/grading-scales"),
      apiFetch<{ structures: StructureRow[] }>("/api/v1/assessments/structures"),
      apiFetch<{ classSubjects: ClassSubjectOption[] }>("/api/v1/academics/class-subjects"),
      apiFetch<{ sessions: SessionItem[] }>("/api/v1/academics/sessions"),
    ]);
    setScales(gsRes.gradingScales);
    setStructures(stRes.structures);
    setClassSubjects(csRes.classSubjects);
    setSessions(sessRes.sessions);
    if (!scaleId && gsRes.gradingScales[0]) setScaleId(gsRes.gradingScales[0].id);
    if (!csId && csRes.classSubjects[0]) setCsId(csRes.classSubjects[0].id);
    if (!termId && sessRes.sessions[0]?.terms[0]) setTermId(sessRes.sessions[0].terms[0].id);
  }, [scaleId, csId, termId]);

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

  const handleCreateDefaultScale = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const created = await apiFetch<{ gradingScale: GradingScaleRow }>(
        "/api/v1/assessments/grading-scales",
        {
          method: "POST",
          body: JSON.stringify({
            name: scaleName,
            version: scales.length + 1,
            bands: [
              { minPercentage: 70, maxPercentage: 100, gradeLabel: "A", remark: "Excellent", displayOrder: 1 },
              { minPercentage: 60, maxPercentage: 69.99, gradeLabel: "B", remark: "Very Good", displayOrder: 2 },
              { minPercentage: 50, maxPercentage: 59.99, gradeLabel: "C", remark: "Credit", displayOrder: 3 },
              { minPercentage: 45, maxPercentage: 49.99, gradeLabel: "D", remark: "Pass", displayOrder: 4 },
              { minPercentage: 0, maxPercentage: 44.99, gradeLabel: "F", remark: "Fail", displayOrder: 5 },
            ],
          }),
        },
      );
      await apiFetch(`/api/v1/assessments/grading-scales/${created.gradingScale.id}/activate`, {
        method: "POST",
      });
      setNotice(`Grading scale "${created.gradingScale.name}" created & activated.`);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create grading scale");
    }
  };

  const handleCreateStructure = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const created = await apiFetch<{ structure: StructureRow }>(
        "/api/v1/assessments/structures",
        {
          method: "POST",
          body: JSON.stringify({
            classSubjectId: csId,
            academicTermId: termId,
            gradingScaleId: scaleId,
            components: [
              { name: "Continuous Assessment", code: "CA", maxScore: Number(caMax), displayOrder: 1 },
              { name: "Examination", code: "EXAM", maxScore: Number(examMax), displayOrder: 2 },
            ],
          }),
        },
      );
      await apiFetch(`/api/v1/assessments/structures/${created.structure.id}/activate`, {
        method: "POST",
      });
      setNotice("Assessment structure created & activated.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create structure");
    }
  };

  const allTerms = sessions.flatMap((s) => s.terms);
  const activeScales = scales.filter((s) => s.status === "ACTIVE").length;
  const activeStructures = structures.filter((s) => s.status === "ACTIVE").length;
  const totalCheck = Number(caMax) + Number(examMax);

  return (
    <AppShell activeNav="assessments" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Grading & Assessments"]}
        title="Grading Scales & Assessment Structures"
        subtitle="Define versioned grade bands and CA + Exam assessment component structures summing to 100."
        meta={<StatusBadge tone="lime">UNROUNDED GRADING RULE</StatusBadge>}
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

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Grading Scales" value={scales.length} icon={<Award className="w-4 h-4" />} />
        <KpiCard
          label="Active Scales"
          value={activeScales}
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Assessment Structures"
          value={structures.length}
          icon={<ClipboardCheck className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Active Structures"
          value={activeStructures}
          icon={<Layers className="w-4 h-4" />}
        />
      </section>

      {loading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading assessments...</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <SectionCard
            title="Create & Activate Grading Scale"
            description="Provisions A/B/C/D/F bands evaluated against unrounded internal percentages."
          >
            <form onSubmit={handleCreateDefaultScale} className="space-y-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Scale Name</label>
                <input
                  type="text"
                  required
                  value={scaleName}
                  onChange={(e) => setScaleName(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              <PrimaryButton type="submit">Create Standard 5-Grade Scale</PrimaryButton>

              <div className="space-y-2 pt-3 border-t border-[var(--border-subtle)]">
                {scales.map((s) => (
                  <div
                    key={s.id}
                    className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold">
                        {s.name} (v{s.version})
                      </span>
                      <p className="font-mono-tabular text-[var(--text-muted)] mt-0.5">
                        {s.bands.map((b) => `${b.gradeLabel}:${b.minPercentage}-${b.maxPercentage}`).join(" | ")}
                      </p>
                    </div>
                    <StatusBadge status={s.status} dot>
                      {s.status}
                    </StatusBadge>
                  </div>
                ))}
              </div>
            </form>
          </SectionCard>

          <SectionCard
            title="Create Term Assessment Structure"
            description="Bind a Class-Subject, Term, and active Grading Scale (components must total 100)."
            actions={<Sliders className="w-4 h-4 text-[var(--text-muted)]" />}
          >
            <form onSubmit={handleCreateStructure} className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">Class &amp; Subject</label>
                <select
                  required
                  value={csId}
                  onChange={(e) => setCsId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  {classSubjects.map((cs) => (
                    <option key={cs.id} value={cs.id}>
                      {cs.schoolClass.name} · {cs.subject.code} ({cs.subject.name})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Academic Term</label>
                  <select
                    required
                    value={termId}
                    onChange={(e) => setTermId(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    {allTerms.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Grading Scale</label>
                  <select
                    required
                    value={scaleId}
                    onChange={(e) => setScaleId(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    {scales.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} v{s.version}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold">CA Max Score</label>
                  <input
                    type="number"
                    required
                    value={caMax}
                    onChange={(e) => setCaMax(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold">Exam Max Score</label>
                  <input
                    type="number"
                    required
                    value={examMax}
                    onChange={(e) => setExamMax(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                  />
                </div>
              </div>
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-[var(--text-muted)]">Combined Total</span>
                <StatusBadge tone={totalCheck === 100 ? "success" : "warning"}>
                  {totalCheck} / 100
                </StatusBadge>
              </div>
              <PrimaryButton type="submit" className="w-full">
                Create &amp; Activate Structure
              </PrimaryButton>
            </form>

            <div className="space-y-2 mt-4 pt-4 border-t border-[var(--border-subtle)]">
              {structures.map((st) => (
                <div
                  key={st.id}
                  className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-semibold">
                      {st.classSubject.schoolClass.name} {st.classSubject.subject.code} ·{" "}
                      {st.academicTerm.name}
                    </span>
                    <p className="font-mono-tabular text-[var(--text-muted)] mt-0.5">
                      {st.components.map((c) => `${c.code}:${c.maxScore}`).join(" + ")}
                    </p>
                  </div>
                  <StatusBadge status={st.status} dot>
                    {st.status}
                  </StatusBadge>
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      )}
    </AppShell>
  );
}
