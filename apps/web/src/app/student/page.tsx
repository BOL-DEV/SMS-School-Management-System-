"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { Award, BookOpen, Calculator, Download, FileText, GraduationCap, Layers } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  InlineLoadingState,
  KpiCard,
  PageHeader,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

interface PublishedTermResultRow {
  academicTermId?: string;
  termName: string;
  termSequence?: number;
  subjectName: string;
  subjectCode: string;
  status: string;
  totalScore: number | null;
  percentageDisplay: number | null;
  gradeLabel: string | null;
  gradeRemark: string | null;
}

interface PublishedReportCardItem {
  id: string;
  reportScope: string;
  versionNumber: number;
  fileName: string | null;
  academicTerm?: { id: string; name: string } | null;
  academicSession?: { id: string; name: string } | null;
}

interface StudentOverviewDto {
  student: {
    id: string;
    admissionNumber: string;
    firstName: string;
    lastName: string;
  };
  enrollments: Array<{
    enrollmentId: string;
    academicSession: { id: string; name: string; status: string };
    currentClass: string | null;
    publishedTermResults: PublishedTermResultRow[];
    publishedReportCards: PublishedReportCardItem[];
  }>;
}

function getTermKey(row: PublishedTermResultRow): string {
  return row.academicTermId ?? row.termName;
}

export default function StudentPortalPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [overview, setOverview] = useState<StudentOverviewDto | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "results" | "cumulative" | "history">(
    "overview",
  );
  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState<string>("");
  const [selectedTermKeys, setSelectedTermKeys] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const { setError } = useFeedback();

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        try {
          const data = await apiFetch<StudentOverviewDto>("/api/v1/portal/me/overview");
          if (active) {
            setOverview(data);
            if (data.enrollments[0]) {
              setSelectedEnrollmentId(data.enrollments[0].enrollmentId);
            }
          }
        } catch (err) {
          if (active) {
            setError(
              err instanceof ApiClientError
                ? err.message
                : "Unable to load student academic records",
            );
          }
        } finally {
          if (active) setLoading(false);
        }
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, setError]);

  const activeEnrollment = useMemo(
    () =>
      overview?.enrollments.find((e) => e.enrollmentId === selectedEnrollmentId) ??
      overview?.enrollments[0] ??
      null,
    [overview, selectedEnrollmentId],
  );

  // Distinct terms present in the student's published records for the chosen session
  const availableTerms = useMemo(() => {
    if (!activeEnrollment) return [];
    const seen = new Map<string, { key: string; name: string; sequence: number }>();
    for (const row of activeEnrollment.publishedTermResults) {
      const key = getTermKey(row);
      if (!seen.has(key)) {
        seen.set(key, {
          key,
          name: row.termName,
          sequence: row.termSequence ?? 0,
        });
      }
    }
    return [...seen.values()].sort((a, b) => a.sequence - b.sequence);
  }, [activeEnrollment]);

  // Whenever the active session/enrollment changes, default to all available terms in that session
  useEffect(() => {
    setSelectedTermKeys(availableTerms.map((t) => t.key));
  }, [availableTerms]);

  const toggleTermKey = (key: string) => {
    setSelectedTermKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleDownloadPdf = async (cardId: string) => {
    setError(null);
    try {
      const signed = await apiFetch<{ downloadPath: string }>(
        `/api/v1/portal/me/report-cards/${cardId}/download-url`,
      );
      window.open(signed.downloadPath, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Download failed");
    }
  };

  const filteredTermResults = useMemo(() => {
    if (!activeEnrollment) return [];
    if (selectedTermKeys.length === 0) return [];
    const selectedSet = new Set(selectedTermKeys);
    return activeEnrollment.publishedTermResults.filter((r) => selectedSet.has(getTermKey(r)));
  }, [activeEnrollment, selectedTermKeys]);

  // Dynamically combine whatever terms the student picked (e.g. First + Third Term, or 2nd + 3rd Term if mid-year joiner)
  const combinedBreakdown = useMemo(() => {
    const bySubject = new Map<
      string,
      {
        subjectCode: string;
        subjectName: string;
        scores: number[];
        termNames: string[];
      }
    >();

    for (const row of filteredTermResults) {
      if (row.status !== "SCORED" || row.percentageDisplay === null) continue;
      const existing = bySubject.get(row.subjectCode) ?? {
        subjectCode: row.subjectCode,
        subjectName: row.subjectName,
        scores: [],
        termNames: [],
      };
      existing.scores.push(row.percentageDisplay);
      existing.termNames.push(row.termName);
      bySubject.set(row.subjectCode, existing);
    }

    const subjects = [...bySubject.values()]
      .map((item) => {
        const avg = item.scores.reduce((sum, val) => sum + val, 0) / item.scores.length;
        return {
          subjectCode: item.subjectCode,
          subjectName: item.subjectName,
          termCount: item.scores.length,
          termNames: item.termNames,
          averageDisplay: Math.round(avg * 100) / 100,
        };
      })
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName));

    const overallAverage =
      subjects.length > 0
        ? Math.round(
            (subjects.reduce((sum, s) => sum + s.averageDisplay, 0) / subjects.length) * 100,
          ) / 100
        : null;

    return { subjects, overallAverage };
  }, [filteredTermResults]);

  const totalPublishedCards =
    overview?.enrollments.reduce((acc, e) => acc + e.publishedReportCards.length, 0) ?? 0;

  return (
    <AppShell
      activeNav="student"
      account={account}
      topMeta={
        overview && (
          <div className="hidden sm:flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-mono-tabular">
              {overview.student.admissionNumber}
            </span>
          </div>
        )
      }
    >
      {/* Horizontal Navigation & Session / Previous Class Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-3 mb-5">
        <nav aria-label="Student Portal Navigation" className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "overview", label: "Overview" },
              { id: "results", label: "My Results" },
              { id: "cumulative", label: "Combined Average" },
              { id: "history", label: "Previous Sessions" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-1.5 rounded-[var(--radius-md)] text-xs font-semibold transition-colors ${
                activeTab === tab.id
                  ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
                  : "bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {overview && overview.enrollments.length > 0 && (
          <select
            value={activeEnrollment?.enrollmentId ?? ""}
            onChange={(e) => setSelectedEnrollmentId(e.target.value)}
            aria-label="Select Academic Session"
            className="px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-mono-tabular"
          >
            {overview.enrollments.map((enr) => (
              <option key={enr.enrollmentId} value={enr.enrollmentId}>
                {enr.academicSession.name} · {enr.currentClass ?? "Previous Class"}
              </option>
            ))}
          </select>
        )}
      </div>

      {loading ? (
        <InlineLoadingState label="Loading your published academic records..." />
      ) : !overview ? (
        <EmptyState
          icon={<GraduationCap className="w-5 h-5" />}
          title="Portal records unavailable"
          description="Published results and report cards appear here when enabled by your school branch."
        />
      ) : (
        <div className="space-y-6">
          <PageHeader
            breadcrumbs={[
              account?.branchName ?? "Branch",
              "Student Portal",
              activeEnrollment?.academicSession.name ?? "Records",
            ]}
            title={`Welcome, ${overview.student.firstName} ${overview.student.lastName}`}
            subtitle={`Admission No: ${overview.student.admissionNumber}${
              activeEnrollment?.currentClass ? ` · Class: ${activeEnrollment.currentClass}` : ""
            }`}
            meta={
              <StatusBadge status="ENROLLED" dot>
                ENROLLED
              </StatusBadge>
            }
            actions={
              activeEnrollment && activeEnrollment.publishedReportCards[0] ? (
                <PrimaryButton
                  type="button"
                  onClick={() =>
                    void handleDownloadPdf(activeEnrollment.publishedReportCards[0].id)
                  }
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>
                    Download{" "}
                    {activeEnrollment.publishedReportCards[0].academicTerm?.name ??
                      activeEnrollment.publishedReportCards[0].reportScope}{" "}
                    PDF
                  </span>
                </PrimaryButton>
              ) : undefined
            }
          />

          {/* 4-Card Summary Grid (Self-Only, No Class Rank / Position) */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="Class in Session"
              value={activeEnrollment?.currentClass ?? "Previous Class"}
              subtext={activeEnrollment?.academicSession.name ?? "Academic Record"}
              icon={<GraduationCap className="w-4 h-4" />}
            />
            <KpiCard
              label="Published Results"
              value={filteredTermResults.filter((r) => r.status === "SCORED").length}
              subtext={`Across ${selectedTermKeys.length} selected term(s)`}
              icon={<BookOpen className="w-4 h-4" />}
              tone="info"
            />
            <KpiCard
              label="Combined Average"
              value={
                combinedBreakdown.overallAverage !== null
                  ? `${combinedBreakdown.overallAverage.toFixed(2)}%`
                  : "—"
              }
              subtext="Live average of your selected terms"
              icon={<Award className="w-4 h-4" />}
              tone="success"
            />
            <KpiCard
              label="Report Card PDFs"
              value={totalPublishedCards}
              subtext={`${overview.enrollments.length} session(s) on file`}
              icon={<FileText className="w-4 h-4" />}
            />
          </section>

          {/* Dynamic Term Combination Selector (shown across Overview, Results & Combined Average) */}
          {activeTab !== "history" && activeEnrollment && availableTerms.length > 0 && (
            <SectionCard
              title="Term Combination Selector"
              description="Select one term or any combination of terms (e.g. First + Third Term) to dynamically view and average your results."
              actions={
                selectedTermKeys.length < availableTerms.length ? (
                  <SecondaryButton
                    type="button"
                    onClick={() => setSelectedTermKeys(availableTerms.map((t) => t.key))}
                    className="py-1 px-2.5 text-[11px]"
                  >
                    Select All Terms
                  </SecondaryButton>
                ) : undefined
              }
            >
              <div className="flex flex-wrap gap-2">
                {availableTerms.map((t) => {
                  const checked = selectedTermKeys.includes(t.key);
                  return (
                    <button
                      key={t.key}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => toggleTermKey(t.key)}
                      className={`px-3.5 py-1.5 rounded-[var(--radius-md)] border text-xs font-semibold transition-colors ${
                        checked
                          ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-[var(--text-primary)]"
                          : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[var(--text-muted)]"
                      }`}
                    >
                      {checked ? "✓ " : ""}
                      {t.name}
                    </button>
                  );
                })}
              </div>
            </SectionCard>
          )}

          {activeTab === "overview" && activeEnrollment && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <SectionCard
                title={`Report Cards · ${activeEnrollment.academicSession.name}`}
                description={`Class: ${activeEnrollment.currentClass ?? "Session Record"}`}
                className="lg:col-span-7"
                noPadding
              >
                {activeEnrollment.publishedReportCards.length === 0 ? (
                  <div className="p-5 text-xs text-[var(--text-muted)]">
                    No published report card PDFs for {activeEnrollment.academicSession.name} yet.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {activeEnrollment.publishedReportCards.map((card) => (
                      <div
                        key={card.id}
                        className="px-5 py-4 flex items-center justify-between gap-4"
                      >
                        <div>
                          <p className="text-sm font-semibold">
                            {activeEnrollment.academicSession.name} ·{" "}
                            {card.academicTerm?.name ?? card.reportScope} Report Card
                          </p>
                          <p className="text-xs font-mono-tabular text-[var(--text-muted)] mt-0.5">
                            Version v{card.versionNumber} · {card.fileName ?? "Signed PDF"}
                          </p>
                        </div>
                        <PrimaryButton type="button" onClick={() => void handleDownloadPdf(card.id)}>
                          <Download className="w-3.5 h-3.5" />
                          <span>Download PDF</span>
                        </PrimaryButton>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>

              <SectionCard
                title="Selected Terms Summary"
                description="Equal-weight average across only your selected terms"
                className="lg:col-span-5"
              >
                <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-muted)]">
                      {selectedTermKeys.length} Term(s) Selected
                    </span>
                    <SecondaryButton
                      type="button"
                      onClick={() => setActiveTab("cumulative")}
                      className="py-1 px-2.5 text-[11px]"
                    >
                      <Calculator className="w-3 h-3" />
                      <span>Subject Breakdown</span>
                    </SecondaryButton>
                  </div>
                  <p className="text-2xl font-bold font-mono-tabular">
                    {combinedBreakdown.overallAverage !== null
                      ? `${combinedBreakdown.overallAverage.toFixed(2)}%`
                      : "—"}
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">
                    Across {combinedBreakdown.subjects.length} subject(s) with recorded scores.
                  </p>
                </div>
              </SectionCard>
            </div>
          )}

          {(activeTab === "overview" || activeTab === "results") && activeEnrollment && (
            <SectionCard
              title={`Published Subject Results (${filteredTermResults.length})`}
              description={`${activeEnrollment.academicSession.name} · Percentages displayed to 2 decimal places`}
              noPadding
            >
              {filteredTermResults.length === 0 ? (
                <div className="p-6 text-xs text-[var(--text-muted)]">
                  Select one or more terms above (or wait for your branch to publish results).
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Term</th>
                        <th className="px-5 py-3">Subject</th>
                        <th className="px-5 py-3 text-right">Total Score</th>
                        <th className="px-5 py-3 text-right">% (2dp)</th>
                        <th className="px-5 py-3">Grade &amp; Remark</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {filteredTermResults.map((row, idx) => (
                        <tr
                          key={`${row.termName}-${row.subjectCode}-${idx}`}
                          className="hover:bg-[var(--bg-surface-container)]/40"
                        >
                          <td className="px-5 py-3.5 text-xs font-medium">{row.termName}</td>
                          <td className="px-5 py-3.5 font-semibold">
                            {row.subjectName}{" "}
                            <span className="font-mono-tabular text-xs font-normal text-[var(--text-muted)]">
                              ({row.subjectCode})
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular">
                            {row.totalScore !== null ? row.totalScore : "—"}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular font-semibold">
                            {row.percentageDisplay !== null
                              ? `${row.percentageDisplay.toFixed(2)}%`
                              : "—"}
                          </td>
                          <td className="px-5 py-3.5 text-xs">
                            <span className="font-mono-tabular font-bold mr-2">
                              {row.gradeLabel ?? "—"}
                            </span>
                            <span className="text-[var(--text-muted)]">
                              {row.gradeRemark ?? ""}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          )}

          {activeTab === "cumulative" && activeEnrollment && (
            <SectionCard
              title="Dynamic Subject-by-Subject Combined Average"
              description="Calculated dynamically across only the terms you selected above. Terms you did not enroll in are never treated as zero."
              noPadding
            >
              {combinedBreakdown.subjects.length === 0 ? (
                <div className="p-6 text-xs text-[var(--text-muted)]">
                  Select at least one term with published subject scores above to view combined averages.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Subject</th>
                        <th className="px-5 py-3">Terms Included</th>
                        <th className="px-5 py-3 text-right">Combined Average % (2dp)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {combinedBreakdown.subjects.map((sub) => (
                        <tr key={sub.subjectCode}>
                          <td className="px-5 py-3.5 font-semibold">
                            {sub.subjectName}{" "}
                            <span className="font-mono-tabular text-xs font-normal text-[var(--text-muted)]">
                              ({sub.subjectCode})
                            </span>
                          </td>
                          <td className="px-5 py-3.5 text-xs text-[var(--text-muted)]">
                            {sub.termNames.join(" + ")}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular font-semibold">
                            {sub.averageDisplay.toFixed(2)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          )}

          {activeTab === "history" && (
            <SectionCard
              title={`All Sessions & Previous Classes (${overview.enrollments.length})`}
              description="View results and download report card PDFs from every previous class and academic session."
              noPadding
            >
              <div className="divide-y divide-[var(--border-subtle)]">
                {overview.enrollments.map((enr) => (
                  <div key={enr.enrollmentId} className="px-5 py-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <Layers className="w-4 h-4 text-[var(--text-muted)]" />
                          <p className="text-sm font-semibold">
                            {enr.academicSession.name} · {enr.currentClass ?? "Previous Class"}
                          </p>
                          <StatusBadge status={enr.academicSession.status}>
                            {enr.academicSession.status}
                          </StatusBadge>
                        </div>
                        <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                          {enr.publishedTermResults.length} published result entry(s) ·{" "}
                          {enr.publishedReportCards.length} report card PDF(s)
                        </p>
                      </div>
                      <SecondaryButton
                        type="button"
                        onClick={() => {
                          setSelectedEnrollmentId(enr.enrollmentId);
                          setActiveTab("results");
                        }}
                      >
                        Inspect Class Results
                      </SecondaryButton>
                    </div>

                    {enr.publishedReportCards.length > 0 && (
                      <div className="flex flex-wrap gap-2 pl-6">
                        {enr.publishedReportCards.map((card) => (
                          <SecondaryButton
                            key={card.id}
                            type="button"
                            onClick={() => void handleDownloadPdf(card.id)}
                            className="py-1 px-2.5 text-[11px]"
                          >
                            <Download className="w-3 h-3" />
                            <span>
                              {card.academicTerm?.name ?? card.reportScope} PDF (v
                              {card.versionNumber})
                            </span>
                          </SecondaryButton>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </SectionCard>
          )}
        </div>
      )}
    </AppShell>
  );
}
