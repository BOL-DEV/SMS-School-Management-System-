"use client";

import { Building2, CheckCircle2, FileText, GraduationCap, LockKeyhole, Users } from "lucide-react";
import { StatusBadge } from "@/components/ui/stitch-primitives";

export type ShowcaseTabId = "org" | "teacher" | "student";

/**
 * Focused, airy hero workspace preview built with BOLXOLVE's real design tokens.
 * Avoids cramped miniature sidebars and excessive sub-tables so visitors grasp
 * the platform's purpose at a glance.
 */
export function HeroProductPreview({ platformName }: { platformName: string }) {
  return (
    <div className="rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-xl overflow-hidden">
      {/* Window Chrome */}
      <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-container)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--border-strong)]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--border-strong)]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--brand-primary)]" />
          </div>
          <span className="text-xs font-mono-tabular text-[var(--text-muted)] truncate">
            {platformName} · Northbridge Schools Group
          </span>
        </div>
        <span className="text-[11px] font-semibold text-[var(--text-muted)] shrink-0">
          Illustrative Preview
        </span>
      </div>

      {/* Main Content */}
      <div className="p-5 sm:p-6 space-y-5 bg-[var(--bg-canvas)]/40">
        {/* Branch Summary Row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div className="p-4 rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold">Main Campus · Primary</span>
              <StatusBadge status="ACTIVE" dot>
                First Term
              </StatusBadge>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Class Teacher Mode · 2026/2027 Session
            </p>
          </div>

          <div className="p-4 rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold">Annex Campus · Secondary</span>
              <StatusBadge status="REVIEW" dot>
                In Review
              </StatusBadge>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Subject Teacher Mode · Approval Gated
            </p>
          </div>
        </div>

        {/* Clean Result & Report Preview */}
        <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-[var(--text-muted)]" />
              <span className="text-sm font-semibold">Term Result Sheet &amp; Report Card</span>
            </div>
            <StatusBadge status="PUBLISHED">Signed PDF Ready</StatusBadge>
          </div>

          <div className="divide-y divide-[var(--border-subtle)] text-xs sm:text-sm font-mono-tabular">
            {[
              { subject: "Mathematics", score: "CA 34 · Exam 50", total: "84% · A1" },
              { subject: "English Studies", score: "CA 31 · Exam 47", total: "78% · B2" },
              { subject: "Basic Science", score: "CA 35 · Exam 52", total: "87% · A1" },
            ].map((row) => (
              <div
                key={row.subject}
                className="py-2.5 flex items-center justify-between gap-3"
              >
                <span className="font-sans font-medium text-[var(--text-primary)]">
                  {row.subject}
                </span>
                <div className="flex items-center gap-4">
                  <span className="hidden sm:inline text-xs text-[var(--text-muted)]">
                    {row.score}
                  </span>
                  <span className="font-semibold text-[var(--text-primary)]">{row.total}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <LockKeyhole className="w-3.5 h-3.5 text-[var(--status-success)]" />
              <span>Branded School Portal &amp; Tenant-Scoped Access</span>
            </span>
            <span className="font-mono-tabular">Per-Term Billing Tracked</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function OrganizationShowcaseVisual() {
  return (
    <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-container)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Building2 className="w-4 h-4" />
          <span>Organization Control Workspace · Multi-Branch Overview</span>
        </div>
        <span className="text-[11px] text-[var(--text-muted)]">Illustrative View</span>
      </div>

      <div className="p-5 sm:p-6 space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div className="space-y-1">
            <span className="text-[var(--text-muted)] font-medium">Branch Structure</span>
            <p className="text-base font-bold">Primary &amp; Secondary</p>
            <p className="text-[var(--text-muted)]">Independent sessions &amp; terms</p>
          </div>
          <div className="space-y-1">
            <span className="text-[var(--text-muted)] font-medium">Portal Architecture</span>
            <p className="text-base font-bold">Branded &amp; Scoped</p>
            <p className="text-[var(--text-muted)]">Custom domain &amp; branch URLs</p>
          </div>
          <div className="space-y-1">
            <span className="text-[var(--text-muted)] font-medium">Financial Oversight</span>
            <p className="text-base font-bold">Per-Term Ledger</p>
            <p className="text-[var(--text-muted)]">Invoices, credits &amp; receipts</p>
          </div>
        </div>

        <div className="border-t border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] text-sm">
          {[
            {
              branch: "Main Campus · Primary",
              detail: "2026/2027 · Second Term · Class Teacher Mode",
              status: "ACTIVE",
            },
            {
              branch: "Secondary Campus",
              detail: "2026/2027 · Second Term · Subject Teacher Mode",
              status: "ACTIVE",
            },
            {
              branch: "West Annex",
              detail: "2027/2028 · Draft Session Configured",
              status: "DRAFT",
            },
          ].map((row) => (
            <div
              key={row.branch}
              className="py-3.5 flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <p className="font-semibold text-sm">{row.branch}</p>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">{row.detail}</p>
              </div>
              <StatusBadge status={row.status} dot>
                {row.status}
              </StatusBadge>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function TeacherWorkspaceVisual() {
  return (
    <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-container)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Users className="w-4 h-4" />
          <span>Teacher Workspace · JSS 2 Mathematics</span>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status="ACTIVE">Auto-Saved Draft</StatusBadge>
          <StatusBadge tone="info">Subject Teacher</StatusBadge>
        </div>
      </div>

      <div className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[var(--text-muted)]">
            Standard: First CA (20) + Second CA (20) + Examination (60) · Live Grading Scale Active
          </p>
          <span className="px-3 py-1 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] font-semibold text-xs">
            Submit Sheet
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[11px] uppercase text-[var(--text-muted)]">
                <th className="py-2.5 pr-4">Student</th>
                <th className="py-2.5 px-3 text-right">CA 1</th>
                <th className="py-2.5 px-3 text-right">CA 2</th>
                <th className="py-2.5 px-3 text-right">Exam</th>
                <th className="py-2.5 px-3 text-right">Total</th>
                <th className="py-2.5 pl-3 text-right">Grade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] font-mono-tabular text-xs sm:text-sm">
              {[
                { name: "Danjuma Aisha", ca1: "17", ca2: "18", exam: "51", total: "86.0", grade: "A1" },
                { name: "Okafor Chidi", ca1: "14", ca2: "15", exam: "43", total: "72.0", grade: "B2" },
                { name: "Bello Zainab", ca1: "16", ca2: "16", exam: "48", total: "80.0", grade: "A1" },
                { name: "Adeyemi Tolu", ca1: "15", ca2: "14", exam: "45", total: "74.0", grade: "B2" },
              ].map((r) => (
                <tr key={r.name}>
                  <td className="py-3 pr-4 font-sans font-medium">{r.name}</td>
                  <td className="py-3 px-3 text-right text-[var(--text-muted)]">{r.ca1}</td>
                  <td className="py-3 px-3 text-right text-[var(--text-muted)]">{r.ca2}</td>
                  <td className="py-3 px-3 text-right text-[var(--text-muted)]">{r.exam}</td>
                  <td className="py-3 px-3 text-right font-semibold">{r.total}</td>
                  <td className="py-3 pl-3 text-right">
                    <StatusBadge tone="success">{r.grade}</StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function StudentPortalVisual() {
  return (
    <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-container)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <GraduationCap className="w-4 h-4" />
          <span>Student Academic Portal · Published Academic Record</span>
        </div>
        <StatusBadge status="PUBLISHED" dot>
          PUBLISHED
        </StatusBadge>
      </div>

      <div className="p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-subtle)]">
          <div>
            <p className="text-base font-bold">2026/2027 Session · Term 1 &amp; Term 2</p>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Compare published terms, inspect subject grades, and download official report PDFs.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-semibold text-xs">
            <FileText className="w-3.5 h-3.5" />
            <span>Download Report Card PDF</span>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 text-sm">
          <div>
            <p className="text-xs text-[var(--text-muted)]">Access Scope</p>
            <p className="font-bold mt-1 inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[var(--status-success)]" />
              Self-Only Published
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Students view only their own released records.
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--text-muted)]">Cumulative Average</p>
            <p className="text-lg font-bold font-mono-tabular mt-1">81.4% · Grade A1</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Calculated across selected published terms.
            </p>
          </div>
          <div>
            <p className="text-xs text-[var(--text-muted)]">Report Verification</p>
            <p className="font-bold mt-1">Signed A4 PDF</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Authorized teacher &amp; principal signatories.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
