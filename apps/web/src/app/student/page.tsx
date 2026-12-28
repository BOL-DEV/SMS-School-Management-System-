"use client";

import Link from "next/link";
import { Fragment, Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { evaluateGradingScale, type GradingBandInput } from "@bolxolve/utils";
import {
  Award,
  BookOpen,
  Download,
  FileText,
  GraduationCap,
  Layers,
  User,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  InlineLoadingState,
  KpiCard,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import {
  ApiClientError,
  apiFetch,
  downloadFileFromUrl,
  getCsrfTokenFromDocument,
  resolveFilenameFromContentDisposition,
  triggerBlobDownload,
} from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

interface PublishedResultComponentRow {
  code: string;
  name: string;
  maxScore: number;
  score: number | null;
  entryStatus: string;
}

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
  components?: PublishedResultComponentRow[];
}

interface PublishedReportCardItem {
  id: string;
  reportScope: string;
  versionNumber: number;
  fileName: string | null;
  academicTerm?: { id: string; name: string } | null;
  academicSession?: { id: string; name: string } | null;
}

interface OfferedSubjectRow {
  subjectId: string;
  subjectCode: string;
  subjectName: string;
}

interface StudentEnrollmentOverview {
  enrollmentId: string;
  enrollmentStatus?: string;
  academicSession: { id: string; name: string; status: string };
  lockedTermNames?: string[];
  currentClass: string | null;
  offeredSubjects?: OfferedSubjectRow[];
  publishedTermResults: PublishedTermResultRow[];
  publishedReportCards: PublishedReportCardItem[];
}

interface StudentOverviewDto {
  positionPolicy?: {
    showSubjectPosition: boolean;
    showClassPosition: boolean;
  };
  gradingBands?: GradingBandInput[];
  billingLocks?: {
    hasLockedTerms: boolean;
    lockedPeriodNames: string[];
  };
  student: {
    id: string;
    admissionNumber: string;
    firstName: string;
    lastName: string;
    status?: string;
    gender?: string | null;
    dateOfBirth?: string | null;
    email?: string | null;
    phoneNumber?: string | null;
  };
  enrollments: StudentEnrollmentOverview[];
}

function getTermKey(row: PublishedTermResultRow): string {
  return row.academicTermId ?? row.termName;
}

function getInitials(firstName: string, lastName: string): string {
  return `${firstName[0] ?? ""}${lastName[0] ?? ""}`.toUpperCase() || "ST";
}

function StudentPortalContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab");
  const resolvedTab: "overview" | "results" | "history" | "profile" =
    tabParam === "results" || tabParam === "history" || tabParam === "profile"
      ? tabParam
      : "overview";
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [overview, setOverview] = useState<StudentOverviewDto | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "results" | "history" | "profile">(
    resolvedTab,
  );
  const [selectedEnrollmentId, setSelectedEnrollmentId] = useState<string>("");
  const [selectedTermKeys, setSelectedTermKeys] = useState<string[]>([]);
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});
  const [downloadingCustom, setDownloadingCustom] = useState(false);
  const [positions, setPositions] = useState<{
    classPosition: string | null;
    subjectPositions: Record<string, string>;
  }>({ classPosition: null, subjectPositions: {} });
  const [loading, setLoading] = useState(true);
  const { setError } = useFeedback();

  useEffect(() => {
    setActiveTab(resolvedTab);
  }, [resolvedTab]);

  const navigateTab = (tab: "overview" | "results" | "history" | "profile") => {
    setActiveTab(tab);
    router.replace(tab === "overview" ? "/student" : `/student?tab=${tab}`, { scroll: false });
  };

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
            const preferredEnrollment =
              data.enrollments.find(
                (e) =>
                  e.academicSession.status === "ACTIVE" &&
                  (e.publishedTermResults.length > 0 || e.publishedReportCards.length > 0),
              ) ??
              data.enrollments.find((e) => e.academicSession.status === "ACTIVE") ??
              data.enrollments.find(
                (e) => e.publishedTermResults.length > 0 || e.publishedReportCards.length > 0,
              ) ??
              data.enrollments[0];
            if (preferredEnrollment) {
              setSelectedEnrollmentId(preferredEnrollment.enrollmentId);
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
    const seen = new Map<string, { key: string; id?: string; name: string; sequence: number }>();
    for (const row of activeEnrollment.publishedTermResults) {
      const key = getTermKey(row);
      if (!seen.has(key)) {
        seen.set(key, {
          key,
          id: row.academicTermId,
          name: row.termName,
          sequence: row.termSequence ?? 0,
        });
      }
    }
    return [...seen.values()].sort((a, b) => a.sequence - b.sequence);
  }, [activeEnrollment]);

  useEffect(() => {
    setSelectedTermKeys(availableTerms.map((t) => t.key));
  }, [availableTerms]);

  const showClassPosition = Boolean(overview?.positionPolicy?.showClassPosition);
  const showSubjectPosition = Boolean(overview?.positionPolicy?.showSubjectPosition);

  useEffect(() => {
    if (!activeEnrollment || (!showClassPosition && !showSubjectPosition)) {
      setPositions({ classPosition: null, subjectPositions: {} });
      return;
    }
    const termIds = availableTerms
      .filter((t) => selectedTermKeys.includes(t.key) && Boolean(t.id))
      .map((t) => t.id!);
    if (termIds.length === 0) {
      setPositions({ classPosition: null, subjectPositions: {} });
      return;
    }
    let active = true;
    apiFetch<{ classPosition: string | null; subjectPositions: Record<string, string> }>(
      "/api/v1/portal/me/positions",
      {
        method: "POST",
        body: JSON.stringify({
          studentEnrollmentId: activeEnrollment.enrollmentId,
          academicTermIds: termIds,
        }),
      },
    )
      .then((res) => {
        if (active) setPositions(res);
      })
      .catch(() => {
        if (active) setPositions({ classPosition: null, subjectPositions: {} });
      });
    return () => {
      active = false;
    };
  }, [activeEnrollment, availableTerms, selectedTermKeys, showClassPosition, showSubjectPosition]);

  const toggleTermKey = (key: string) => {
    setSelectedTermKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleDownloadPdf = async (cardId: string) => {
    setError(null);
    try {
      const signed = await apiFetch<{ downloadPath: string; fileName?: string }>(
        `/api/v1/portal/me/report-cards/${cardId}/download-url`,
      );
      await downloadFileFromUrl(
        signed.downloadPath,
        signed.fileName ?? `${overview?.student.admissionNumber ?? "student"}-report-card.pdf`,
      );
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Download failed",
      );
    }
  };

  const handleDownloadCustomTermPdf = async () => {
    if (!activeEnrollment || !overview) return;
    const termIds = availableTerms
      .filter((t) => selectedTermKeys.includes(t.key) && Boolean(t.id))
      .map((t) => t.id!);
    if (termIds.length === 0) return;

    setDownloadingCustom(true);
    setError(null);
    try {
      const csrf = getCsrfTokenFromDocument();
      const response = await fetch("/api/v1/portal/me/custom-pdf", {
        method: "POST",
        credentials: "include",
        headers: {
          "content-type": "application/json",
          ...(csrf ? { "x-csrf-token": csrf } : {}),
        },
        body: JSON.stringify({
          studentEnrollmentId: activeEnrollment.enrollmentId,
          academicTermIds: termIds,
        }),
      });
      if (!response.ok) {
        const errPayload = await response.json().catch(() => null);
        throw new Error(errPayload?.error?.message ?? "Failed to generate report card PDF");
      }
      const selectedTermsList = availableTerms.filter((t) => selectedTermKeys.includes(t.key));
      const fallbackParts = [
        `${overview.student.lastName} ${overview.student.firstName}`,
        activeEnrollment.currentClass ?? "",
        selectedTermsList.map((t) => t.name).join(" "),
      ]
        .map((p) => p.trim().replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, ""))
        .filter(Boolean);
      const fallbackName = `${fallbackParts.join("-") || "Report_Card"}.pdf`;
      const resolvedName = resolveFilenameFromContentDisposition(
        response.headers.get("content-disposition"),
        fallbackName,
      );
      const blob = await response.blob();
      triggerBlobDownload(blob, resolvedName);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to download report card PDF");
    } finally {
      setDownloadingCustom(false);
    }
  };

  const filteredTermResults = useMemo(() => {
    if (!activeEnrollment || selectedTermKeys.length === 0) return [];
    const selectedSet = new Set(selectedTermKeys);
    return activeEnrollment.publishedTermResults.filter((r) => selectedSet.has(getTermKey(r)));
  }, [activeEnrollment, selectedTermKeys]);

  const combinedBreakdown = useMemo(() => {
    const bySubject = new Map<
      string,
      {
        subjectCode: string;
        subjectName: string;
        scores: number[];
        termNames: string[];
        termDetails: PublishedTermResultRow[];
        gradeLabel: string | null;
        gradeRemark: string | null;
      }
    >();

    for (const row of filteredTermResults) {
      if (row.status !== "SCORED" || row.percentageDisplay === null) continue;
      const existing = bySubject.get(row.subjectCode) ?? {
        subjectCode: row.subjectCode,
        subjectName: row.subjectName,
        scores: [],
        termNames: [],
        termDetails: [],
        gradeLabel: row.gradeLabel,
        gradeRemark: row.gradeRemark,
      };
      existing.scores.push(row.percentageDisplay);
      existing.termNames.push(row.termName);
      existing.termDetails.push(row);
      bySubject.set(row.subjectCode, existing);
    }

    const gradingBands = overview?.gradingBands ?? [];

    const subjects = [...bySubject.values()]
      .map((item) => {
        const avg = item.scores.reduce((sum, val) => sum + val, 0) / item.scores.length;
        const avgRounded = Math.round(avg * 100) / 100;
        const evaluated =
          gradingBands.length > 0 ? evaluateGradingScale(avgRounded, gradingBands) : null;
        return {
          subjectCode: item.subjectCode,
          subjectName: item.subjectName,
          termCount: item.scores.length,
          termNames: item.termNames,
          termDetails: [...item.termDetails].sort(
            (a, b) => (a.termSequence ?? 0) - (b.termSequence ?? 0),
          ),
          averageDisplay: avgRounded,
          gradeLabel:
            item.scores.length === 1 ? item.gradeLabel : (evaluated?.gradeLabel ?? null),
          gradeRemark:
            item.scores.length === 1 ? item.gradeRemark : (evaluated?.remark ?? null),
        };
      })
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName));

    const overallAverage =
      subjects.length > 0
        ? Math.round(
            (subjects.reduce((sum, s) => sum + s.averageDisplay, 0) / subjects.length) * 100,
          ) / 100
        : null;
    const overallGrade =
      overallAverage !== null && gradingBands.length > 0
        ? evaluateGradingScale(overallAverage, gradingBands)
        : null;

    const highestSubject =
      subjects.length > 0
        ? [...subjects].sort((a, b) => b.averageDisplay - a.averageDisplay)[0]
        : null;

    const scoredMap = new Map(subjects.map((s) => [s.subjectCode, s]));
    const offeredMap = new Map<
      string,
      {
        subjectCode: string;
        subjectName: string;
        termCount: number;
        termNames: string[];
        termDetails: PublishedTermResultRow[];
        averageDisplay: number | null;
        gradeLabel: string | null;
        gradeRemark: string | null;
        hasScore: boolean;
      }
    >();

    for (const off of activeEnrollment?.offeredSubjects ?? []) {
      const scored = scoredMap.get(off.subjectCode);
      if (scored) {
        offeredMap.set(off.subjectCode, { ...scored, hasScore: true });
      } else {
        offeredMap.set(off.subjectCode, {
          subjectCode: off.subjectCode,
          subjectName: off.subjectName,
          termCount: 0,
          termNames: [],
          termDetails: [],
          averageDisplay: null,
          gradeLabel: null,
          gradeRemark: null,
          hasScore: false,
        });
      }
    }

    for (const scored of subjects) {
      if (!offeredMap.has(scored.subjectCode)) {
        offeredMap.set(scored.subjectCode, { ...scored, hasScore: true });
      }
    }

    const offeredRows = [...offeredMap.values()].sort((a, b) =>
      a.subjectName.localeCompare(b.subjectName),
    );

    return { subjects, offeredRows, overallAverage, overallGrade, highestSubject };
  }, [activeEnrollment, filteredTermResults, overview?.gradingBands]);

  const allReportCards = useMemo(() => {
    if (!overview) return [];
    return overview.enrollments.flatMap((enr) =>
      enr.publishedReportCards.map((card) => ({
        card,
        enrollmentId: enr.enrollmentId,
        sessionName: enr.academicSession.name,
        className: enr.currentClass,
      })),
    );
  }, [overview]);

  const selectedTermLabels = availableTerms
    .filter((t) => selectedTermKeys.includes(t.key))
    .map((t) => t.name);
  const activePeriodLabel =
    selectedTermLabels.length === 0
      ? "No term selected"
      : selectedTermLabels.length === 1
        ? selectedTermLabels[0]!
        : selectedTermLabels.join(" + ");

  const activeNav =
    activeTab === "results"
      ? "student-results"
      : activeTab === "history"
        ? "student-history"
        : "student";

  return (
    <AppShell
      activeNav={activeNav}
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
      {/* Session / Previous Class Switcher Header */}
      {overview && overview.enrollments.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border-subtle)] pb-2.5 sm:pb-3 mb-4 sm:mb-6 print:hidden">
          <div className="hidden sm:block text-xs text-[var(--text-muted)]">
            Showing records for{" "}
            <strong className="text-[var(--text-primary)]">
              {activeEnrollment?.academicSession.name ?? "Academic Session"}
            </strong>
          </div>
          <select
            value={activeEnrollment?.enrollmentId ?? ""}
            onChange={(e) => setSelectedEnrollmentId(e.target.value)}
            aria-label="Select Academic Session"
            className="w-full sm:w-auto px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-mono-tabular"
          >
            {overview.enrollments.map((enr, idx) => {
              const tag =
                enr.enrollmentStatus === "WITHDRAWN"
                  ? "Withdrawn"
                  : overview.student.status === "GRADUATED" && idx === 0
                    ? "Graduated"
                    : enr.academicSession.status === "ACTIVE"
                      ? "Active"
                      : enr.academicSession.status === "DRAFT"
                        ? "Upcoming"
                        : "Past";
              return (
                <option key={enr.enrollmentId} value={enr.enrollmentId}>
                  {enr.academicSession.name} · {enr.currentClass ?? "Previous Class"} ({tag})
                </option>
              );
            })}
          </select>
        </div>
      )}

      {loading ? (
        <InlineLoadingState label="Loading your published academic records..." />
      ) : !overview ? (
        <EmptyState
          icon={<GraduationCap className="w-5 h-5" />}
          title="Portal records unavailable"
          description="Published results and report cards appear here when enabled by your school branch."
        />
      ) : (
        <div className="space-y-4 sm:space-y-6">
          {((activeEnrollment?.lockedTermNames?.length ?? 0) > 0 ||
            overview.billingLocks?.hasLockedTerms) && (
            <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-bg)] text-[var(--status-warning)] px-4 py-3 text-xs">
              <strong className="font-semibold">Results Temporarily Restricted: </strong>
              {(activeEnrollment?.lockedTermNames?.length ?? 0) > 0
                ? `Results for ${activeEnrollment!.lockedTermNames!.join(", ")} in ${activeEnrollment!.academicSession.name} are currently restricted by your school administration. Please contact your school office for assistance. Earlier available terms remain accessible below.`
                : `Results for ${overview.billingLocks?.lockedPeriodNames.join(", ")} are currently restricted by your school administration. Please contact your school office for assistance. Earlier available terms remain accessible below.`}
            </div>
          )}

          {/* Student Identity Hero Card (Overview only) */}
          {activeTab === "overview" && (
            <section className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 sm:p-6 flex flex-wrap items-center justify-between gap-4 print:hidden">
              <div className="flex items-center gap-3.5 sm:gap-4 min-w-0">
                <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] flex items-center justify-center text-base sm:text-lg font-bold shrink-0">
                  {getInitials(overview.student.firstName, overview.student.lastName)}
                </div>
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-base sm:text-xl font-bold tracking-tight truncate">
                      Welcome back, {overview.student.firstName} {overview.student.lastName}
                    </h1>
                    {(() => {
                      const isWithdrawn = activeEnrollment?.enrollmentStatus === "WITHDRAWN";
                      const isGraduated = !isWithdrawn && overview.student.status === "GRADUATED";
                      const isCompleted =
                        !isWithdrawn &&
                        !isGraduated &&
                        activeEnrollment?.enrollmentStatus === "COMPLETED";
                      const statusKey = isWithdrawn
                        ? "WITHDRAWN"
                        : isGraduated
                          ? "GRADUATED"
                          : isCompleted
                            ? "COMPLETED"
                            : "ENROLLED";
                      const statusLabel = isWithdrawn
                        ? "Withdrawn"
                        : isGraduated
                          ? "Graduated"
                          : isCompleted
                            ? "Completed"
                            : "Enrolled";
                      return (
                        <StatusBadge status={statusKey} dot>
                          {statusLabel}
                        </StatusBadge>
                      );
                    })()}
                  </div>
                  <p className="font-mono-tabular text-[11px] sm:text-xs text-[var(--text-muted)] leading-relaxed">
                    {activeEnrollment?.currentClass ?? "Student Record"} ·{" "}
                    {activeEnrollment?.academicSession.name ?? "Session"} ·{" "}
                    {account?.branchName ?? "Branch"} · Adm: {overview.student.admissionNumber}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* OVERVIEW TAB */}
          {activeTab === "overview" && activeEnrollment && (
            <>
              <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <KpiCard
                  label="Class in Session"
                  value={activeEnrollment.currentClass ?? "Previous Class"}
                  subtext={
                    activeEnrollment.enrollmentStatus === "WITHDRAWN"
                      ? `${activeEnrollment.academicSession.name} · Withdrawn`
                      : overview.student.status === "GRADUATED"
                        ? `${activeEnrollment.academicSession.name} · Graduated`
                        : activeEnrollment.academicSession.name
                  }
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
                  label="Overall Average"
                  value={
                    combinedBreakdown.overallAverage !== null
                      ? `${combinedBreakdown.overallAverage.toFixed(2)}%`
                      : "—"
                  }
                  subtext={activePeriodLabel}
                  icon={<Award className="w-4 h-4" />}
                  tone="success"
                />
                <KpiCard
                  label="Available Report Cards"
                  value={allReportCards.length}
                  subtext={`${overview.enrollments.length} session(s) on file`}
                  icon={<FileText className="w-4 h-4" />}
                />
              </section>

              <SectionCard
                title="Available Report Cards"
                description="Official published report cards across your academic sessions."
                noPadding
                actions={
                  <SecondaryButton
                    type="button"
                    onClick={() => navigateTab("results")}
                    className="py-1 px-2.5 text-xs"
                  >
                    View all
                  </SecondaryButton>
                }
              >
                {allReportCards.length === 0 ? (
                  <div className="p-4 sm:p-6 text-xs text-[var(--text-muted)]">
                    No published report card PDFs available yet.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)]">
                    {allReportCards.slice(0, 4).map(({ card, enrollmentId, sessionName, className }) => (
                      <div
                        key={card.id}
                        className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5 sm:gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold truncate">
                            {sessionName} · {card.academicTerm?.name ?? card.reportScope}
                          </p>
                          <p className="text-xs font-mono-tabular text-[var(--text-muted)] mt-0.5">
                            {className ?? "Class Record"}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <SecondaryButton
                            type="button"
                            onClick={() => {
                              setSelectedEnrollmentId(enrollmentId);
                              navigateTab("results");
                            }}
                            className="py-1 px-2.5 text-xs"
                          >
                            View Report
                          </SecondaryButton>
                          <PrimaryButton
                            type="button"
                            onClick={() => void handleDownloadPdf(card.id)}
                            className="py-1 px-3 text-xs"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>PDF</span>
                          </PrimaryButton>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>

              <SectionCard
                title={`Offered Subjects (${combinedBreakdown.offeredRows.length})`}
                description="Subjects registered for your class and whether results have been published."
                noPadding
              >
                {combinedBreakdown.offeredRows.length === 0 ? (
                  <div className="p-4 sm:p-6 text-xs text-[var(--text-muted)]">
                    {activeEnrollment.enrollmentStatus === "WITHDRAWN"
                      ? "Enrollment withdrawn for this session — published report cards remain accessible."
                      : "No subjects assigned to your class yet."}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        <tr>
                          <th className="px-4 sm:px-5 py-2.5 sm:py-3">Offered Subject</th>
                          <th className="px-4 sm:px-5 py-2.5 sm:py-3 text-right">Result Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {combinedBreakdown.offeredRows.map((sub) => (
                          <tr
                            key={sub.subjectCode}
                            className="hover:bg-[var(--bg-surface-container)]/40"
                          >
                            <td className="px-4 sm:px-5 py-2.5 sm:py-3 font-semibold">
                              {sub.subjectName}
                            </td>
                            <td className="px-4 sm:px-5 py-2.5 sm:py-3 text-right">
                              {sub.hasScore ? (
                                <StatusBadge status="PUBLISHED" dot>
                                  Published
                                </StatusBadge>
                              ) : (
                                <StatusBadge tone="neutral" dot>
                                  Result Pending
                                </StatusBadge>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </SectionCard>
            </>
          )}

          {/* MY RESULTS (INTERACTIVE REPORT CARD SHEET + TERM COMBINATION) */}
          {activeTab === "results" && activeEnrollment && (
            <div className="space-y-5">
              {/* Term Filter & Print/PDF Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
                <div className="flex flex-wrap items-center gap-2">
                  {availableTerms.map((t) => {
                    const checked = selectedTermKeys.includes(t.key);
                    return (
                      <button
                        key={t.key}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => toggleTermKey(t.key)}
                        className={`px-3 py-1.5 rounded-[var(--radius-md)] border text-xs font-semibold transition-colors ${
                          checked
                            ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-[var(--text-primary)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)]"
                        }`}
                      >
                        {checked ? "✓ " : ""}
                        {t.name}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <PrimaryButton
                    type="button"
                    disabled={
                      downloadingCustom ||
                      !availableTerms.some((t) => selectedTermKeys.includes(t.key) && Boolean(t.id))
                    }
                    onClick={() => void handleDownloadCustomTermPdf()}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{downloadingCustom ? "Generating PDF..." : "Download Official PDF"}</span>
                  </PrimaryButton>
                </div>
              </div>

              {/* Stitch Term Report Card Sheet */}
              <article className="rounded-[var(--radius-lg)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 sm:p-6 space-y-4 sm:space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
                  <div className="min-w-0">
                    <h2 className="text-base sm:text-lg font-bold">
                      {account?.organizationName ?? "School"} — {account?.branchName ?? "Branch"}
                    </h2>
                    <p className="text-xs font-mono-tabular text-[var(--text-muted)] mt-0.5">
                      Official Academic Report Card · {activeEnrollment.academicSession.name}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status="PUBLISHED" dot>
                      Published
                    </StatusBadge>
                    <span className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-xs font-mono-tabular">
                      {activePeriodLabel}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 rounded-[var(--radius-md)] bg-[var(--bg-canvas)] border border-[var(--border-subtle)] p-3.5 sm:p-4">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Student Name
                    </span>
                    <p className="text-sm font-semibold mt-0.5">
                      {overview.student.firstName} {overview.student.lastName}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Admission Number
                    </span>
                    <p className="text-xs font-mono-tabular mt-1">
                      {overview.student.admissionNumber}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Class
                    </span>
                    <p className="text-xs font-mono-tabular mt-1">
                      {activeEnrollment.currentClass ?? "Session Record"}
                    </p>
                  </div>
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      {showClassPosition ? "Overall & Class Position" : "Average Standing"}
                    </span>
                    <p className="text-sm font-mono-tabular font-bold mt-0.5 text-emerald-500">
                      {combinedBreakdown.overallAverage !== null
                        ? combinedBreakdown.overallAverage.toFixed(1)
                        : "—"}
                      {combinedBreakdown.overallGrade?.gradeLabel
                        ? ` · ${combinedBreakdown.overallGrade.gradeLabel}`
                        : ""}
                      {showClassPosition && positions.classPosition
                        ? ` · ${positions.classPosition}`
                        : ""}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
                  <KpiCard
                    label="Overall Average"
                    value={
                      combinedBreakdown.overallAverage !== null
                        ? combinedBreakdown.overallAverage.toFixed(1)
                        : "—"
                    }
                    subtext={
                      combinedBreakdown.overallGrade
                        ? `${combinedBreakdown.overallGrade.gradeLabel}${combinedBreakdown.overallGrade.remark ? ` · ${combinedBreakdown.overallGrade.remark}` : ""}`
                        : "Equal-weight across scored subjects"
                    }
                    tone="success"
                  />
                  <KpiCard
                    label="Subjects Scored"
                    value={`${combinedBreakdown.subjects.length} / ${combinedBreakdown.offeredRows.length}`}
                    subtext={`Across ${selectedTermKeys.length} selected term(s)`}
                    tone="info"
                  />
                  <KpiCard
                    label={showClassPosition ? "Class Position" : "Highest Subject"}
                    value={
                      showClassPosition
                        ? (positions.classPosition ?? "—")
                        : combinedBreakdown.highestSubject
                          ? combinedBreakdown.highestSubject.averageDisplay.toFixed(1)
                          : "—"
                    }
                    subtext={
                      showClassPosition
                        ? (combinedBreakdown.highestSubject
                            ? `Top subject: ${combinedBreakdown.highestSubject.subjectName} (${combinedBreakdown.highestSubject.averageDisplay.toFixed(1)})`
                            : "Across selected term(s)")
                        : (combinedBreakdown.highestSubject?.subjectName ?? "No scores yet")
                    }
                  />
                </div>

                {combinedBreakdown.offeredRows.length === 0 ? (
                  <div className="p-6 rounded-[var(--radius-md)] border border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                    No subjects configured for this class session yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
                    <table className="w-full text-left border-collapse text-sm">
                      <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        <tr>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3">Subject</th>
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-right">Avg</th>
                          {showSubjectPosition && (
                            <th className="px-3 sm:px-4 py-2.5 sm:py-3 text-right">Pos</th>
                          )}
                          <th className="px-3 sm:px-4 py-2.5 sm:py-3">Grade</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {combinedBreakdown.offeredRows.map((sub) => {
                          const isExpanded = Boolean(expandedSubjects[sub.subjectCode]);
                          const colSpan = 3 + (showSubjectPosition ? 1 : 0);
                          const toggleRow = () => {
                            if (!sub.hasScore) return;
                            setExpandedSubjects((prev) => ({
                              ...prev,
                              [sub.subjectCode]: !prev[sub.subjectCode],
                            }));
                          };
                          return (
                            <Fragment key={sub.subjectCode}>
                              <tr
                                onClick={toggleRow}
                                onKeyDown={(e) => {
                                  if (sub.hasScore && (e.key === "Enter" || e.key === " ")) {
                                    e.preventDefault();
                                    toggleRow();
                                  }
                                }}
                                tabIndex={sub.hasScore ? 0 : undefined}
                                aria-expanded={sub.hasScore ? isExpanded : undefined}
                                className={
                                  sub.hasScore
                                    ? "cursor-pointer hover:bg-[var(--bg-surface-container)]/40 focus:outline-none focus:bg-[var(--bg-surface-container)]/50"
                                    : undefined
                                }
                              >
                                <td className="px-3 sm:px-4 py-2.5 sm:py-3 font-semibold">
                                  <div>{sub.subjectName}</div>
                                  {!sub.hasScore && (
                                    <div className="text-[11px] font-normal text-[var(--text-muted)]">
                                      Awaiting publication
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 sm:px-4 py-2.5 sm:py-3 text-right font-mono-tabular font-semibold">
                                  {sub.averageDisplay !== null
                                    ? sub.averageDisplay.toFixed(1)
                                    : "—"}
                                </td>
                                {showSubjectPosition && (
                                  <td className="px-3 sm:px-4 py-2.5 sm:py-3 text-right font-mono-tabular text-xs font-semibold">
                                    {positions.subjectPositions[sub.subjectCode]?.split(" ")[0] ??
                                      "—"}
                                  </td>
                                )}
                                <td className="px-3 sm:px-4 py-2.5 sm:py-3 text-xs">
                                  {sub.hasScore ? (
                                    <>
                                      <span className="font-mono-tabular font-bold mr-1.5">
                                        {sub.gradeLabel ?? "—"}
                                      </span>
                                      <span className="hidden sm:inline text-[var(--text-muted)]">
                                        {sub.gradeRemark ?? ""}
                                      </span>
                                    </>
                                  ) : (
                                    <StatusBadge tone="neutral" dot>
                                      Pending
                                    </StatusBadge>
                                  )}
                                </td>
                              </tr>
                              {sub.hasScore && isExpanded && (
                                <tr className="bg-[var(--bg-canvas)]/70">
                                  <td colSpan={colSpan} className="px-3 sm:px-4 py-3">
                                    <div className="space-y-2.5">
                                      {sub.termDetails.map((td) => (
                                        <div
                                          key={`${sub.subjectCode}-${td.academicTermId ?? td.termName}`}
                                          className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2 text-xs"
                                        >
                                          {sub.termDetails.length > 1 && (
                                            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[var(--border-subtle)]">
                                              <span className="font-semibold text-[var(--text-primary)]">
                                                {td.termName}
                                              </span>
                                              <span className="font-mono-tabular font-semibold">
                                                {td.percentageDisplay !== null
                                                  ? td.percentageDisplay.toFixed(1)
                                                  : "—"}
                                                {td.gradeLabel ? ` (${td.gradeLabel})` : ""}
                                              </span>
                                            </div>
                                          )}
                                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                            {(td.components ?? []).map((comp) => (
                                              <div
                                                key={comp.code}
                                                className="rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)]/70 px-2.5 py-1.5"
                                              >
                                                <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                                                  {comp.code} ({comp.maxScore})
                                                </span>
                                                <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                                                  {comp.score !== null ? comp.score : "—"}
                                                </span>
                                              </div>
                                            ))}
                                            <div className="rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)]/70 px-2.5 py-1.5">
                                              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                                                Total
                                              </span>
                                              <span className="font-mono-tabular font-bold text-[var(--text-primary)]">
                                                {td.totalScore !== null ? td.totalScore : "—"}
                                              </span>
                                            </div>
                                            <div className="rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)]/70 px-2.5 py-1.5">
                                              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                                                Grade &amp; Remark
                                              </span>
                                              <span className="font-semibold text-[var(--text-primary)]">
                                                {td.gradeLabel ?? "—"}
                                                {td.gradeRemark ? ` · ${td.gradeRemark}` : ""}
                                              </span>
                                            </div>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>
            </div>
          )}

          {/* ACADEMIC HISTORY TAB */}
          {activeTab === "history" && (
            <SectionCard
              title={`Academic History (${overview.enrollments.length} Sessions)`}
              description="Inspect results and download official report cards across previous classes and academic sessions."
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
                          navigateTab("results");
                        }}
                      >
                        Open Report Card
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
                              {card.academicTerm?.name ?? card.reportScope} PDF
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

          {/* MY PROFILE TAB (Matching Stitch) */}
          {activeTab === "profile" && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <SectionCard
                title="Student Identity Record"
                description="Academic and enrollment details are managed by school administration."
                className="lg:col-span-7"
                actions={<StatusBadge tone="neutral">Read-only</StatusBadge>}
              >
                <div className="space-y-4">
                  <div className="flex items-center gap-3 pb-3 border-b border-[var(--border-subtle)]">
                    <div className="w-11 h-11 rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] flex items-center justify-center font-bold">
                      {getInitials(overview.student.firstName, overview.student.lastName)}
                    </div>
                    <div>
                      <p className="text-sm font-bold">
                        {overview.student.firstName} {overview.student.lastName}
                      </p>
                      <p className="font-mono-tabular text-xs text-[var(--text-muted)]">
                        {overview.student.admissionNumber}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4 text-xs">
                    <div>
                      <span className="text-[var(--text-muted)] block">Current Class</span>
                      <span className="font-semibold text-sm mt-0.5 block">
                        {activeEnrollment?.currentClass ?? "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)] block">Enrollment Status</span>
                      <span className="font-semibold text-sm mt-0.5 block text-emerald-500">
                        Active · Enrolled
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)] block">Date of Birth</span>
                      <span className="font-mono-tabular mt-0.5 block">
                        {overview.student.dateOfBirth ?? "—"}
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--text-muted)] block">Gender</span>
                      <span className="mt-0.5 block">{overview.student.gender ?? "—"}</span>
                    </div>
                  </div>
                </div>
              </SectionCard>

              <SectionCard
                title="Account & Security"
                description="Manage your portal password and profile details."
                className="lg:col-span-5"
              >
                <div className="space-y-4 text-xs">
                  <div>
                    <span className="text-[var(--text-muted)] block">Sign-In Credentials</span>
                    <span className="font-mono-tabular font-semibold mt-0.5 block">
                      {overview.student.admissionNumber}
                      {account?.username ? ` · ${account.username}` : ""}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block">Email Address</span>
                    <span className="mt-0.5 block">
                      {account?.email ?? overview.student.email ?? "Not set"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[var(--text-muted)] block">Phone Number</span>
                    <span className="font-mono-tabular mt-0.5 block">
                      {account?.phoneNumber ?? overview.student.phoneNumber ?? "Not set"}
                    </span>
                  </div>
                  <Link href="/profile" className="block pt-1">
                    <PrimaryButton type="button" className="w-full">
                      <User className="w-3.5 h-3.5" />
                      <span>Edit Profile &amp; Password</span>
                    </PrimaryButton>
                  </Link>
                </div>
              </SectionCard>
            </div>
          )}
        </div>
      )}
    </AppShell>
  );
}

export default function StudentPortalPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)]">
          <InlineLoadingState label="Loading Student Portal..." />
        </div>
      }
    >
      <StudentPortalContent />
    </Suspense>
  );
}
