"use client";

import {
  Building2,
  CheckCircle2,
  FileText,
  Globe,
  GraduationCap,
  Layers,
  LockKeyhole,
  Receipt,
  ShieldCheck,
  Users,
} from "lucide-react";
import { StatusBadge } from "@/components/ui/stitch-primitives";

export type ShowcaseTabId = "org" | "teacher" | "student" | "portal";

/**
 * Representative first-fold SaaS workspace preview composed strictly from
 * BOLXOLVE's real design tokens, capabilities, and screen vocabulary.
 */
export function HeroProductPreview({ platformName }: { platformName: string }) {
  return (
    <div className="relative rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-xl overflow-hidden">
      {/* Window Chrome */}
      <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-container)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--border-strong)]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--border-strong)]" />
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--brand-primary)]" />
          </div>
          <span className="text-[11px] font-mono-tabular text-[var(--text-muted)] truncate pl-1">
            {platformName} · Organization &amp; Academic Operations
          </span>
        </div>
        <StatusBadge tone="lime">Illustrative Preview</StatusBadge>
      </div>

      {/* App Shell Composition */}
      <div className="grid grid-cols-1 sm:grid-cols-12">
        {/* Left Navigation Strip */}
        <aside className="hidden sm:flex sm:col-span-4 border-r border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/45 p-3.5 flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <p className="text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">
                School Group
              </p>
              <p className="text-xs font-bold mt-0.5 truncate">Northbridge Schools</p>
              <p className="text-[11px] text-[var(--text-muted)]">Primary &amp; Secondary</p>
            </div>

            <nav aria-label="Preview navigation" className="space-y-1 text-[11px] font-medium">
              {[
                { label: "Organization Overview", active: true },
                { label: "Campus Branches", active: false },
                { label: "Sessions & Classes", active: false },
                { label: "Result Sheets & PDFs", active: false },
                { label: "Term Billing Ledger", active: false },
              ].map((item) => (
                <div
                  key={item.label}
                  className={`px-2.5 py-1.5 rounded-[var(--radius-sm)] flex items-center justify-between ${
                    item.active
                      ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] font-semibold"
                      : "text-[var(--text-muted)]"
                  }`}
                >
                  <span className="truncate">{item.label}</span>
                </div>
              ))}
            </nav>
          </div>

          <div className="p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Portal Branding
            </p>
            <div className="flex items-center gap-1.5 text-[11px] font-mono-tabular">
              <LockKeyhole className="w-3 h-3 text-[var(--status-success)] shrink-0" />
              <span className="truncate">Custom School Domain</span>
            </div>
          </div>
        </aside>

        {/* Main Workspace Canvas */}
        <div className="sm:col-span-8 p-4 space-y-3.5 bg-[var(--bg-canvas)]/55">
          {/* Top KPI Strip */}
          <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
            <div className="p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <p className="text-[10px] uppercase font-semibold text-[var(--text-muted)] truncate">
                Branches
              </p>
              <p className="text-sm sm:text-base font-bold font-mono-tabular mt-0.5 truncate">
                2 Active
              </p>
              <p className="text-[10px] text-[var(--text-muted)] truncate">Own calendars</p>
            </div>
            <div className="p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <p className="text-[10px] uppercase font-semibold text-[var(--text-muted)] truncate">
                Workflow
              </p>
              <p className="text-sm sm:text-base font-bold font-mono-tabular mt-0.5 truncate">
                Term 1
              </p>
              <p className="text-[10px] text-[var(--text-muted)] truncate">Approval gated</p>
            </div>
            <div className="p-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
              <p className="text-[10px] uppercase font-semibold text-[var(--text-muted)] truncate">
                Reports
              </p>
              <p className="text-sm sm:text-base font-bold font-mono-tabular mt-0.5 truncate">
                PDF Ready
              </p>
              <p className="text-[10px] text-[var(--status-success)] font-medium truncate">
                Signed links
              </p>
            </div>
          </div>

          {/* Branch Operations Table */}
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden">
            <div className="px-3 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between">
              <span className="text-xs font-semibold">Branch Operations</span>
              <span className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                2026/2027 Session
              </span>
            </div>
            <div className="divide-y divide-[var(--border-subtle)] text-[11px]">
              <div className="px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold truncate">Main Campus · Primary</p>
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Class Teacher Mode · First Term
                  </p>
                </div>
                <StatusBadge status="PUBLISHED">PUBLISHED</StatusBadge>
              </div>
              <div className="px-3 py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold truncate">Annex Campus · Secondary</p>
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Subject Teacher Mode · First Term
                  </p>
                </div>
                <StatusBadge status="REVIEW">IN REVIEW</StatusBadge>
              </div>
            </div>
          </div>

          {/* Sample Academic Result Sheet Preview */}
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <FileText className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                <span>Report Card &amp; Assessment Sheet</span>
              </div>
              <span className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                CA (40) + Exam (60)
              </span>
            </div>
            <div className="grid grid-cols-12 gap-1 px-2 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] text-[10px] font-bold uppercase text-[var(--text-muted)]">
              <span className="col-span-5">Subject</span>
              <span className="col-span-2 text-right">CA</span>
              <span className="col-span-2 text-right">Exam</span>
              <span className="col-span-3 text-right">Total · Grade</span>
            </div>
            <div className="divide-y divide-[var(--border-subtle)] text-[11px] font-mono-tabular">
              {[
                { sub: "Mathematics", ca: "34", exam: "50", total: "84 · A1" },
                { sub: "English Studies", ca: "31", exam: "47", total: "78 · B2" },
                { sub: "Basic Science", ca: "35", exam: "52", total: "87 · A1" },
              ].map((row) => (
                <div key={row.sub} className="grid grid-cols-12 gap-1 px-2 py-1.5 items-center">
                  <span className="col-span-5 font-sans font-medium truncate">{row.sub}</span>
                  <span className="col-span-2 text-right text-[var(--text-muted)]">{row.ca}</span>
                  <span className="col-span-2 text-right text-[var(--text-muted)]">{row.exam}</span>
                  <span className="col-span-3 text-right font-semibold">{row.total}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function OrganizationShowcaseVisual() {
  return (
    <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shadow-sm">
      <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-container)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Building2 className="w-4 h-4" />
          <span>Organization Control Workspace · Multi-Branch Oversight</span>
        </div>
        <StatusBadge tone="neutral">Illustrative View</StatusBadge>
      </div>
      <div className="p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Branches", val: "Primary & Sec.", sub: "Isolated calendars" },
            { label: "Result Policy", val: "Per Branch", sub: "Class / Subject mode" },
            { label: "Staff Roles", val: "Scoped RBAC", sub: "Owner, Head, Teacher" },
            { label: "Term Billing", val: "Consolidated", sub: "Per active student" },
          ].map((stat) => (
            <div
              key={stat.label}
              className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
            >
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {stat.label}
              </p>
              <p className="text-sm font-bold mt-1">{stat.val}</p>
              <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{stat.sub}</p>
            </div>
          ))}
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] text-xs">
          {[
            {
              branch: "Primary Campus",
              calendar: "2026/2027 · Second Term (ACTIVE)",
              mode: "Class Teacher Mode",
              status: "ACTIVE",
            },
            {
              branch: "Secondary Campus",
              calendar: "2026/2027 · Second Term (ACTIVE)",
              mode: "Subject Teacher Mode",
              status: "ACTIVE",
            },
            {
              branch: "West Annex",
              calendar: "2027/2028 · Draft Session",
              mode: "Requires Branch Approval",
              status: "DRAFT",
            },
          ].map((row) => (
            <div
              key={row.branch}
              className="px-4 py-3 flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <p className="font-semibold">{row.branch}</p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {row.calendar} · {row.mode}
                </p>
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
    <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shadow-sm">
      <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-container)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Users className="w-4 h-4" />
          <span>Teacher Workspace · Inline Result Sheet</span>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status="ACTIVE">Auto-Saved Draft</StatusBadge>
          <StatusBadge tone="info">SUBJECT_TEACHER</StatusBadge>
        </div>
      </div>
      <div className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <p className="font-bold text-sm">JSS 2 · Mathematics (MTH)</p>
            <p className="text-[var(--text-muted)]">
              First CA (20) + Second CA (20) + Examination (60) · Total 100
            </p>
          </div>
          <span className="px-3 py-1 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] font-semibold text-[11px]">
            Submit for Review
          </span>
        </div>

        <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[10px] uppercase text-[var(--text-muted)]">
              <tr>
                <th className="px-3 py-2">Student</th>
                <th className="px-3 py-2 text-right">CA 1 (20)</th>
                <th className="px-3 py-2 text-right">CA 2 (20)</th>
                <th className="px-3 py-2 text-right">Exam (60)</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2 text-right">Grade</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] font-mono-tabular">
              {[
                { name: "Danjuma Aisha", ca1: "17", ca2: "18", exam: "51", total: "86.0", grade: "A1" },
                { name: "Okafor Chidi", ca1: "14", ca2: "15", exam: "43", total: "72.0", grade: "B2" },
                { name: "Bello Zainab", ca1: "16", ca2: "16", exam: "48", total: "80.0", grade: "A1" },
              ].map((r) => (
                <tr key={r.name}>
                  <td className="px-3 py-2.5 font-sans font-medium">{r.name}</td>
                  <td className="px-3 py-2.5 text-right">{r.ca1}</td>
                  <td className="px-3 py-2.5 text-right">{r.ca2}</td>
                  <td className="px-3 py-2.5 text-right">{r.exam}</td>
                  <td className="px-3 py-2.5 text-right font-semibold">{r.total}</td>
                  <td className="px-3 py-2.5 text-right">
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
    <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shadow-sm">
      <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-container)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <GraduationCap className="w-4 h-4" />
          <span>Student Academic Portal · Published Results &amp; PDF</span>
        </div>
        <StatusBadge status="PUBLISHED" dot>
          PUBLISHED
        </StatusBadge>
      </div>
      <div className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs">
          <div>
            <p className="font-bold text-sm">2026/2027 · Second Term &amp; Cumulative</p>
            <p className="text-[var(--text-muted)]">
              Toggle terms to view combined session averages or download your signed report PDF.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] font-semibold text-[11px]">
            <FileText className="w-3.5 h-3.5" />
            Download PDF Report
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
            <p className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">
              Term Selection
            </p>
            <p className="font-semibold mt-1">Term 1 + Term 2</p>
            <p className="text-[11px] text-[var(--text-muted)]">Published snapshots only</p>
          </div>
          <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
            <p className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">
              Overall Average
            </p>
            <p className="text-base font-bold font-mono-tabular mt-1">81.4%</p>
            <p className="text-[11px] text-[var(--status-success)] font-medium">Grade A1 · Distinction</p>
          </div>
          <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
            <p className="text-[10px] font-semibold uppercase text-[var(--text-muted)]">
              Signatories
            </p>
            <p className="font-semibold mt-1">Class Teacher &amp; Head</p>
            <p className="text-[11px] text-[var(--text-muted)]">Authorized on PDF</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BrandedPortalVisual() {
  return (
    <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] overflow-hidden shadow-sm">
      <div className="px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-container)] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Globe className="w-4 h-4" />
          <span>Organization-Branded Portal · Split &amp; Compact Layouts</span>
        </div>
        <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
          portal.yourschool.edu
        </span>
      </div>
      <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
        <div className="md:col-span-6 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[#08090B] text-[#FAF8F3] p-4 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-[var(--radius-sm)] bg-[#16A34A] text-white font-bold text-xs flex items-center justify-center">
                NB
              </div>
              <div>
                <p className="text-xs font-bold">Northbridge Academy</p>
                <p className="text-[10px] text-[#9CA3AF]">Secondary Campus Portal</p>
              </div>
            </div>
            <p className="text-sm font-bold leading-snug pt-1">
              Academic records &amp; result verification for staff and students.
            </p>
          </div>
          <div className="flex items-center justify-between text-[10px] text-[#9CA3AF] pt-2 border-t border-white/10">
            <span>Custom Accent &amp; Crest</span>
            <span>Tenant-Locked Access</span>
          </div>
        </div>

        <div className="md:col-span-6 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 flex flex-col justify-between gap-3 text-xs">
          <div className="space-y-2">
            <p className="font-bold">School Portal Sign In</p>
            <div className="h-7 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 flex items-center text-[11px] text-[var(--text-muted)]">
              Username, Email, or Admission No.
            </div>
            <div className="h-7 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 flex items-center text-[11px] text-[var(--text-muted)]">
              ••••••••••••
            </div>
            <div className="h-7 rounded-[var(--radius-sm)] bg-[#16A34A] text-white font-semibold flex items-center justify-center text-[11px]">
              Sign In to School Portal
            </div>
          </div>
          <div className="flex items-center justify-between text-[10px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3 h-3" />
              Protected sign-in
            </span>
            <span>Powered by BOLXOLVE</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function BillingLedgerMiniVisual() {
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 space-y-2.5 text-xs">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold">
          <Receipt className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          <span>Organization Term Billing</span>
        </div>
        <StatusBadge status="ACTIVE">Per-Student · Per-Term</StatusBadge>
      </div>
      <div className="grid grid-cols-3 gap-2 font-mono-tabular">
        <div className="p-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <span className="text-[10px] font-sans text-[var(--text-muted)] block">Period</span>
          <span className="font-semibold">2026/27 · T1</span>
        </div>
        <div className="p-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <span className="text-[10px] font-sans text-[var(--text-muted)] block">Waivers</span>
          <span className="font-semibold">Auto-Checked</span>
        </div>
        <div className="p-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <span className="text-[10px] font-sans text-[var(--text-muted)] block">Documents</span>
          <span className="font-semibold">Invoice &amp; Receipt</span>
        </div>
      </div>
    </div>
  );
}

export function AcademicStructureMiniVisual() {
  return (
    <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-semibold flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-[var(--text-muted)]" />
          Branch Hierarchy &amp; Academic Setup
        </span>
        <StatusBadge tone="info">Multi-Branch</StatusBadge>
      </div>
      <div className="space-y-2">
        {[
          {
            title: "Session & Custom Terms",
            detail: "Draft, Active & Completed lifecycles per campus",
          },
          {
            title: "Classes, Arms & Subjects",
            detail: "Primary/Secondary progression & custom grading bands",
          },
          {
            title: "Teacher Assignments",
            detail: "Class Teacher & Subject Teacher scopes with approvals",
          },
        ].map((item) => (
          <div
            key={item.title}
            className="flex items-start gap-2.5 p-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)]"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-success)] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold leading-snug">{item.title}</p>
              <p className="text-[11px] text-[var(--text-muted)]">{item.detail}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
