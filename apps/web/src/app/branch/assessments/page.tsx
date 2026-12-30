"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { Award, CheckCircle2, ClipboardCheck, Layers, Plus, Sliders, X } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  InlineLoadingState,
  KpiCard,
  PageHeader,
  PrimaryButton,
  SectionCard,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

interface GradingBandRow {
  gradeLabel: string;
  minPercentage: string;
  maxPercentage: string;
  remark?: string | null;
}

interface GradingScaleRow {
  id: string;
  name: string;
  version: number;
  status: string;
  bands: GradingBandRow[];
}

interface StructureRow {
  id: string;
  status: string;
  name: string | null;
  gradingScale: { id: string; name: string; version: number };
  classSubject: {
    id: string;
    schoolClass: { name: string };
    subject: { name: string; code: string };
  };
  academicTerm: { id: string; name: string; sequenceNumber: number };
  components: Array<{ id: string; code: string; name: string; maxScore: string }>;
}

interface ClassSubjectOption {
  id: string;
  academicSessionId: string;
  schoolClass: { name: string };
  subject: { name: string; code: string };
}

interface SessionItem {
  id: string;
  name: string;
  status: string;
  terms: Array<{
    id: string;
    name: string;
    sequenceNumber: number;
    status: string;
    academicSessionId?: string;
  }>;
}

interface EditableBand {
  gradeLabel: string;
  minPercentage: string;
  maxPercentage: string;
  remark: string;
}

interface EditableComponent {
  name: string;
  code: string;
  maxScore: string;
}

const PRESET_AF_BANDS: EditableBand[] = [
  { gradeLabel: "A", minPercentage: "70", maxPercentage: "100", remark: "Excellent" },
  { gradeLabel: "B", minPercentage: "60", maxPercentage: "69.99", remark: "Very Good" },
  { gradeLabel: "C", minPercentage: "50", maxPercentage: "59.99", remark: "Credit" },
  { gradeLabel: "D", minPercentage: "45", maxPercentage: "49.99", remark: "Pass" },
  { gradeLabel: "E", minPercentage: "40", maxPercentage: "44.99", remark: "Fair" },
  { gradeLabel: "F", minPercentage: "0", maxPercentage: "39.99", remark: "Fail" },
];

const PRESET_WAEC_BANDS: EditableBand[] = [
  { gradeLabel: "A1", minPercentage: "75", maxPercentage: "100", remark: "Distinction" },
  { gradeLabel: "B2", minPercentage: "70", maxPercentage: "74.99", remark: "Very Good" },
  { gradeLabel: "B3", minPercentage: "65", maxPercentage: "69.99", remark: "Good" },
  { gradeLabel: "C4", minPercentage: "60", maxPercentage: "64.99", remark: "Credit" },
  { gradeLabel: "C5", minPercentage: "55", maxPercentage: "59.99", remark: "Credit" },
  { gradeLabel: "C6", minPercentage: "50", maxPercentage: "54.99", remark: "Credit" },
  { gradeLabel: "D7", minPercentage: "45", maxPercentage: "49.99", remark: "Pass" },
  { gradeLabel: "E8", minPercentage: "40", maxPercentage: "44.99", remark: "Pass" },
  { gradeLabel: "F9", minPercentage: "0", maxPercentage: "39.99", remark: "Fail" },
];

const PRESET_1CA_EXAM: EditableComponent[] = [
  { name: "Continuous Assessment", code: "CA", maxScore: "30" },
  { name: "Examination", code: "EXAM", maxScore: "70" },
];

const PRESET_2CA_EXAM: EditableComponent[] = [
  { name: "First CA", code: "CA1", maxScore: "15" },
  { name: "Second CA", code: "CA2", maxScore: "15" },
  { name: "Examination", code: "EXAM", maxScore: "70" },
];

function deriveComponentCode(name: string, index: number): string {
  const cleaned = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "");
  return cleaned.slice(0, 12) || `COMP${index + 1}`;
}

function detectSystemFromScale(scale: GradingScaleRow): "AF" | "A1F9" {
  const upperName = scale.name.toUpperCase();
  if (upperName.includes("A1") || scale.bands.some((b) => b.gradeLabel.toUpperCase() === "A1")) {
    return "A1F9";
  }
  return "AF";
}

function formatScaleDisplayName(scale: { name: string }): string {
  const upper = scale.name.toUpperCase();
  if (upper.includes("A1")) return "A1–F9 Grading System";
  if (upper.includes("A-F") || upper.includes("A–F")) return "A–F Grading System";
  return scale.name;
}

export default function BranchAssessmentsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [scales, setScales] = useState<GradingScaleRow[]>([]);
  const [structures, setStructures] = useState<StructureRow[]>([]);
  const [classSubjects, setClassSubjects] = useState<ClassSubjectOption[]>([]);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [initializedDefaults, setInitializedDefaults] = useState(false);
  const [submittingScale, setSubmittingScale] = useState(false);
  const [submittingStandard, setSubmittingStandard] = useState(false);
  const { setError, setNotice } = useFeedback();

  // Branch Grading Scale builder state
  const [scaleSystem, setScaleSystem] = useState<"AF" | "A1F9">("AF");
  const [bands, setBands] = useState<EditableBand[]>(PRESET_AF_BANDS);

  // Branch Term Assessment Standard state
  const [assessmentLayout, setAssessmentLayout] = useState<"1CA" | "2CA">("1CA");
  const [components, setComponents] = useState<EditableComponent[]>(PRESET_1CA_EXAM);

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

    if (!initializedDefaults) {
      const currentActiveScale = gsRes.gradingScales.find((s) => s.status === "ACTIVE");
      if (currentActiveScale && currentActiveScale.bands.length > 0) {
        setScaleSystem(detectSystemFromScale(currentActiveScale));
        setBands(
          currentActiveScale.bands.map((b) => ({
            gradeLabel: b.gradeLabel,
            minPercentage: String(Number(b.minPercentage)),
            maxPercentage: String(Number(b.maxPercentage)),
            remark: b.remark ?? "",
          })),
        );
      }

      const activeSessTerms = sessRes.sessions
        .filter((s) => s.status === "ACTIVE")
        .flatMap((s) => s.terms);
      const currentActiveTerm =
        activeSessTerms.find((t) => t.status === "ACTIVE") ??
        sessRes.sessions.flatMap((s) => s.terms).find((t) => t.status === "ACTIVE");
      const existingForTerm = currentActiveTerm
        ? stRes.structures.find(
            (st) => st.academicTerm.id === currentActiveTerm.id && st.components.length > 0,
          )
        : undefined;
      const inheritedStructure =
        existingForTerm ?? stRes.structures.find((st) => st.components.length > 0);
      if (inheritedStructure) {
        setAssessmentLayout(inheritedStructure.components.length >= 3 ? "2CA" : "1CA");
        setComponents(
          inheritedStructure.components.map((c) => ({
            name: c.name,
            code: c.code,
            maxScore: String(Number(c.maxScore)),
          })),
        );
      }
      setInitializedDefaults(true);
    }
  }, [initializedDefaults]);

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
    const canManageScales = Boolean(account?.permissions.includes("grading_scale.manage"));
  const canConfigureAssessments = Boolean(account?.permissions.includes("assessment.configure"));

  return () => {
      active = false;
    };
  }, [router, refreshData]);

  const handleBandChange = (idx: number, field: keyof EditableBand, value: string) => {
    setBands((prev) => prev.map((b, i) => (i === idx ? { ...b, [field]: value } : b)));
  };

  const handleAddBand = () => {
    setBands((prev) => [
      ...prev,
      { gradeLabel: "", minPercentage: "", maxPercentage: "", remark: "" },
    ]);
  };

  const handleRemoveBand = (idx: number) => {
    if (bands.length <= 1) return;
    setBands((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSaveActiveScale = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const parsedBands = bands.map((b, idx) => ({
      gradeLabel: b.gradeLabel.trim(),
      minPercentage: Number(b.minPercentage),
      maxPercentage: Number(b.maxPercentage),
      remark: b.remark.trim() || undefined,
      displayOrder: idx + 1,
    }));

    if (
      parsedBands.some(
        (b) => !b.gradeLabel || Number.isNaN(b.minPercentage) || Number.isNaN(b.maxPercentage),
      )
    ) {
      setError("Complete every grade band's label, min percentage, and max percentage.");
      return;
    }

    const internalName = scaleSystem === "AF" ? "A-F Standard" : "A1-F9 Standard";
    setSubmittingScale(true);
    try {
      const res = await apiFetch<{ gradingScale: GradingScaleRow }>(
        "/api/v1/assessments/grading-scales",
        {
          method: "POST",
          body: JSON.stringify({
            name: internalName,
            activateImmediately: true,
            exclusive: true,
            bands: parsedBands,
          }),
        },
      );
      setNotice(
        `${formatScaleDisplayName(res.gradingScale)} saved and activated for this branch.`,
      );
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save grading scale");
    } finally {
      setSubmittingScale(false);
    }
  };

  const handleComponentChange = (idx: number, field: keyof EditableComponent, value: string) => {
    setComponents((prev) => {
      const updated = prev.map((c, i) => {
        if (i !== idx) return c;
        if (field === "name") {
          const prevAuto = deriveComponentCode(c.name, i);
          const shouldSyncCode = !c.code || c.code === prevAuto;
          return {
            ...c,
            name: value,
            code: shouldSyncCode ? deriveComponentCode(value, i) : c.code,
          };
        }
        return {
          ...c,
          [field]: field === "code" ? value.toUpperCase().replace(/[^A-Z0-9_]/g, "") : value,
        };
      });

      if (field === "maxScore" && value.trim() !== "") {
        const num = Number(value);
        const roundTwo = (n: number) => Math.round(n * 100) / 100;
        if (Number.isFinite(num) && num > 0 && num < 100) {
          if (updated.length === 2) {
            const otherIdx = idx === 0 ? 1 : 0;
            updated[otherIdx] = {
              ...updated[otherIdx]!,
              maxScore: String(roundTwo(100 - num)),
            };
          } else if (updated.length > 2) {
            const lastIdx = updated.length - 1;
            if (idx < lastIdx) {
              const otherNonLastSum = updated
                .slice(0, lastIdx)
                .reduce((sum, item, i) => sum + (i === idx ? num : Number(item.maxScore) || 0), 0);
              const remainingForLast = roundTwo(100 - otherNonLastSum);
              if (remainingForLast > 0 && remainingForLast < 100) {
                updated[lastIdx] = {
                  ...updated[lastIdx]!,
                  maxScore: String(remainingForLast),
                };
              }
            } else {
              const remainingForPreceding = roundTwo(100 - num);
              if (remainingForPreceding > 0) {
                const count = lastIdx;
                const baseShare = roundTwo(remainingForPreceding / count);
                let allocated = 0;
                for (let i = 0; i < count; i += 1) {
                  const share =
                    i === count - 1 ? roundTwo(remainingForPreceding - allocated) : baseShare;
                  allocated = roundTwo(allocated + share);
                  updated[i] = { ...updated[i]!, maxScore: String(share) };
                }
              }
            }
          }
        }
      }

      return updated;
    });
  };

  const handleAddComponent = () => {
    if (components.length >= 10) return;
    const nextIdx = components.length + 1;
    setComponents((prev) => [...prev, { name: "", code: `CA${nextIdx}`, maxScore: "" }]);
  };

  const handleRemoveComponent = (idx: number) => {
    if (components.length <= 1) return;
    setComponents((prev) => prev.filter((_, i) => i !== idx));
  };

  const allTerms = sessions.flatMap((s) =>
    s.terms.map((t) => ({
      ...t,
      sessionId: s.id,
      sessionName: s.name,
      sessionStatus: s.status,
    })),
  );
  const activeTerm =
    allTerms.find((t) => t.sessionStatus === "ACTIVE" && t.status === "ACTIVE") ??
    allTerms.find((t) => t.status === "ACTIVE") ??
    null;
  const activeScale = scales.find((s) => s.status === "ACTIVE") ?? null;

  const handleApplyBranchStandard = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeTerm || !activeScale) return;
    setError(null);
    setNotice(null);

    const parsedComponents = components.map((c, idx) => ({
      name: c.name.trim(),
      code: (c.code.trim() || deriveComponentCode(c.name, idx)).toUpperCase(),
      maxScore: Number(c.maxScore),
      displayOrder: idx + 1,
      isRequired: true,
    }));

    if (
      parsedComponents.some(
        (c) => !c.name || !c.code || Number.isNaN(c.maxScore) || c.maxScore <= 0,
      )
    ) {
      setError("Complete every assessment component name, code, and positive max score.");
      return;
    }

    setSubmittingStandard(true);
    try {
      const res = await apiFetch<{
        createdCount: number;
        updatedCount: number;
        skippedLockedCount: number;
        totalTargeted: number;
      }>("/api/v1/assessments/structures/apply-branch-standard", {
        method: "POST",
        body: JSON.stringify({
          academicTermId: activeTerm.id,
          gradingScaleId: activeScale.id,
          components: parsedComponents,
        }),
      });
      setNotice(
        `Applied branch standard to ${res.totalTargeted} subject(s) in ${activeTerm.name}: ${res.createdCount} created, ${res.updatedCount} updated${
          res.skippedLockedCount > 0 ? `, ${res.skippedLockedCount} locked/in-use skipped` : ""
        }.`,
      );
      await refreshData();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to apply branch assessment standard",
      );
    } finally {
      setSubmittingStandard(false);
    }
  };

  const termSessionSubjects = activeTerm
    ? classSubjects.filter((cs) => cs.academicSessionId === activeTerm.sessionId)
    : [];
  const activeTermStructures = activeTerm
    ? structures.filter((st) => st.academicTerm.id === activeTerm.id)
    : [];
  const unlockedEditableCount = termSessionSubjects.filter((cs) => {
    const existing = activeTermStructures.find((st) => st.classSubject.id === cs.id);
    return !existing || existing.status !== "LOCKED";
  }).length;

  const activeStructuresCount = structures.filter((s) => s.status === "ACTIVE").length;
  const lockedStructuresCount = structures.filter((s) => s.status === "LOCKED").length;
  const totalCheck = components.reduce((sum, c) => sum + (Number(c.maxScore) || 0), 0);
  const roundedTotalCheck = Math.round(totalCheck * 100) / 100;

  const isScaleDirty = (() => {
    if (!activeScale) return true;
    if (detectSystemFromScale(activeScale) !== scaleSystem) return true;
    if (activeScale.bands.length !== bands.length) return true;
    return bands.some((b, idx) => {
      const saved = activeScale.bands[idx];
      if (!saved) return true;
      const canManageScales = Boolean(account?.permissions.includes("grading_scale.manage"));
  const canConfigureAssessments = Boolean(account?.permissions.includes("assessment.configure"));

  return (
        b.gradeLabel.trim() !== saved.gradeLabel.trim() ||
        Number(b.minPercentage) !== Number(saved.minPercentage) ||
        Number(b.maxPercentage) !== Number(saved.maxPercentage) ||
        b.remark.trim() !== (saved.remark ?? "").trim()
      );
    });
  })();

  const hasValidComponents = components.every((c, idx) => {
    const code = (c.code.trim() || deriveComponentCode(c.name, idx)).toUpperCase();
    const score = Number(c.maxScore);
    return Boolean(c.name.trim()) && Boolean(code) && Number.isFinite(score) && score > 0;
  });

  const needsApplyToTerm = (() => {
    if (!activeTerm || !activeScale || termSessionSubjects.length === 0) return false;
    const editableSubjects = termSessionSubjects.filter((cs) => {
      const existing = activeTermStructures.find((st) => st.classSubject.id === cs.id);
      return !existing || existing.status !== "LOCKED";
    });
    if (editableSubjects.length === 0) return false;
    return editableSubjects.some((cs) => {
      const existing = activeTermStructures.find((st) => st.classSubject.id === cs.id);
      if (!existing) return true;
      if (existing.gradingScale.id !== activeScale.id) return true;
      if (existing.components.length !== components.length) return true;
      return components.some((c, idx) => {
        const ex = existing.components[idx];
        if (!ex) return true;
        const canManageScales = Boolean(account?.permissions.includes("grading_scale.manage"));
  const canConfigureAssessments = Boolean(account?.permissions.includes("assessment.configure"));

  return (
          c.name.trim() !== ex.name.trim() ||
          (c.code.trim() || deriveComponentCode(c.name, idx)).toUpperCase() !==
            ex.code.trim().toUpperCase() ||
          Number(c.maxScore) !== Number(ex.maxScore)
        );
      });
    });
  })();

  const canManageScales = Boolean(account?.permissions.includes("grading_scale.manage"));
  const canConfigureAssessments = Boolean(account?.permissions.includes("assessment.configure"));

  return (
    <AppShell activeNav="assessments" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Grading & Assessments"]}
        title="Branch Grading & Assessment Standard"
        subtitle="Select your branch grading system and configure CA + Exam weights for the active term."
        meta={<StatusBadge tone="lime">UNROUNDED GRADING RULE</StatusBadge>}
      />

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Active Grading System"
          value={activeScale ? formatScaleDisplayName(activeScale) : "Not Set"}
          subtext={activeScale ? `${activeScale.bands.length} active grade bands` : "Select A–F or A1–F9 below"}
          icon={<Award className="w-4 h-4" />}
          tone={activeScale ? "success" : "warning"}
        />
        <KpiCard
          label="Active Term Coverage"
          value={
            activeTerm
              ? `${activeTermStructures.length} / ${termSessionSubjects.length}`
              : "No Active Term"
          }
          subtext={activeTerm ? `${activeTerm.sessionName} · ${activeTerm.name}` : "Activate a term first"}
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Active Structures"
          value={activeStructuresCount}
          subtext="Ready for score entry"
          icon={<ClipboardCheck className="w-4 h-4" />}
        />
        <KpiCard
          label="Locked Structures"
          value={lockedStructuresCount}
          subtext="Preserved after submissions"
          icon={<Layers className="w-4 h-4" />}
        />
      </section>

      {loading ? (
        <InlineLoadingState label="Loading branch grading & assessments..." />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* 1. Branch Grading Scale */}
            <SectionCard
              title="1. Branch Grading System"
              description="Choose A–F or A1–F9, customize percentage ranges if needed, and save as your active branch scale."
              actions={
                activeScale ? (
                  <StatusBadge status="ACTIVE" dot>
                    {formatScaleDisplayName(activeScale)}
                  </StatusBadge>
                ) : (
                  <StatusBadge tone="warning">Not Activated</StatusBadge>
                )
              }
            >
              <form onSubmit={handleSaveActiveScale} className="space-y-4 text-xs">
                <div className="space-y-1.5">
                  <label className="font-semibold block">Choose Grading System</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setScaleSystem("AF");
                        setBands(PRESET_AF_BANDS);
                      }}
                      className={`px-3 py-2 rounded-[var(--radius-md)] text-xs font-semibold border transition-colors ${
                        scaleSystem === "AF"
                          ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] border-[var(--brand-primary)]"
                          : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)]"
                      }`}
                    >
                      A – F (6 Grades)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setScaleSystem("A1F9");
                        setBands(PRESET_WAEC_BANDS);
                      }}
                      className={`px-3 py-2 rounded-[var(--radius-md)] text-xs font-semibold border transition-colors ${
                        scaleSystem === "A1F9"
                          ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] border-[var(--brand-primary)]"
                          : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)]"
                      }`}
                    >
                      A1 – F9 (9 Grades)
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold">Grade Bands ({bands.length})</label>
                    <button
                      type="button"
                      onClick={handleAddBand}
                      className="inline-flex items-center gap-1 font-semibold text-[var(--brand-primary-ink)] dark:text-[var(--brand-primary)] hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Grade Band</span>
                    </button>
                  </div>

                  <div className="space-y-2">
                    <div className="grid grid-cols-12 gap-2 px-2 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <span className="col-span-3">Grade</span>
                      <span className="col-span-2">Min %</span>
                      <span className="col-span-2">Max %</span>
                      <span className="col-span-4">Remark (Shown on Report Cards)</span>
                      <span className="col-span-1" />
                    </div>
                    {bands.map((band, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-2 items-center p-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40"
                      >
                        <input
                          type="text"
                          required
                          maxLength={20}
                          value={band.gradeLabel}
                          onChange={(e) => handleBandChange(idx, "gradeLabel", e.target.value)}
                          placeholder="Grade"
                          aria-label={`Grade label row ${idx + 1}`}
                          className="col-span-3 px-2 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-semibold"
                        />
                        <input
                          type="number"
                          required
                          step="0.01"
                          min={0}
                          max={100}
                          value={band.minPercentage}
                          onChange={(e) => handleBandChange(idx, "minPercentage", e.target.value)}
                          placeholder="Min %"
                          aria-label={`Min percentage row ${idx + 1}`}
                          className="col-span-2 px-2 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular"
                        />
                        <input
                          type="number"
                          required
                          step="0.01"
                          min={0}
                          max={100}
                          value={band.maxPercentage}
                          onChange={(e) => handleBandChange(idx, "maxPercentage", e.target.value)}
                          placeholder="Max %"
                          aria-label={`Max percentage row ${idx + 1}`}
                          className="col-span-2 px-2 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular"
                        />
                        <input
                          type="text"
                          maxLength={150}
                          value={band.remark}
                          onChange={(e) => handleBandChange(idx, "remark", e.target.value)}
                          placeholder="Remark (Optional)"
                          aria-label={`Remark row ${idx + 1}`}
                          className="col-span-4 px-2 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                        />
                        <button
                          type="button"
                          disabled={bands.length <= 1}
                          onClick={() => handleRemoveBand(idx)}
                          aria-label={`Remove band row ${idx + 1}`}
                          className="col-span-1 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-error)] disabled:opacity-30"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <PrimaryButton
                  type="submit"
                  disabled={!canManageScales || submittingScale || bands.length === 0 || !isScaleDirty}
                  disabledReason={
                    !canManageScales
                      ? "Your account needs the grading_scale.manage permission to change grading scales."
                      : !isScaleDirty
                        ? "This grading system configuration is already active."
                        : undefined
                  }
                  className="w-full"
                >
                  {submittingScale
                    ? "Saving Grading System..."
                    : isScaleDirty
                      ? `Use ${scaleSystem === "AF" ? "A – F" : "A1 – F9"} as Branch Grading System`
                      : `${scaleSystem === "AF" ? "A – F" : "A1 – F9"} Grading System Active`}
                </PrimaryButton>
              </form>
            </SectionCard>

            {/* 2. Branch Assessment Rule (Active Term + Active Scale only) */}
            <SectionCard
              title="2. Active Term Assessment Rule"
              description="Configure CA & Exam weights totaling 100 and apply across every subject in the active term."
              actions={<Sliders className="w-4 h-4 text-[var(--text-muted)]" />}
            >
              <form onSubmit={handleApplyBranchStandard} className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                      Active Term
                    </span>
                    {activeTerm ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold truncate">
                          {activeTerm.sessionName} · {activeTerm.name}
                        </span>
                        <StatusBadge status="ACTIVE" dot>
                          ACTIVE
                        </StatusBadge>
                      </div>
                    ) : (
                      <span className="text-xs text-[var(--status-warning)] font-medium">
                        No active term — activate one in Classes &amp; Academics.
                      </span>
                    )}
                  </div>

                  <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 space-y-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                      Active Grading System
                    </span>
                    {activeScale ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold truncate">
                          {formatScaleDisplayName(activeScale)}
                        </span>
                        <StatusBadge status="ACTIVE" dot>
                          ACTIVE
                        </StatusBadge>
                      </div>
                    ) : (
                      <span className="text-xs text-[var(--status-warning)] font-medium">
                        Not set — choose A–F or A1–F9 on the left first.
                      </span>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="font-semibold block">Assessment Structure</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAssessmentLayout("1CA");
                        setComponents(PRESET_1CA_EXAM);
                      }}
                      className={`px-3 py-2 rounded-[var(--radius-md)] text-xs font-semibold border transition-colors ${
                        assessmentLayout === "1CA"
                          ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] border-[var(--brand-primary)]"
                          : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)]"
                      }`}
                    >
                      1 CA + Exam
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAssessmentLayout("2CA");
                        setComponents(PRESET_2CA_EXAM);
                      }}
                      className={`px-3 py-2 rounded-[var(--radius-md)] text-xs font-semibold border transition-colors ${
                        assessmentLayout === "2CA"
                          ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] border-[var(--brand-primary)]"
                          : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)]"
                      }`}
                    >
                      2 CAs + Exam
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="font-semibold">
                      Assessment Components ({components.length})
                    </label>
                    {components.length < 10 && (
                      <button
                        type="button"
                        onClick={handleAddComponent}
                        className="inline-flex items-center gap-1 font-semibold text-[var(--brand-primary-ink)] dark:text-[var(--brand-primary)] hover:underline"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Component</span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    {components.map((comp, idx) => (
                      <div
                        key={idx}
                        className="grid grid-cols-12 gap-2 items-center p-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40"
                      >
                        <input
                          type="text"
                          required
                          maxLength={100}
                          value={comp.name}
                          onChange={(e) => handleComponentChange(idx, "name", e.target.value)}
                          placeholder="Name (e.g. First CA)"
                          aria-label={`Component name row ${idx + 1}`}
                          className="col-span-6 px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
                        />
                        <input
                          type="text"
                          required
                          maxLength={40}
                          value={comp.code}
                          onChange={(e) => handleComponentChange(idx, "code", e.target.value)}
                          placeholder="Code"
                          aria-label={`Component code row ${idx + 1}`}
                          className="col-span-3 px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular uppercase"
                        />
                        <input
                          type="number"
                          required
                          step="0.5"
                          min={0.5}
                          max={100}
                          value={comp.maxScore}
                          onChange={(e) => handleComponentChange(idx, "maxScore", e.target.value)}
                          placeholder="Max"
                          aria-label={`Component max score row ${idx + 1}`}
                          className="col-span-2 px-2 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular"
                        />
                        <button
                          type="button"
                          disabled={components.length <= 1}
                          onClick={() => handleRemoveComponent(idx)}
                          aria-label={`Remove component row ${idx + 1}`}
                          className="col-span-1 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-error)] disabled:opacity-30"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[var(--text-muted)] font-medium">Combined Total</span>
                  <StatusBadge tone={roundedTotalCheck === 100 ? "success" : "warning"}>
                    {roundedTotalCheck} / 100
                  </StatusBadge>
                </div>

                {activeTerm && (
                  <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 text-[11px] text-[var(--text-muted)] leading-relaxed">
                    Applies to all active subjects in{" "}
                    <strong className="text-[var(--text-primary)]">
                      {activeTerm.sessionName} · {activeTerm.name}
                    </strong>{" "}
                    ({termSessionSubjects.length} subject(s) in session; {unlockedEditableCount}{" "}
                    editable,{" "}
                    {Math.max(0, termSessionSubjects.length - unlockedEditableCount)} locked).
                  </div>
                )}

                <PrimaryButton
                  type="submit"
                  disabled={
                    !canConfigureAssessments ||
                    submittingStandard ||
                    !activeTerm ||
                    !activeScale ||
                    !hasValidComponents ||
                    roundedTotalCheck !== 100 ||
                    termSessionSubjects.length === 0 ||
                    !needsApplyToTerm
                  }
                  disabledReason={
                    !canConfigureAssessments
                      ? "Your account needs the assessment.configure permission to update assessment rules."
                      : !activeTerm
                        ? "Create and activate an academic session and term first."
                        : !activeScale
                          ? "Save a branch grading scale first."
                          : termSessionSubjects.length === 0
                            ? "Add subjects to at least one class in this session first."
                            : !hasValidComponents
                              ? "Complete every assessment component name, code, and positive max score."
                              : roundedTotalCheck !== 100
                                ? "Assessment component scores must total 100."
                                : !needsApplyToTerm
                                  ? "This assessment rule is already applied to all active-term subjects."
                                  : undefined
                  }
                  className="w-full"
                >
                  {submittingStandard
                    ? "Applying to Term Subjects..."
                    : needsApplyToTerm || !activeScale || !activeTerm
                      ? "Apply Branch Standard to Active Term"
                      : "Branch Standard Applied to Active Term"}
                </PrimaryButton>
              </form>
            </SectionCard>
          </div>
        </div>
      )}
    </AppShell>
  );
}
