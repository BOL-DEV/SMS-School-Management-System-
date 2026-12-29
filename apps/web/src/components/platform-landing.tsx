"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { AuthAccountDto, TenantHostContextDto } from "@bolxolve/contracts";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FileCheck2,
  Globe,
  GraduationCap,
  Layers,
  LockKeyhole,
  Menu,
  Moon,
  Receipt,
  ShieldCheck,
  Sun,
  Users,
  X,
} from "lucide-react";
import { PrimaryButton, SecondaryButton, StatusBadge } from "@/components/ui/stitch-primitives";
import {
  AcademicStructureMiniVisual,
  BillingLedgerMiniVisual,
  BrandedPortalVisual,
  HeroProductPreview,
  OrganizationShowcaseVisual,
  StudentPortalVisual,
  TeacherWorkspaceVisual,
  type ShowcaseTabId,
} from "@/components/landing/platform-showcases";
import { apiFetch, routePathForAccount } from "@/lib/api-client";

const NAV_LINKS = [
  { href: "#capabilities", label: "Capabilities" },
  { href: "#experience", label: "Product Preview" },
  { href: "#how-it-works", label: "For Schools" },
  { href: "#portal-access", label: "School Portals" },
] as const;

const VALUE_POINTS = [
  {
    title: "Independent Multi-Branch Governance",
    desc: "Operate primary, secondary, and annex campuses under one school group with isolated sessions, terms, and staff permissions per branch.",
  },
  {
    title: "Coordinated Teacher Result Workflows",
    desc: "Configure each branch for Class Teacher or Subject Teacher result entry, with structured review, approval gates, and audit history.",
  },
  {
    title: "Term & Annual Academic Processing",
    desc: "Process continuous assessments, examination scores, combined-term overviews, cumulative annual results, and class promotions consistently.",
  },
  {
    title: "Professional Reports, Portals & Billing",
    desc: "Deliver signed PDF report cards, school-branded login portals on dedicated domains, and transparent per-student, per-term billing records.",
  },
] as const;

const SHOWCASE_TABS: Array<{
  id: ShowcaseTabId;
  label: string;
  eyebrow: string;
  title: string;
  description: string;
  highlights: string[];
}> = [
  {
    id: "org",
    label: "Organization Overview",
    eyebrow: "For Proprietors & Group Directors",
    title: "Oversee every branch, academic calendar, and billing status in one view.",
    description:
      "School owners get clear visibility into active campuses, staff and student counts, pending branch items, and consolidated per-term billing across the organization.",
    highlights: [
      "Separate Primary, Secondary, and Annex campus calendars",
      "Branch attention alerts for setup or pending approvals",
      "Read-only visibility into branch classes, results, and portal domains",
    ],
  },
  {
    id: "teacher",
    label: "Teacher Result Workspace",
    eyebrow: "For Class & Subject Teachers",
    title: "Enter CA and exam scores inline with automatic grading and clean submission.",
    description:
      "Teachers work strictly within their assigned classes or subjects for active sessions—with draft auto-save, component validation, and historical session browsing.",
    highlights: [
      "Supports Class Teacher mode or Subject Teacher mode per branch",
      "Live total, percentage, and grading-band calculation",
      "Submit for Branch Review or Direct Publish depending on branch policy",
    ],
  },
  {
    id: "student",
    label: "Student Academic Portal",
    eyebrow: "For Students & Families",
    title: "Access published term results, cumulative history, and PDF report cards.",
    description:
      "Students sign in securely to their dedicated scope to inspect published subject breakdowns across sessions and download signed A4 PDF report cards.",
    highlights: [
      "Strictly isolated self-access for published records only",
      "Term selection and multi-term cumulative score comparison",
      "Signed, time-limited PDF report card download links",
    ],
  },
  {
    id: "portal",
    label: "School-Branded Portal",
    eyebrow: "White-Labeled Entry Experience",
    title: "Present each school's crest, colors, and portal layout on its own address.",
    description:
      "Every school organization can present a branded login landing page using Split Campus or Compact School Portal presets with strict domain-to-tenant isolation.",
    highlights: [
      "Dynamic school logo, welcome headline, accent color, and contact info",
      "Supports custom school domains and branch-specific custom subdomains",
      "Cross-school sign-in blocking tied to the active portal host",
    ],
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Organization Onboarded",
    detail:
      "Platform administration provisions your school organization, primary owner account, portal branding, and domain routing.",
  },
  {
    step: "02",
    title: "Branches & Policies Configured",
    detail:
      "Each campus branch sets its own academic calendar, grading scale, assessment structure, and preferred result-entry workflow.",
  },
  {
    step: "03",
    title: "Students, Classes & Staff Organized",
    detail:
      "Administrators register students, arrange classes and arms, add offered subjects, and assign Class Teachers or Subject Teachers.",
  },
  {
    step: "04",
    title: "Flexible Result Entry & Review",
    detail:
      "Teachers record CA and exam scores inline—routing through Class Teacher / Branch Head approval or direct branch publish based on policy.",
  },
  {
    step: "05",
    title: "Published Reports & Promotions",
    detail:
      "Verified term and annual results generate official PDF report cards, student portal views, and structured next-session promotions.",
  },
] as const;

export function PlatformLanding({
  initialHostContext,
}: {
  initialHostContext: TenantHostContextDto | null;
}) {
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [isDark, setIsDark] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeShowcase, setActiveShowcase] = useState<ShowcaseTabId>("org");

  const platformName = initialHostContext?.platformName || "BOLXOLVE";
  const configuredBaseDomain = initialHostContext?.platformBaseDomain?.trim() || null;

  useEffect(() => {
    const saved = window.localStorage.getItem("bolxolve_theme");
    const shouldDark =
      saved === "dark" || (!saved && document.documentElement.classList.contains("dark"));
    document.documentElement.classList.toggle("dark", shouldDark);
    setIsDark(shouldDark);

    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then((res) => {
        if (active) setAccount(res.account);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const toggleTheme = () => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    document.documentElement.classList.toggle("dark", nextDark);
    localStorage.setItem("bolxolve_theme", nextDark ? "dark" : "light");
  };

  const authHref = account ? routePathForAccount(account) : "/login";
  const authLabel = account ? "Open Dashboard" : "Sign In";
  const currentShowcase =
    SHOWCASE_TABS.find((t) => t.id === activeShowcase) ?? SHOWCASE_TABS[0]!;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-x-hidden">
      {/* SECTION 1 — NAVIGATION */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 backdrop-blur-sm">
        <div className="max-w-7xl mx-auto h-[64px] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-[var(--radius-sm)] bg-[#08090B] dark:bg-[var(--bg-surface-container)] border border-[var(--border-strong)] flex items-center justify-center shrink-0">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#CDF22B] inline-block" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-sm font-bold leading-none tracking-tight truncate">
                {platformName}
              </span>
              <span className="text-[11px] font-medium text-[var(--text-muted)] mt-0.5 truncate">
                School Operations &amp; Result Platform
              </span>
            </div>
          </Link>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-xs font-semibold text-[var(--text-muted)]"
          >
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
              className="p-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] transition-colors"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Link href={authHref} className="hidden sm:inline-flex">
              <PrimaryButton type="button" className="text-xs px-4 py-2">
                <span>{authLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </PrimaryButton>
            </Link>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileMenuOpen}
              className="md:hidden p-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)]"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-4 space-y-3">
            <nav aria-label="Mobile navigation" className="flex flex-col gap-2 text-sm font-medium">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  {link.label}
                </a>
              ))}
            </nav>
            <Link
              href={authHref}
              onClick={() => setMobileMenuOpen(false)}
              className="block pt-1"
            >
              <PrimaryButton type="button" className="w-full text-xs py-2.5">
                <span>{authLabel}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </PrimaryButton>
            </Link>
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* SECTION 2 — HERO */}
        <section className="relative">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              <div className="lg:col-span-5 space-y-6">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] text-[11px] font-bold uppercase tracking-wider">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Multi-School &amp; Multi-Branch SaaS</span>
                </div>

                <h1 className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-tight leading-[1.12]">
                  One platform for school operations, results, and academic reporting.
                </h1>

                <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
                  Structured for school groups and growing academies. Manage multiple branches,
                  flexible Class &amp; Subject Teacher result workflows, organization-branded portals,
                  and centralized oversight in one unified system.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <a href="#experience">
                    <PrimaryButton type="button" className="px-5 py-2.5 text-sm">
                      <span>Explore the Platform</span>
                      <ArrowRight className="w-4 h-4" />
                    </PrimaryButton>
                  </a>
                  <Link href={authHref}>
                    <SecondaryButton type="button" className="px-5 py-2.5 text-sm">
                      <span>{account ? "Continue to Workspace" : "Sign In to Portal"}</span>
                    </SecondaryButton>
                  </Link>
                </div>

                <div className="pt-4 border-t border-[var(--border-subtle)] grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs text-[var(--text-muted)]">
                  {[
                    "Primary & Secondary Branches",
                    "CA & Exam Result Processing",
                    "Signed PDF Report Cards",
                    "Per-Student, Per-Term Billing",
                  ].map((item) => (
                    <div key={item} className="flex items-center gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-success)] shrink-0" />
                      <span className="font-medium text-[var(--text-secondary)]">{item}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-7">
                <HeroProductPreview platformName={platformName} />
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3 — PLATFORM VALUE PROPOSITION */}
        <section className="border-y border-[var(--border-subtle)] bg-[var(--bg-surface)]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
              <div className="lg:col-span-4 space-y-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Operational Clarity
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
                  Built for real school administration—not disconnected spreadsheets.
                </h2>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  Replace manual result collation, fragmented campus tools, and generic login
                  pages with governed academic workflows from admission to report publication.
                </p>
              </div>

              <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-7">
                {VALUE_POINTS.map((point, idx) => (
                  <div
                    key={point.title}
                    className="space-y-1.5 border-l-2 border-[var(--border-strong)] pl-4"
                  >
                    <span className="text-[11px] font-mono-tabular font-bold text-[var(--text-muted)]">
                      0{idx + 1}
                    </span>
                    <h3 className="text-sm font-bold">{point.title}</h3>
                    <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                      {point.desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4 — CORE CAPABILITIES */}
        <section id="capabilities" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20 space-y-14">
          <div className="max-w-2xl space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Platform Capabilities
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
              Structured across governance, academics, reporting, portals, and billing.
            </h2>
          </div>

          {/* Group 1 & Group 2 — Split Layout with Academic Architecture Visual */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8">
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-8">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <Building2 className="w-4 h-4 text-[var(--text-primary)]" />
                  <span>School Organization &amp; Governance</span>
                </div>
                <ul className="space-y-2 text-xs sm:text-sm text-[var(--text-secondary)]">
                  {[
                    "Multi-organization tenant isolation",
                    "Multiple campus branches per organization",
                    "Independent branch academic calendars",
                    "Organization-level owner oversight",
                    "Scoped role-based access control",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-success)] shrink-0 mt-1" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <Layers className="w-4 h-4 text-[var(--text-primary)]" />
                  <span>Academic Operations</span>
                </div>
                <ul className="space-y-2 text-xs sm:text-sm text-[var(--text-secondary)]">
                  {[
                    "Academic sessions and flexible custom terms",
                    "Classes, class arms, and offered subjects",
                    "Class Teacher & Subject Teacher assignments",
                    "Student admission, progression & academic history",
                    "Branch-specific grading scales & policies",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-success)] shrink-0 mt-1" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="lg:col-span-5">
              <AcademicStructureMiniVisual />
            </div>
          </div>

          {/* Group 3 — Full-Width Featured Results & Reporting Pipeline */}
          <div className="rounded-[var(--radius-lg)] border border-[#1E222B] bg-[#08090B] text-[#FAF8F3] p-6 sm:p-8 lg:p-10 space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              <div className="lg:col-span-5 space-y-3">
                <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-[var(--radius-sm)] bg-[#CDF22B] text-[#08090B] text-[11px] font-bold uppercase tracking-wider">
                  <FileCheck2 className="w-3.5 h-3.5" />
                  <span>Results &amp; Reporting</span>
                </div>
                <h3 className="text-xl sm:text-2xl font-bold tracking-tight">
                  Governed score processing from inline entry to signed PDF report cards.
                </h3>
                <p className="text-xs sm:text-sm text-[#9CA3AF] leading-relaxed">
                  Every branch decides who enters scores, how reviews flow, whether rank positions
                  appear, and how A4 report templates look—while keeping published versions
                  auditable.
                </p>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {[
                  {
                    title: "Class & Subject Teacher Modes",
                    body: "Operate per-class or per-subject result sheets with role-verified entry permissions.",
                  },
                  {
                    title: "CA & Exam Score Structures",
                    body: "Configure 1 CA + Exam, 2 CAs + Exam, or custom components totaling 100.",
                  },
                  {
                    title: "Submission, Review & Publication",
                    body: "Approve, return for correction, reopen safely, or directly publish verified sheets.",
                  },
                  {
                    title: "Term, Cumulative & PDF Output",
                    body: "Generate multi-term overviews, annual finalizations, and signed A4 PDF report cards.",
                  },
                ].map((card) => (
                  <div
                    key={card.title}
                    className="p-4 rounded-[var(--radius-md)] border border-white/10 bg-[#111317] space-y-1.5"
                  >
                    <p className="font-bold text-[#FAF8F3]">{card.title}</p>
                    <p className="text-[#9CA3AF] leading-relaxed">{card.body}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Group 4 & Group 5 — Portals and Billing Side by Side */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <Globe className="w-4 h-4 text-[var(--text-primary)]" />
                  <span>Branded School Portals</span>
                </div>
                <h3 className="text-lg font-bold tracking-tight">
                  Dedicated school identity with host-enforced isolation.
                </h3>
                <ul className="space-y-2 text-xs sm:text-sm text-[var(--text-secondary)]">
                  {[
                    "Dedicated organization landing and sign-in pages",
                    "School crest, portal headline, accent color, and layout presets",
                    "Organization-specific login validation per domain host",
                    "Direct student result access and branch-aware routing",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-success)] shrink-0 mt-1" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 font-mono-tabular font-semibold">
                  <LockKeyhole className="w-3.5 h-3.5 text-[var(--status-success)]" />
                  <span>Split Campus · Compact Portal</span>
                </div>
                <StatusBadge status="ACTIVE">Light &amp; Dark Themes</StatusBadge>
              </div>
            </div>

            <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <Receipt className="w-4 h-4 text-[var(--text-primary)]" />
                  <span>Billing &amp; Financial Oversight</span>
                </div>
                <h3 className="text-lg font-bold tracking-tight">
                  Transparent per-student, per-term billing records.
                </h3>
                <ul className="space-y-2 text-xs sm:text-sm text-[var(--text-secondary)]">
                  {[
                    "Automated per-student charges scoped to active terms",
                    "Consolidated organization billing across all branches",
                    "Payment tracking, verification, and receipt snapshots",
                    "Platform-level pricing rules and organization oversight",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-success)] shrink-0 mt-1" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <BillingLedgerMiniVisual />
            </div>
          </div>
        </section>

        {/* SECTION 5 — PRODUCT EXPERIENCE SHOWCASE */}
        <section
          id="experience"
          className="border-y border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20 space-y-8">
            <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-6">
              <div className="max-w-xl space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Product Experience
                </p>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                  See how each role works inside the platform.
                </h2>
              </div>

              <div
                role="tablist"
                aria-label="Platform workspace previews"
                className="flex flex-wrap gap-2 shrink-0"
              >
                {SHOWCASE_TABS.map((tab) => {
                  const selected = activeShowcase === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveShowcase(tab.id)}
                      className={`px-3 py-2 rounded-[var(--radius-md)] text-xs font-semibold border transition-colors whitespace-nowrap ${
                        selected
                          ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] border-[var(--brand-primary)]"
                          : "bg-[var(--bg-canvas)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-container)]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-4 space-y-4">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)] block">
                  {currentShowcase.eyebrow}
                </span>
                <h3 className="text-xl font-bold tracking-tight leading-snug">
                  {currentShowcase.title}
                </h3>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  {currentShowcase.description}
                </p>
                <ul className="space-y-2 pt-2 text-xs sm:text-sm">
                  {currentShowcase.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[var(--status-success)] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:col-span-8">
                {activeShowcase === "org" && <OrganizationShowcaseVisual />}
                {activeShowcase === "teacher" && <TeacherWorkspaceVisual />}
                {activeShowcase === "student" && <StudentPortalVisual />}
                {activeShowcase === "portal" && <BrandedPortalVisual />}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 6 — HOW THE PLATFORM WORKS */}
        <section id="how-it-works" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20 space-y-10">
          <div className="max-w-2xl space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Workflow Overview
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
              From school onboarding to published academic results.
            </h2>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed">
              Each branch adapts the academic rules, entry mode, and approval path that match how
              your campus already runs.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {WORKFLOW_STEPS.map((item) => (
              <div
                key={item.step}
                className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <span className="inline-flex px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-mono-tabular font-bold">
                    Step {item.step}
                  </span>
                  <h3 className="text-sm font-bold leading-snug">{item.title}</h3>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{item.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* SECTION 7 — SCHOOL PORTAL ACCESS */}
        <section id="portal-access" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-14">
          <div className="rounded-[var(--radius-lg)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-6 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-8 space-y-2.5">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--status-success)]">
                <GraduationCap className="w-4 h-4" />
                <span>School Portal Access</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
                Already part of a school using the platform?
              </h2>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed max-w-2xl">
                Access your school&apos;s dedicated portal URL to sign in with organization branding
                for administrators, teachers, and students
                {configuredBaseDomain
                  ? ` (e.g., yourschool.${configuredBaseDomain} or your school's custom domain)`
                  : " (via your school's custom domain or platform-assigned address)"}
                , or sign in directly through the platform gateway.
              </p>
            </div>

            <div className="lg:col-span-4 flex flex-wrap lg:justify-end gap-3">
              <Link href={authHref}>
                <PrimaryButton type="button" className="px-5 py-2.5 text-sm">
                  <span>{account ? "Open My Dashboard" : "Sign In to Platform"}</span>
                  <ArrowRight className="w-4 h-4" />
                </PrimaryButton>
              </Link>
            </div>
          </div>
        </section>

        {/* SECTION 8 — FINAL CTA */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16 sm:pb-20">
          <div className="rounded-[var(--radius-lg)] border border-[#1E222B] dark:border-[#363A45] bg-[#08090B] dark:bg-[#14171D] text-[#FAF8F3] px-6 py-10 sm:px-10 sm:py-12 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="max-w-2xl space-y-2.5">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#CDF22B]">
                <Users className="w-3.5 h-3.5" />
                <span>{platformName} · Built for Multi-Branch Schools</span>
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Bring your school&apos;s academic operations into one organized platform.
              </h2>
              <p className="text-xs sm:text-sm text-[#9CA3AF] leading-relaxed">
                Manage school governance, academic terms, result verification, PDF report cards,
                branded school portals, and term billing from a single architecture.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <Link href={authHref}>
                <button
                  type="button"
                  className="inline-flex items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[#CDF22B] hover:bg-[#DAF84D] text-[#08090B] font-semibold text-sm px-5 py-2.5 transition-colors cursor-pointer"
                >
                  <span>{account ? "Go to Workspace" : "Sign In to Portal"}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </Link>
              <a
                href="#capabilities"
                className="inline-flex items-center justify-center gap-2 rounded-[var(--radius-md)] border border-white/20 bg-white/5 hover:bg-white/10 text-[#FAF8F3] font-semibold text-sm px-5 py-2.5 transition-colors"
              >
                Explore Capabilities
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* SECTION 9 — FOOTER */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[var(--text-muted)]">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-bold text-[var(--text-primary)]">
              <span className="w-2 h-2 rounded-xs bg-[#CDF22B] border border-[#08090B]/20 inline-block" />
              <span>{platformName}</span>
            </div>
            <p>School Operations &amp; Result Platform · © {new Date().getFullYear()} {platformName}</p>
          </div>

          <div className="flex flex-wrap items-center gap-5 font-medium">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="hover:text-[var(--text-primary)] transition-colors"
              >
                {link.label}
              </a>
            ))}
            <Link
              href={authHref}
              className="font-semibold text-[var(--text-primary)] hover:underline"
            >
              {authLabel}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
