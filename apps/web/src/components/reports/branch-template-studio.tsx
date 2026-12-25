"use client";

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import type { ReportTemplateDefinitionDto } from "@bolxolve/contracts";
import {
  AlertTriangle,
  Code2,
  Copy,
  Download,
  FileText,
  Palette,
  Save,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  InlineLoadingState,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch, getCsrfTokenFromDocument } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

interface ActiveTemplateResponse {
  activeVersion: {
    id: string;
    versionNumber: number;
    status: string;
    activatedAt: string | null;
    definition: Partial<ReportTemplateDefinitionDto>;
    template: {
      id: string;
      name: string;
      description: string | null;
    };
  } | null;
  organizationDefaultDefinition?: Partial<ReportTemplateDefinitionDto> | null;
  effectiveDefinition?: Partial<ReportTemplateDefinitionDto> | null;
  effectiveSource?: "BRANCH" | "ORGANIZATION" | "DEFAULT";
}

interface OrganizationTemplateResponse {
  organization: {
    id: string;
    name: string;
    logoUrl: string | null;
  };
  definition: Partial<ReportTemplateDefinitionDto> | null;
}

const DEFAULT_DEF: ReportTemplateDefinitionDto = {
  mode: "preset",
  preset: "modern",
  primaryColor: "#1e3a8a",
  motto: "",
  headerSubtitle: "",
  footerNote: "",
  classTeacherSignatureLabel: "Class Teacher's Signature",
  principalSignatureLabel: "Principal / Head of School",
  showAttendanceSection: false,
  showComments: true,
  showGradingScaleLegend: true,
  showGradeRemark: true,
  customPdfScript: "",
};

function normalizeDef(
  raw?: Partial<ReportTemplateDefinitionDto> | null,
): ReportTemplateDefinitionDto {
  return {
    mode: raw?.mode === "custom" ? "custom" : "preset",
    preset:
      raw?.preset === "classic" || raw?.preset === "minimal" || raw?.preset === "detailed"
        ? raw.preset
        : "modern",
    primaryColor: raw?.primaryColor || DEFAULT_DEF.primaryColor,
    motto: raw?.motto ?? "",
    headerSubtitle: raw?.headerSubtitle ?? "",
    footerNote: raw?.footerNote ?? "",
    classTeacherSignatureLabel:
      raw?.classTeacherSignatureLabel || DEFAULT_DEF.classTeacherSignatureLabel,
    principalSignatureLabel:
      raw?.principalSignatureLabel || DEFAULT_DEF.principalSignatureLabel,
    showAttendanceSection: Boolean(raw?.showAttendanceSection),
    showComments: raw?.showComments ?? true,
    showGradingScaleLegend: raw?.showGradingScaleLegend ?? true,
    showGradeRemark: raw?.showGradeRemark ?? true,
    customPdfScript: raw?.customPdfScript ?? "",
  };
}

const MASTER_REPORT_AI_PROMPT = `You are an expert PDFKit school report card design engineer.
Analyze the attached school report card sample image and write the function \`async function renderReportCardPDF(doc, report, school, helpers)\` in pure, error-free JavaScript.

RUNTIME ENVIRONMENT & CONTEXT:
- Document: A4 portrait (margin: 36, size: 'A4', usable width: 523.28 pt from x=36 to x=559.28)
- Fonts Available: Built-in PDFKit fonts only: 'Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique'
- Parameters:
  * doc: PDFDocument instance
  * school: { organizationName, branchName, address, phone, logoUrl, logoBuffer }
  * report:
    - scope: 'TERM' | 'ANNUAL' | 'CUSTOM'
    - sessionName, periodLabel
    - student: { admissionNumber, fullName, className }
    - summary: { overallAverage, gradeLabel, gradeRemark, cumulativeAverage, classPosition, showSubjectPosition, showClassPosition, subjectCount }
    - assessmentColumns: optional array [{ code, title, maxScore }] (present on single-term sheets, e.g. CA1, CA2, EXAM)
    - subjects: array [{ code, name, status, componentScores, totalScore, termCount, totalSelectedTerms, percentageDisplay, gradeLabel, gradeRemark, subjectPosition }]
    - comments: [{ type, body }]
    - gradingBands: [{ gradeLabel, minScore, maxScore, remark }]
  * helpers:
    - helpers.formatPercent(num) // returns "83.25%" or "—"
    - helpers.sanitizeText(str)
    - helpers.drawLogo(doc, x, y, { fit: [48, 48] }) // returns true if logoBuffer rendered

STRICT SYNTAX & STABILITY RULES:
1. Pure vanilla JavaScript ONLY. Do NOT use TypeScript types, 'import', 'export', or 'require'.
2. Keep method calls explicit (avoid multi-line chaining) and match every '(' and '{'.
3. NEVER show Class Position unless \`report.summary.showClassPosition\` is true. NEVER show Subject Position unless \`report.summary.showSubjectPosition\` is true.
4. Handle BOTH single-term (\`report.assessmentColumns\` present -> show CA breakdown & Total) and combined/annual reports (no \`assessmentColumns\` -> show \`termCount\` / Average %).
5. Return ONLY \`async function renderReportCardPDF(doc, report, school, helpers) { ... }\`.`;

export function BranchReportTemplateStudio({
  mode,
  branchId,
  branchName,
  organizationId,
  organizationName,
  allowCustomCode,
  canEdit = true,
}: {
  mode: "branch" | "platform" | "organization";
  branchId?: string;
  branchName?: string;
  organizationId?: string;
  organizationName?: string;
  allowCustomCode?: boolean;
  canEdit?: boolean;
}) {
  const canUseCustomCode = allowCustomCode ?? mode === "platform";
  const { setError, setNotice } = useFeedback();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  const [templateName, setTemplateName] = useState("Branch Official Report Card");
  const [activeVersionNum, setActiveVersionNum] = useState<number | null>(null);
  const [effectiveSource, setEffectiveSource] = useState<"BRANCH" | "ORGANIZATION" | "DEFAULT">(
    "DEFAULT",
  );
  const [hasOrgFallback, setHasOrgFallback] = useState(false);
  const [hasSavedOrgTemplate, setHasSavedOrgTemplate] = useState(false);
  const [def, setDef] = useState<ReportTemplateDefinitionDto>(DEFAULT_DEF);
  const [initialDefKey, setInitialDefKey] = useState<string>(JSON.stringify(DEFAULT_DEF));

  const loadActive = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === "organization") {
        const query = organizationId
          ? `?organizationId=${encodeURIComponent(organizationId)}`
          : "";
        const res = await apiFetch<OrganizationTemplateResponse>(
          `/api/v1/reports/templates/organization${query}`,
        );
        if (res.definition) {
          const normalized = normalizeDef(res.definition);
          setDef(normalized);
          setInitialDefKey(JSON.stringify(normalized));
          setHasSavedOrgTemplate(true);
          setEffectiveSource("ORGANIZATION");
        } else {
          setDef(DEFAULT_DEF);
          setInitialDefKey("");
          setHasSavedOrgTemplate(false);
          setEffectiveSource("DEFAULT");
        }
        setActiveVersionNum(null);
        return;
      }

      const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : "";
      const res = await apiFetch<ActiveTemplateResponse>(`/api/v1/reports/templates/active${query}`);
      setHasOrgFallback(Boolean(res.organizationDefaultDefinition));
      setEffectiveSource(
        res.effectiveSource ??
          (res.activeVersion
            ? "BRANCH"
            : res.organizationDefaultDefinition
              ? "ORGANIZATION"
              : "DEFAULT"),
      );

      if (res.activeVersion) {
        const normalized = normalizeDef(res.activeVersion.definition);
        setTemplateName(res.activeVersion.template.name || "Branch Official Report Card");
        setActiveVersionNum(res.activeVersion.versionNumber);
        setDef(normalized);
        setInitialDefKey(JSON.stringify(normalized));
      } else if (res.effectiveDefinition) {
        const normalized = normalizeDef(res.effectiveDefinition);
        setActiveVersionNum(null);
        setDef(normalized);
        setInitialDefKey(JSON.stringify(normalized));
      } else {
        setActiveVersionNum(null);
        setDef(DEFAULT_DEF);
        setInitialDefKey("");
      }
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : mode === "organization"
            ? "Unable to load organization report card template"
            : "Unable to load branch report card template",
      );
    } finally {
      setLoading(false);
    }
  }, [mode, branchId, organizationId, setError]);

  useEffect(() => {
    void loadActive();
  }, [loadActive]);

  const isDirty = JSON.stringify(def) !== initialDefKey;

  const handleScriptFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 100 * 1024) {
      setError("Template script file must be smaller than 100 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      setDef((prev) => ({ ...prev, mode: "custom", customPdfScript: content }));
      setPreviewError(null);
    };
    reader.readAsText(file);
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(MASTER_REPORT_AI_PROMPT);
      setNotice(
        "Copied Master Report Card AI Prompt. Attach the school's report card image in Claude/ChatGPT, paste the generated function below, and click Download Sample PDF.",
      );
    } catch {
      setError("Unable to copy prompt automatically.");
    }
  };

  const resolveValidHexColor = (value: string): string => {
    const trimmed = value.trim();
    const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
    if (/^#[0-9a-fA-F]{6}$/.test(withHash)) return withHash;
    if (/^#[0-9a-fA-F]{3}$/.test(withHash)) {
      const [, r, g, b] = withHash;
      return `#${r}${r}${g}${g}${b}${b}`;
    }
    return DEFAULT_DEF.primaryColor;
  };

  const buildCleanedDefinition = (): ReportTemplateDefinitionDto => ({
    ...def,
    primaryColor: resolveValidHexColor(def.primaryColor),
    motto: def.motto?.trim() || undefined,
    headerSubtitle: def.headerSubtitle?.trim() || undefined,
    footerNote: def.footerNote?.trim() || undefined,
    classTeacherSignatureLabel:
      def.classTeacherSignatureLabel?.trim() || DEFAULT_DEF.classTeacherSignatureLabel,
    principalSignatureLabel:
      def.principalSignatureLabel?.trim() || DEFAULT_DEF.principalSignatureLabel,
    customPdfScript: def.mode === "custom" ? def.customPdfScript : undefined,
  });

  const handlePreviewSamplePdf = async () => {
    setPreviewing(true);
    setPreviewError(null);
    setError(null);
    setNotice(null);
    try {
      const csrf = getCsrfTokenFromDocument();
      const endpoint =
        mode === "organization"
          ? "/api/v1/reports/templates/organization/sample-pdf"
          : "/api/v1/reports/templates/sample-pdf";
      const payload =
        mode === "organization"
          ? { ...(organizationId ? { organizationId } : {}), definition: buildCleanedDefinition() }
          : { ...(branchId ? { branchId } : {}), definition: buildCleanedDefinition() };
      const response = await fetch(endpoint, {
        method: "POST",
        credentials: "include",
        headers: {
          "content-type": "application/json",
          ...(csrf ? { "x-csrf-token": csrf } : {}),
        },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const errPayload = await response.json().catch(() => null);
        const msg = errPayload?.error?.message ?? "Sample PDF preview failed";
        setPreviewError(msg);
        throw new Error(msg);
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      const downloadPrefix = (
        mode === "organization" ? organizationName ?? "organization" : branchName ?? "branch"
      ).replace(/[^a-zA-Z0-9]+/g, "-");
      anchor.download = `${downloadPrefix}-sample-report.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Downloaded sample report card PDF using the current form settings.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sample PDF preview failed");
    } finally {
      setPreviewing(false);
    }
  };

  const handleResetToOrgDefault = async () => {
    setResetting(true);
    setPreviewError(null);
    setError(null);
    setNotice(null);
    try {
      const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : "";
      const res = await apiFetch<ActiveTemplateResponse>(
        `/api/v1/reports/templates/branch${query}`,
        { method: "DELETE" },
      );
      const normalized = normalizeDef(res.effectiveDefinition ?? res.organizationDefaultDefinition);
      setActiveVersionNum(null);
      setEffectiveSource(res.effectiveSource ?? "ORGANIZATION");
      setHasOrgFallback(Boolean(res.organizationDefaultDefinition));
      setDef(normalized);
      setInitialDefKey(JSON.stringify(normalized));
      setNotice("Reverted branch report template to inherit the Organization Settings default.");
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to revert branch template to organization default",
      );
    } finally {
      setResetting(false);
    }
  };

  const handleSaveTemplate = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setPreviewError(null);
    setError(null);
    setNotice(null);
    try {
      if (mode === "organization") {
        const res = await apiFetch<OrganizationTemplateResponse>(
          "/api/v1/reports/templates/organization",
          {
            method: "PUT",
            body: JSON.stringify({
              ...(organizationId ? { organizationId } : {}),
              definition: buildCleanedDefinition(),
            }),
          },
        );
        const savedNorm = normalizeDef(res.definition);
        setDef(savedNorm);
        setInitialDefKey(JSON.stringify(savedNorm));
        setHasSavedOrgTemplate(true);
        setEffectiveSource("ORGANIZATION");
        setNotice(
          `Saved organization default report card template (${savedNorm.mode === "custom" ? "Custom Template" : savedNorm.preset}). Branches without custom overrides will use it automatically.`,
        );
        return;
      }

      const res = await apiFetch<{
        version: { versionNumber: number; definition: Partial<ReportTemplateDefinitionDto> };
      }>("/api/v1/reports/templates/branch", {
        method: "PUT",
        body: JSON.stringify({
          ...(branchId ? { branchId } : {}),
          name: templateName.trim() || "Branch Official Report Card",
          description:
            def.mode === "custom"
              ? "Platform-managed custom report card layout"
              : `Branch ${def.preset} report card layout`,
          activate: true,
          definition: buildCleanedDefinition(),
        }),
      });
      const savedNorm = normalizeDef(res.version.definition);
      setActiveVersionNum(res.version.versionNumber);
      setEffectiveSource("BRANCH");
      setDef(savedNorm);
      setInitialDefKey(JSON.stringify(savedNorm));
      setNotice(
        `Activated report card template (${savedNorm.mode === "custom" ? "Custom Template" : savedNorm.preset}) across the branch.`,
      );
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : "Failed to save report card template";
      setPreviewError(msg);
      setError(msg);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <SectionCard
        title={
          mode === "organization"
            ? "Report Card Format & Organization Default"
            : "Report Card Format & Branch Template"
        }
      >
        <InlineLoadingState
          label={
            mode === "organization"
              ? "Loading organization report template..."
              : "Loading branch report template..."
          }
        />
      </SectionCard>
    );
  }

  return (
    <SectionCard
      title={
        mode === "organization"
          ? "Report Card Format & Organization Default"
          : "Report Card Format & Branch Template"
      }
      description={
        mode === "organization"
          ? "Configure a default A4 PDF report card layout across your organization. Branches inherit this automatically unless a branch saves its own customization."
          : mode === "platform"
            ? "Configure this branch's active report card layout or attach a custom design for every student PDF."
            : "Customize the official A4 PDF layout applied to all Term, Annual, and Student Portal report card downloads in this branch."
      }
      actions={
        <div className="flex items-center gap-2">
          {mode === "organization" ? (
            hasSavedOrgTemplate && (
              <StatusBadge status="ACTIVE" dot>
                Default Active
              </StatusBadge>
            )
          ) : activeVersionNum !== null || effectiveSource === "BRANCH" ? (
            <StatusBadge status="ACTIVE" dot>
              {hasOrgFallback ? "Branch Override" : "Active"}
            </StatusBadge>
          ) : effectiveSource === "ORGANIZATION" ? (
            <StatusBadge tone="info" dot>
              Inherited from Organization
            </StatusBadge>
          ) : null}
          <SecondaryButton
            type="button"
            disabled={previewing}
            onClick={() => void handlePreviewSamplePdf()}
            className="py-1.5 px-3 text-xs"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{previewing ? "Rendering..." : "Download Sample PDF"}</span>
          </SecondaryButton>
        </div>
      }
    >
      <form onSubmit={handleSaveTemplate} className="space-y-5 text-xs">
        {mode !== "organization" && effectiveSource === "ORGANIZATION" && (
          <div className="p-3 rounded-[var(--radius-md)] bg-sky-500/10 border border-sky-500/30 text-[var(--text-primary)] flex items-center justify-between gap-3">
            <span>
              This branch is inheriting the default layout configured in{" "}
              <strong>Organization Settings</strong>. Adjust any setting below and click{" "}
              <strong>Save &amp; Activate Template</strong> to customize this branch independently.
            </span>
          </div>
        )}

        {mode !== "organization" && effectiveSource === "BRANCH" && hasOrgFallback && canEdit && (
          <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[var(--text-muted)] flex flex-wrap items-center justify-between gap-3">
            <span>
              This branch uses its own custom settings instead of the Organization Settings default.
            </span>
            <SecondaryButton
              type="button"
              disabled={resetting}
              onClick={() => void handleResetToOrgDefault()}
              className="py-1 px-2.5 text-[11px] shrink-0"
            >
              {resetting ? "Reverting..." : "Use Organization Default"}
            </SecondaryButton>
          </div>
        )}
        {!canUseCustomCode && def.mode === "custom" && (
          <div className="p-3 rounded-[var(--radius-md)] bg-amber-500/10 border border-amber-500/30 text-amber-300 flex items-center justify-between gap-3">
            <span>
              {mode === "organization"
                ? "This organization currently uses a Super Admin Custom Report Template as its default. Saving a visual preset below will replace it for branches without overrides."
                : "This branch currently uses a Platform Custom Report Template. Saving a visual preset below will replace it for future report card downloads."}
            </span>
            {canEdit && (
              <SecondaryButton
                type="button"
                onClick={() => setDef((prev) => ({ ...prev, mode: "preset" }))}
                className="py-1 px-2.5 text-[11px] shrink-0"
              >
                Switch to Standard Preset
              </SecondaryButton>
            )}
          </div>
        )}

        {canUseCustomCode && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              disabled={!canEdit}
              onClick={() => setDef((prev) => ({ ...prev, mode: "preset" }))}
              className={`p-3.5 rounded-[var(--radius-md)] border text-left transition-colors ${
                def.mode === "preset"
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10"
                  : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-sm flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5" /> Standard Visual Presets
                </span>
                <StatusBadge tone={def.mode === "preset" ? "info" : "neutral"}>
                  Ready-to-Use
                </StatusBadge>
              </div>
              <p className="text-[var(--text-muted)]">
                Structured A4 report card layouts with customizable colors, motto, remarks, and signatures.
              </p>
            </button>

            <button
              type="button"
              disabled={!canEdit}
              onClick={() => setDef((prev) => ({ ...prev, mode: "custom" }))}
              className={`p-3.5 rounded-[var(--radius-md)] border text-left transition-colors ${
                def.mode === "custom"
                  ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10"
                  : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-sm flex items-center gap-1.5">
                  <Code2 className="w-3.5 h-3.5" /> Custom Template Code
                </span>
                <StatusBadge tone={def.mode === "custom" ? "info" : "neutral"}>
                  Super Admin
                </StatusBadge>
              </div>
              <p className="text-[var(--text-muted)]">
                Paste or upload a custom report card template for an exact school layout match.
              </p>
            </button>
          </div>
        )}

        {(def.mode === "preset" || !canUseCustomCode) && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {(
                [
                  {
                    id: "modern",
                    title: "Modern Academic",
                    desc: "Branded banner header, bio grid & clean term columns.",
                  },
                  {
                    id: "detailed",
                    title: "Active Term Breakdown",
                    desc: "Shows active term CA/Exam & total alongside other term totals.",
                  },
                  {
                    id: "classic",
                    title: "Classic Ledger",
                    desc: "Double-bordered school ledger & traditional formal layout.",
                  },
                  {
                    id: "minimal",
                    title: "Minimal Monochrome",
                    desc: "Crisp hairline print design for low-ink monochrome printing.",
                  },
                ] as const
              ).map((p) => {
                const selected = def.mode === "preset" && def.preset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => setDef((prev) => ({ ...prev, mode: "preset", preset: p.id }))}
                    className={`p-3 rounded-[var(--radius-md)] border text-left transition-colors ${
                      selected
                        ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/10"
                        : "border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-sm">
                      <FileText className="w-3.5 h-3.5" />
                      <span>{p.title}</span>
                    </div>
                    <p className="text-[var(--text-muted)] mt-1">{p.desc}</p>
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="font-semibold block">Accent Color</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    disabled={!canEdit || (def.mode === "preset" && def.preset === "minimal")}
                    value={resolveValidHexColor(def.primaryColor)}
                    onChange={(e) => setDef((prev) => ({ ...prev, primaryColor: e.target.value }))}
                    className="h-9 w-12 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] cursor-pointer p-0.5 disabled:opacity-50 disabled:cursor-not-allowed"
                  />
                  <input
                    type="text"
                    disabled={!canEdit || (def.mode === "preset" && def.preset === "minimal")}
                    value={def.primaryColor}
                    onChange={(e) => setDef((prev) => ({ ...prev, primaryColor: e.target.value }))}
                    className="flex-1 px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular disabled:opacity-50"
                  />
                </div>
                {def.mode === "preset" && def.preset === "minimal" && (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Minimal Monochrome prints in black &amp; slate; choose Modern or Classic to apply accent colors.
                  </p>
                )}
              </div>

              <div className="space-y-1 sm:col-span-2">
                <label className="font-semibold block">School Motto / Header Subtitle (Optional)</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={def.motto ?? ""}
                  onChange={(e) => setDef((prev) => ({ ...prev, motto: e.target.value }))}
                  placeholder="e.g. Excellence, Discipline & Integrity"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-semibold block">Left Signature Label</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={def.classTeacherSignatureLabel}
                  onChange={(e) =>
                    setDef((prev) => ({ ...prev, classTeacherSignatureLabel: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="font-semibold block">Right Signature Label</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={def.principalSignatureLabel}
                  onChange={(e) =>
                    setDef((prev) => ({ ...prev, principalSignatureLabel: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-semibold block">Footer Notice / Disclaimer (Optional)</label>
              <input
                type="text"
                disabled={!canEdit}
                value={def.footerNote ?? ""}
                onChange={(e) => setDef((prev) => ({ ...prev, footerNote: e.target.value }))}
                placeholder="e.g. Any alteration renders this official report card invalid."
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
              <label className="flex items-center gap-2 p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={def.showGradingScaleLegend}
                  onChange={(e) =>
                    setDef((prev) => ({ ...prev, showGradingScaleLegend: e.target.checked }))
                  }
                />
                <span>Show Grading Scale Key</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={def.showGradeRemark}
                  onChange={(e) =>
                    setDef((prev) => ({ ...prev, showGradeRemark: e.target.checked }))
                  }
                />
                <span>Show Grade Remarks Column</span>
              </label>
              <label className="flex items-center gap-2 p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canEdit}
                  checked={def.showComments}
                  onChange={(e) =>
                    setDef((prev) => ({ ...prev, showComments: e.target.checked }))
                  }
                />
                <span>Show Comments Block</span>
              </label>
            </div>
          </div>
        )}

        {canUseCustomCode && def.mode === "custom" && (
          <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)]">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 font-semibold">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span>External AI Template Generator</span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Copy the Master AI Prompt, generate code from a sample report image, paste or upload
                  the `.js` file below, and test with Download Sample PDF.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <SecondaryButton
                  type="button"
                  onClick={() => void handleCopyPrompt()}
                  className="py-1.5 px-3 text-xs"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Master AI Prompt</span>
                </SecondaryButton>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold cursor-pointer hover:bg-[var(--bg-surface-container)]">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Upload .js</span>
                  <input
                    type="file"
                    accept=".js,.txt"
                    disabled={!canEdit}
                    onChange={handleScriptFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <textarea
              rows={11}
              disabled={!canEdit}
              value={def.customPdfScript ?? ""}
              onChange={(e) => {
                setDef((prev) => ({ ...prev, customPdfScript: e.target.value }));
                setPreviewError(null);
              }}
              spellCheck={false}
              placeholder={`async function renderReportCardPDF(doc, report, school, helpers) {\n  doc.font("Helvetica-Bold").fontSize(14).text(school.organizationName, 36, 40);\n}`}
              className="w-full p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-slate-950 text-slate-100 font-mono text-xs leading-relaxed"
            />
          </div>
        )}

        {previewError && (
          <div className="p-3 rounded-[var(--radius-md)] bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs font-mono space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Template Rendering Error</span>
            </div>
            <p className="whitespace-pre-wrap">{previewError}</p>
          </div>
        )}

        {canEdit && (
          <div className="flex justify-end pt-2">
            <PrimaryButton type="submit" disabled={saving || !isDirty}>
              <Save className="w-3.5 h-3.5" />
              <span>
                {saving
                  ? mode === "organization"
                    ? "Saving..."
                    : "Activating..."
                  : mode === "organization"
                    ? "Save Organization Template"
                    : "Save & Activate Template"}
              </span>
            </PrimaryButton>
          </div>
        )}
      </form>
    </SectionCard>
  );
}
