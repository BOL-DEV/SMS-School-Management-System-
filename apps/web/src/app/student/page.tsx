"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { Award, BookOpen, Download, FileText, GraduationCap, Layers } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  KpiCard,
  PageHeader,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";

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
    publishedTermResults: Array<{
      termName: string;
      subjectName: string;
      subjectCode: string;
      status: string;
      totalScore: number | null;
      percentageDisplay: number | null;
      gradeLabel: string | null;
      gradeRemark: string | null;
    }>;
    cumulativeSummary: {
      mode: string;
      status: string;
      overallAverageDisplay: number | null;
      gradeLabel: string | null;
    } | null;
    annualResult: {
      overallAverageDisplay: number;
      gradeLabel: string | null;
      gradeRemark: string | null;
      subjects: Array<{
        subjectName: string;
        subjectCode: string;
        eligibleTermCount: number;
        cumulativeAverageDisplay: number;
        gradeLabel: string | null;
      }>;
    } | null;
    publishedReportCards: Array<{
      id: string;
      reportScope: string;
      versionNumber: number;
      fileName: string | null;
    }>;
  }>;
}

export default function StudentPortalPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [overview, setOverview] = useState<StudentOverviewDto | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "results" | "cumulative" | "history">(
    "overview",
  );
  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
  }, [router]);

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

  const activeEnrollment =
    overview?.enrollments.find((e) => e.enrollmentId === selectedEnrollmentId) ??
    overview?.enrollments[0] ??
    null;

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
      {/* Stitch Horizontal Navigation Tabs Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-3 mb-5">
        <nav aria-label="Student Portal Navigation" className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "overview", label: "Overview" },
              { id: "results", label: "My Results" },
              { id: "cumulative", label: "Cumulative & Annual" },
              { id: "history", label: "Academic History" },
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
                {enr.academicSession.name} · {enr.currentClass ?? "Historical"}
              </option>
            ))}
          </select>
        )}
      </div>

      {error && (
        <div className="mb-5 rounded-[var(--radius-md)] border border-[var(--status-error)]/40 bg-[var(--status-error-bg)] px-4 py-3 text-xs font-medium text-[var(--status-error)]">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-[var(--text-muted)]">Loading your published academic records...</p>
      ) : !overview ? (
        <EmptyState
          icon={<GraduationCap className="w-5 h-5" />}
          title="Portal records unavailable"
          description="Published results and report cards appear here when enabled by your school branch."
        />
      ) : (
        <div className="space-y-6">
          {/* Welcome Banner */}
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
                    Download {activeEnrollment.publishedReportCards[0].reportScope} PDF (v
                    {activeEnrollment.publishedReportCards[0].versionNumber})
                  </span>
                </PrimaryButton>
              ) : undefined
            }
          />

          {/* 4-Card Summary Grid (Strict SO-04 Compliance: NO Class Rank / Position) */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="Current Class"
              value={activeEnrollment?.currentClass ?? "Historical"}
              subtext={activeEnrollment?.academicSession.name ?? "Academic Record"}
              icon={<GraduationCap className="w-4 h-4" />}
            />
            <KpiCard
              label="Published Term Entries"
              value={activeEnrollment?.publishedTermResults.length ?? 0}
              subtext="Released subject records"
              icon={<BookOpen className="w-4 h-4" />}
              tone="info"
            />
            <KpiCard
              label="Cumulative Standing"
              value={
                activeEnrollment?.cumulativeSummary?.overallAverageDisplay != null
                  ? `${activeEnrollment.cumulativeSummary.overallAverageDisplay.toFixed(2)}%`
                  : "—"
              }
              subtext={
                activeEnrollment?.cumulativeSummary
                  ? `Equal-weight (${activeEnrollment.cumulativeSummary.status}) · Grade ${
                      activeEnrollment.cumulativeSummary.gradeLabel ?? "—"
                    }`
                  : "Pending cumulative release"
              }
              icon={<Award className="w-4 h-4" />}
              tone="success"
            />
            <KpiCard
              label="Published Report Cards"
              value={totalPublishedCards}
              subtext={`${overview.enrollments.length} session(s) on file`}
              icon={<FileText className="w-4 h-4" />}
            />
          </section>

          {activeTab === "overview" && activeEnrollment && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Published Report Cards Card */}
                <SectionCard
                  title="Available Report Cards"
                  description="Digitally signed PDF report cards released by your branch"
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
                              {activeEnrollment.academicSession.name} · {card.reportScope} Report Card
                            </p>
                            <p className="text-xs font-mono-tabular text-[var(--text-muted)] mt-0.5">
                              Version v{card.versionNumber} · {card.fileName ?? "Signed PDF"}
                            </p>
                          </div>
                          <PrimaryButton
                            type="button"
                            onClick={() => void handleDownloadPdf(card.id)}
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Download PDF</span>
                          </PrimaryButton>
                        </div>
                      ))}
                    </div>
                  )}
                </SectionCard>

                {/* Equal-Weight Cumulative & Annual Card */}
                <SectionCard
                  title="Session Cumulative & Annual"
                  description="Equal-weight average of eligible published terms (missing/exempted never treated as zero)"
                  className="lg:col-span-5"
                >
                  <div className="space-y-3">
                    <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <StatusBadge
                          status={activeEnrollment.cumulativeSummary?.status ?? "PROVISIONAL"}
                        >
                          {activeEnrollment.cumulativeSummary?.status ?? "CUMULATIVE"}
                        </StatusBadge>
                        <SecondaryButton
                          type="button"
                          onClick={() => setActiveTab("cumulative")}
                          className="py-1 px-2.5 text-[11px]"
                        >
                          View Breakdown
                        </SecondaryButton>
                      </div>
                      <p className="text-xl font-bold font-mono-tabular">
                        {activeEnrollment.cumulativeSummary?.overallAverageDisplay != null
                          ? `${activeEnrollment.cumulativeSummary.overallAverageDisplay.toFixed(2)}%`
                          : "Not released"}
                      </p>
                      <p className="text-xs text-[var(--text-muted)]">
                        Grade:{" "}
                        <span className="font-semibold">
                          {activeEnrollment.cumulativeSummary?.gradeLabel ?? "—"}
                        </span>{" "}
                        · Evaluated on unrounded percentage
                      </p>
                    </div>

                    {activeEnrollment.annualResult && (
                      <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--status-success-bg)]/40 space-y-1">
                        <div className="flex items-center justify-between">
                          <StatusBadge status="FINALIZED" dot>
                            Annual Finalized
                          </StatusBadge>
                          <span className="font-mono-tabular text-xs font-bold">
                            {activeEnrollment.annualResult.gradeLabel ?? "—"}
                          </span>
                        </div>
                        <p className="text-xl font-bold font-mono-tabular">
                          {activeEnrollment.annualResult.overallAverageDisplay.toFixed(2)}%
                        </p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {activeEnrollment.annualResult.gradeRemark ?? "Distinct from final term result"}
                        </p>
                      </div>
                    )}
                  </div>
                </SectionCard>
              </div>
            </div>
          )}

          {(activeTab === "overview" || activeTab === "results") && activeEnrollment && (
            <SectionCard
              title={`Published Subject Results (${activeEnrollment.publishedTermResults.length})`}
              description={`${activeEnrollment.academicSession.name} · Percentages displayed to 2 decimal places`}
              noPadding
            >
              {activeEnrollment.publishedTermResults.length === 0 ? (
                <div className="p-6 text-xs text-[var(--text-muted)]">
                  No published term results available for this session yet.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Term</th>
                        <th className="px-5 py-3">Subject</th>
                        <th className="px-5 py-3">Status</th>
                        <th className="px-5 py-3 text-right">Total Score</th>
                        <th className="px-5 py-3 text-right">% (2dp)</th>
                        <th className="px-5 py-3">Grade &amp; Remark</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {activeEnrollment.publishedTermResults.map((row, idx) => (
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
                          <td className="px-5 py-3.5">
                            <StatusBadge status={row.status}>{row.status}</StatusBadge>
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
              title="Subject-by-Subject Equal-Weight Cumulative Breakdown"
              description="Calculated strictly with full internal precision across eligible published terms"
              noPadding
            >
              {!activeEnrollment.annualResult ||
              activeEnrollment.annualResult.subjects.length === 0 ? (
                <div className="p-6 text-xs text-[var(--text-muted)]">
                  Annual subject breakdown becomes available after session annual finalization or
                  when cumulative summary details are released.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Subject</th>
                        <th className="px-5 py-3 text-right">Eligible Terms</th>
                        <th className="px-5 py-3 text-right">Cumulative % (2dp)</th>
                        <th className="px-5 py-3">Grade</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {activeEnrollment.annualResult.subjects.map((sub) => (
                        <tr key={sub.subjectCode}>
                          <td className="px-5 py-3.5 font-semibold">
                            {sub.subjectName} ({sub.subjectCode})
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular">
                            {sub.eligibleTermCount}
                          </td>
                          <td className="px-5 py-3.5 text-right font-mono-tabular font-semibold">
                            {sub.cumulativeAverageDisplay.toFixed(2)}%
                          </td>
                          <td className="px-5 py-3.5 font-mono-tabular font-bold">
                            {sub.gradeLabel ?? "—"}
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
              title={`Academic Enrollment History (${overview.enrollments.length} Sessions)`}
              description="Historical class placements, cumulative records, and published artifacts remain preserved across promotions"
              noPadding
            >
              <div className="divide-y divide-[var(--border-subtle)]">
                {overview.enrollments.map((enr) => (
                  <div
                    key={enr.enrollmentId}
                    className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Layers className="w-4 h-4 text-[var(--text-muted)]" />
                        <p className="text-sm font-semibold">
                          {enr.academicSession.name} · {enr.currentClass ?? "Historical"}
                        </p>
                        <StatusBadge status={enr.academicSession.status}>
                          {enr.academicSession.status}
                        </StatusBadge>
                      </div>
                      <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                        {enr.publishedTermResults.length} published term record(s) ·{" "}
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
                      Inspect Session
                    </SecondaryButton>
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
