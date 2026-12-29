"use client";

import {
  Bell,
  Building2,
  CheckCircle2,
  FileText,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LockKeyhole,
  Search,
  Settings,
  Users,
} from "lucide-react";
import { ElimstacMark } from "@/components/ui/elimstac-mark";
import { StatusBadge } from "@/components/ui/stitch-primitives";

export type ShowcaseTabId = "org" | "teacher" | "student";

const HERO_CLASS_PROGRESS = [
  { label: "PRI 5", height: "42%", active: false },
  { label: "JSS 1", height: "64%", active: false },
  { label: "JSS 2", height: "54%", active: false },
  { label: "JSS 3", height: "78%", active: false },
  { label: "SS 1", height: "70%", active: false },
  { label: "SS 2", height: "92%", active: true },
  { label: "SS 3", height: "74%", active: false },
] as const;

/**
 * Skolora-inspired clean architectural product frame for the hero:
 * slim icon navigation rail, focused header bar, 3 scannable metric tiles,
 * and one visual bar chart without dense tables or text clutter.
 */
export function HeroProductPreview({ platformName }: { platformName: string }) {
  return (
    <div className="relative">
      {/* Subtle ambient depth glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-4 rounded-3xl bg-[radial-gradient(ellipse_at_60%_40%,rgba(205,242,43,0.22),transparent_65%)] dark:bg-[radial-gradient(ellipse_at_60%_40%,rgba(205,242,43,0.14),transparent_65%)] blur-2xl"
      />

      <div className="relative rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[0_24px_60px_-20px_rgba(8,9,11,0.16)] dark:shadow-[0_24px_60px_-20px_rgba(0,0,0,0.6)] overflow-hidden flex min-h-[340px]">
        {/* Slim App Rail */}
        <aside
          aria-hidden="true"
          className="hidden sm:flex w-12 shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 py-3.5 flex-col items-center justify-between"
        >
          <div className="space-y-3 flex flex-col items-center">
            <ElimstacMark className="w-7 h-8" />
            <div className="w-8 h-8 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] flex items-center justify-center shadow-xs">
              <LayoutDashboard className="w-4 h-4" />
            </div>
            {[Building2, GraduationCap, Users, FileText].map((Icon, idx) => (
              <div
                key={idx}
                className="w-8 h-8 rounded-lg text-[var(--text-muted)]/70 flex items-center justify-center"
              >
                <Icon className="w-4 h-4" />
              </div>
            ))}
          </div>
          <div className="w-8 h-8 rounded-lg text-[var(--text-muted)]/60 flex items-center justify-center">
            <Settings className="w-4 h-4" />
          </div>
        </aside>

        {/* Main Workspace Surface */}
        <div className="flex-1 min-w-0 flex flex-col">
          {/* App Top Bar */}
          <div className="px-4 sm:px-5 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3 bg-[var(--bg-surface)]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-semibold truncate">Northbridge Schools</span>
              <span className="px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-[10px] font-mono-tabular font-semibold text-[var(--text-muted)] shrink-0">
                ORG
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 text-[11px] text-[var(--text-muted)]">
                <Search className="w-3 h-3" />
                <span>Search branch...</span>
              </div>
              <div className="w-6 h-6 rounded-full border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)]">
                <Bell className="w-3 h-3" />
              </div>
              <div className="w-6 h-6 rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] text-[10px] font-bold flex items-center justify-center">
                NB
              </div>
            </div>
          </div>

          {/* Body */}
          <div className="p-4 sm:p-5 space-y-4 bg-[var(--bg-canvas)]/35 flex-1">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-mono-tabular font-semibold uppercase tracking-[0.12em] text-[var(--text-muted)]">
                  Academic Overview · {platformName}
                </p>
                <p className="text-sm font-semibold mt-0.5">2026/2027 · Second Term</p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--status-success)]">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--status-success)]" />
                Active Term
              </span>
            </div>

            {/* 3 Scannable Metric Tiles */}
            <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
              <div className="p-2.5 sm:p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <p className="text-[13px] sm:text-lg font-bold font-mono-tabular tracking-tight leading-none whitespace-nowrap">
                  2 Branches
                </p>
                <p className="text-[9px] sm:text-[10px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)] mt-1.5">
                  Primary &amp; Sec
                </p>
              </div>
              <div className="p-2.5 sm:p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <p className="text-[13px] sm:text-lg font-bold font-mono-tabular tracking-tight leading-none whitespace-nowrap">
                  CA + Exam
                </p>
                <p className="text-[9px] sm:text-[10px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)] mt-1.5">
                  Weighted Scale
                </p>
              </div>
              <div className="p-2.5 sm:p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
                <p className="text-[13px] sm:text-lg font-bold font-mono-tabular tracking-tight leading-none whitespace-nowrap">
                  Signed
                </p>
                <p className="text-[9px] sm:text-[10px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)] mt-1.5">
                  PDF Reports
                </p>
              </div>
            </div>

            {/* Visual Submission Chart Panel */}
            <div className="p-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] space-y-3">
              <div className="flex items-center justify-between text-[10px] font-mono-tabular uppercase tracking-[0.12em] text-[var(--text-muted)]">
                <span>Result Readiness · By Class</span>
                <span className="text-[var(--text-primary)] font-semibold">Illustrative Preview</span>
              </div>

              <div className="h-28 flex items-end gap-2 sm:gap-2.5 pt-2">
                {HERO_CLASS_PROGRESS.map((bar) => (
                  <div key={bar.label} className="group flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                    <div
                      style={{ height: bar.height }}
                      className={`w-full rounded-t-md transition-all duration-300 group-hover:-translate-y-0.5 ${
                        bar.active
                          ? "bg-[#08090B] dark:bg-[#CDF22B] ring-2 ring-[#CDF22B]/70 dark:ring-[#CDF22B]/30"
                          : "bg-[var(--bg-surface-high)] dark:bg-[#2E333E] group-hover:bg-[var(--border-strong)] dark:group-hover:bg-[#3D4352]"
                      }`}
                    />
                    <span className="text-[9px] font-mono-tabular text-[var(--text-muted)] transition-colors group-hover:text-[var(--text-primary)]">
                      {bar.label}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Staggered architecture stack inspired by Skolora's "One account, many schools" cascade.
 */
export function TenantHierarchyCascade({ platformName }: { platformName: string }) {
  const layers = [
    {
      badge: "PLATFORM",
      title: `${platformName} Infrastructure`,
      subtitle: "Host routing, custom domains & signed PDF reports",
      count: "CORE",
      highlighted: false,
      offset: "sm:mr-14",
    },
    {
      badge: "YOUR ORGANIZATION",
      title: "School Group Owner",
      subtitle: "School identity, branches & per-term billing",
      count: "×1",
      highlighted: true,
      offset: "sm:ml-4 sm:mr-10",
    },
    {
      badge: "CAMPUS BRANCH",
      title: "Primary / Secondary Branch",
      subtitle: "Independent sessions, terms, scales & staff",
      count: "×N",
      highlighted: false,
      offset: "sm:ml-10 sm:mr-4",
    },
    {
      badge: "CLASS & PORTAL",
      title: "Teachers & Students",
      subtitle: "Score sheets, approvals & published report cards",
      count: "∞",
      highlighted: false,
      offset: "sm:ml-16",
    },
  ];

  return (
    <div className="space-y-3 relative">
      {layers.map((layer) => (
        <div
          key={layer.badge}
          className={`rounded-2xl border p-4 sm:p-5 flex items-center justify-between gap-4 transition-all duration-200 hover:translate-x-1 ${
            layer.offset
          } ${
            layer.highlighted
              ? "bg-[#CDF22B] border-[#B6DB14] text-[#08090B] shadow-[0_14px_34px_-12px_rgba(205,242,43,0.55)]"
              : "bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)] shadow-xs hover:border-[var(--border-strong)]"
          }`}
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${
                layer.highlighted
                  ? "bg-[#08090B]/10 border-[#08090B]/15 text-[#08090B]"
                  : "bg-[var(--bg-canvas)] border-[var(--border-subtle)] text-[var(--text-primary)]"
              }`}
            >
              {layer.badge === "PLATFORM" && <Layers className="w-4 h-4" />}
              {layer.badge === "YOUR ORGANIZATION" && <Building2 className="w-4 h-4" />}
              {layer.badge === "CAMPUS BRANCH" && <GraduationCap className="w-4 h-4" />}
              {layer.badge === "CLASS & PORTAL" && <Users className="w-4 h-4" />}
            </div>

            <div className="min-w-0">
              <p
                className={`text-[10px] font-mono-tabular font-semibold uppercase tracking-[0.14em] ${
                  layer.highlighted ? "text-[#08090B]/70" : "text-[var(--text-muted)]"
                }`}
              >
                {layer.badge}
              </p>
              <p className="text-sm sm:text-base font-bold tracking-tight truncate mt-0.5">
                {layer.title}
              </p>
              <p
                className={`text-xs truncate mt-0.5 ${
                  layer.highlighted ? "text-[#08090B]/80" : "text-[var(--text-muted)]"
                }`}
              >
                {layer.subtitle}
              </p>
            </div>
          </div>

          <span
            className={`text-xs font-mono-tabular font-bold shrink-0 ${
              layer.highlighted ? "text-[#08090B]" : "text-[var(--text-muted)]"
            }`}
          >
            {layer.count}
          </span>
        </div>
      ))}
    </div>
  );
}

export function OrganizationShowcaseVisual() {
  return (
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Building2 className="w-4 h-4" />
          <span>Organization Control · Multi-Branch Overview</span>
        </div>
        <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
          ROLE · OWNER
        </span>
      </div>

      <div className="divide-y divide-[var(--border-subtle)]">
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)]">
          <div className="p-5 space-y-1">
            <span className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
              Campuses
            </span>
            <p className="text-lg font-bold tracking-tight">Primary &amp; Secondary</p>
            <p className="text-xs text-[var(--text-muted)]">Independent sessions &amp; terms</p>
          </div>
          <div className="p-5 space-y-1">
            <span className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
              Portal Access
            </span>
            <p className="text-lg font-bold tracking-tight">Domain Branded</p>
            <p className="text-xs text-[var(--text-muted)]">Host-scoped tenant login</p>
          </div>
          <div className="p-5 space-y-1">
            <span className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
              Billing Ledger
            </span>
            <p className="text-lg font-bold tracking-tight">Per-Student Term</p>
            <p className="text-xs text-[var(--text-muted)]">Consolidated receipts &amp; dues</p>
          </div>
        </div>

        <div className="divide-y divide-[var(--border-subtle)] px-5">
          {[
            {
              branch: "Main Campus · Primary",
              detail: "2026/2027 · Second Term · Class Teacher Workflow",
              status: "ACTIVE",
            },
            {
              branch: "Secondary Campus",
              detail: "2026/2027 · Second Term · Subject Teacher Workflow",
              status: "ACTIVE",
            },
            {
              branch: "West Annex",
              detail: "2027/2028 · Draft Academic Session Ready",
              status: "DRAFT",
            },
          ].map((row) => (
            <div
              key={row.branch}
              className="py-4 flex flex-wrap items-center justify-between gap-2"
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
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <Users className="w-4 h-4" />
          <span>Teacher Workspace · JSS 2 Mathematics</span>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status="ACTIVE">Auto-Saved Draft</StatusBadge>
          <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
            ROLE · TEACHER
          </span>
        </div>
      </div>

      <div className="p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-[var(--text-muted)]">
            Assessment Standard: CA 1 (20) + CA 2 (20) + Exam (60) · Live Grading Active
          </p>
          <span className="px-3 py-1.5 rounded-lg bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] font-semibold text-xs">
            Submit for Review
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] text-[11px] font-mono-tabular uppercase text-[var(--text-muted)]">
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
    <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          <GraduationCap className="w-4 h-4" />
          <span>Student Academic Portal · Published Results</span>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status="PUBLISHED" dot>
            PUBLISHED
          </StatusBadge>
          <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
            SELF-SERVICE
          </span>
        </div>
      </div>

      <div className="divide-y divide-[var(--border-subtle)]">
        <div className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-base font-bold">2026/2027 Session · Term 1 &amp; Term 2</p>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Compare published terms, inspect subject grades, and download signed report PDFs.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-canvas)] font-semibold text-xs">
            <FileText className="w-3.5 h-3.5" />
            <span>Download Report PDF</span>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-[var(--border-subtle)] text-sm">
          <div className="p-5">
            <p className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
              Access Scope
            </p>
            <p className="font-bold mt-1.5 inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-[var(--status-success)]" />
              Published Only
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Students view strictly their own released results.
            </p>
          </div>
          <div className="p-5">
            <p className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
              Cumulative Average
            </p>
            <p className="text-lg font-bold font-mono-tabular mt-1.5">81.4% · Grade A1</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Computed across selected published terms.
            </p>
          </div>
          <div className="p-5">
            <p className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
              Verification
            </p>
            <p className="font-bold mt-1.5 inline-flex items-center gap-1.5">
              <LockKeyhole className="w-4 h-4 text-[var(--text-muted)]" />
              Signed A4 PDF
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Official school signatories and layout template.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
