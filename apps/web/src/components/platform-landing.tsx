"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { AuthAccountDto, TenantHostContextDto } from "@bolxolve/contracts";
import { ArrowRight, CheckCircle2, Menu, Moon, ShieldCheck, Sun, X } from "lucide-react";
import { PrimaryButton, SecondaryButton } from "@/components/ui/stitch-primitives";
import {
  HeroProductPreview,
  OrganizationShowcaseVisual,
  StudentPortalVisual,
  TeacherWorkspaceVisual,
  type ShowcaseTabId,
} from "@/components/landing/platform-showcases";
import { apiFetch, routePathForAccount } from "@/lib/api-client";

const NAV_LINKS = [
  { href: "#capabilities", label: "Capabilities" },
  { href: "#preview", label: "Product Preview" },
  { href: "#for-schools", label: "For Schools" },
  { href: "#for-schools", label: "School Portals" },
] as const;

const CAPABILITY_GROUPS = [
  {
    number: "01",
    title: "School Operations",
    summary: "Structured control across every campus without duplicating setup.",
    items: [
      "Organization and multi-branch management",
      "Independent branch academic sessions and terms",
      "Classes, arms, subjects, staff, and student records",
    ],
  },
  {
    number: "02",
    title: "Academic Results",
    summary: "Consistent assessment processing built for primary and secondary teams.",
    items: [
      "Class Teacher and Subject Teacher entry modes",
      "Governed submission, review, approval, and publication",
      "Term results, cumulative averages, and annual finalization",
      "Student academic history and signed PDF report cards",
    ],
  },
  {
    number: "03",
    title: "School Portals & Oversight",
    summary: "Dedicated school experiences paired with group-wide visibility.",
    items: [
      "Organization-branded login portals and custom domains",
      "Scoped student access to published academic records",
      "Centralized organization owner oversight across branches",
      "Per-student, per-term billing records and receipts",
    ],
  },
] as const;

const SHOWCASE_TABS: Array<{
  id: ShowcaseTabId;
  label: string;
  heading: string;
  description: string;
  points: string[];
}> = [
  {
    id: "org",
    label: "Organization & Branch Management",
    heading: "Manage multiple campuses under one school group.",
    description:
      "School owners oversee branch readiness, active academic calendars, and consolidated per-term billing without interfering with day-to-day branch administration.",
    points: [
      "Primary, Secondary, and Annex branches with independent calendars",
      "Branded school portals with host-enforced tenant access",
      "Transparent per-student billing ledgers and invoices",
    ],
  },
  {
    id: "teacher",
    label: "Teacher Result Workspace",
    heading: "Fast inline score entry with built-in grading and review.",
    description:
      "Teachers work inside assigned classes or subjects for the active term—entering CA and exam scores with automatic percentage calculation and draft saving.",
    points: [
      "Supports Class Teacher or Subject Teacher workflow per branch",
      "Component validation against configurable assessment standards",
      "Routes smoothly through branch review or direct publish",
    ],
  },
  {
    id: "student",
    label: "Student Portal & Report Cards",
    heading: "Clean published results and official PDF report documents.",
    description:
      "Students log into their scoped portal to review published term results, compare cumulative terms across sessions, and download signed A4 PDF report cards.",
    points: [
      "Displays only officially published academic records",
      "Supports single-term and multi-term cumulative comparison",
      "Signed, time-limited PDF downloads with school signatories",
    ],
  },
];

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
        <div className="max-w-7xl mx-auto h-[68px] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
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
            className="hidden md:flex items-center gap-7 text-xs font-semibold text-[var(--text-muted)]"
          >
            {NAV_LINKS.map((link) => (
              <a
                key={link.label}
                href={link.href}
                className="hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2.5">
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
                  key={link.label}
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
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 lg:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
            <div className="lg:col-span-5 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] text-[11px] font-bold uppercase tracking-wider">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Multi-School &amp; Multi-Branch SaaS</span>
              </div>

              <h1 className="text-3xl sm:text-4xl lg:text-[44px] font-bold tracking-tight leading-[1.12]">
                One platform for school operations, results, and academic reporting.
              </h1>

              <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
                Built for school groups and growing academies. Manage independent branches, governed
                teacher result workflows, and dedicated school portals from one unified system.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <a href="#preview">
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

              <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap gap-x-6 gap-y-2 text-xs text-[var(--text-secondary)] font-medium">
                {[
                  "Multi-Branch Governance",
                  "Term & Annual Results",
                  "Branded School Portals",
                ].map((point) => (
                  <span key={point} className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-success)] shrink-0" />
                    <span>{point}</span>
                  </span>
                ))}
              </div>
            </div>

            <div className="lg:col-span-7">
              <HeroProductPreview platformName={platformName} />
            </div>
          </div>
        </section>

        {/* SECTION 3 — CORE VALUE / WHY THE PLATFORM (Editorial Layout, Zero Card Boxes) */}
        <section
          id="capabilities"
          className="border-y border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24 space-y-12 sm:space-y-14">
            <div className="max-w-2xl space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Why Schools Use {platformName}
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
                Structured academic operations without disconnected spreadsheets.
              </h2>
              <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
                Replace manual score collation and fragmented campus tools with governed workflows
                across every school branch, staff role, and student record.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-10 lg:gap-12">
              {CAPABILITY_GROUPS.map((group) => (
                <div
                  key={group.number}
                  className="pt-6 border-t-2 border-[var(--border-strong)] space-y-4"
                >
                  <div className="space-y-1.5">
                    <span className="text-xs font-mono-tabular font-bold text-[var(--text-muted)]">
                      {group.number}
                    </span>
                    <h3 className="text-lg font-bold tracking-tight">{group.title}</h3>
                    <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                      {group.summary}
                    </p>
                  </div>

                  <ul className="space-y-2.5 text-sm text-[var(--text-secondary)]">
                    {group.items.map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-[var(--status-success)] shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* SECTION 4 — PRODUCT SHOWCASE */}
        <section
          id="preview"
          className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24 space-y-10"
        >
          <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-6">
            <div className="max-w-xl space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Product Preview
              </p>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Designed around how schools actually work.
              </h2>
            </div>

            <div
              role="tablist"
              aria-label="Platform product previews"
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
                    className={`px-3.5 py-2 rounded-[var(--radius-md)] text-xs font-semibold border transition-colors whitespace-nowrap ${
                      selected
                        ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] border-[var(--brand-primary)]"
                        : "bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-container)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
            <div className="lg:col-span-4 space-y-5 lg:pt-2">
              <h3 className="text-xl font-bold tracking-tight leading-snug">
                {currentShowcase.heading}
              </h3>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                {currentShowcase.description}
              </p>
              <ul className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)] text-xs sm:text-sm text-[var(--text-secondary)]">
                {currentShowcase.points.map((point) => (
                  <li key={point} className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[var(--status-success)] shrink-0 mt-0.5" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-8">
              {activeShowcase === "org" && <OrganizationShowcaseVisual />}
              {activeShowcase === "teacher" && <TeacherWorkspaceVisual />}
              {activeShowcase === "student" && <StudentPortalVisual />}
            </div>
          </div>
        </section>

        {/* SECTION 5 — FOR SCHOOLS / PORTAL ACCESS / FINAL CTA */}
        <section id="for-schools" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16 sm:pb-24">
          <div className="rounded-[var(--radius-lg)] border border-[#1E222B] dark:border-[#363A45] bg-[#08090B] dark:bg-[#14171D] text-[#FAF8F3] px-6 py-10 sm:px-10 sm:py-12 space-y-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-3">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#CDF22B] block">
                  For School Groups &amp; Dedicated Portals
                </span>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight">
                  Bring your school&apos;s operations and portal access into one organized system.
                </h2>
                <p className="text-sm text-[#B3B8C2] leading-relaxed max-w-2xl">
                  Onboard your organization, configure each campus branch with its own terms and
                  workflow rules, and give staff, teachers, and students clean access through your
                  dedicated school portal
                  {configuredBaseDomain
                    ? ` (such as yourschool.${configuredBaseDomain} or your custom school domain)`
                    : " (via your school's custom domain or platform login)"}
                  .
                </p>
              </div>

              <div className="lg:col-span-5 flex flex-wrap lg:justify-end gap-3">
                <Link href={authHref}>
                  <button
                    type="button"
                    className="inline-flex items-center justify-center gap-2 rounded-[var(--radius-md)] bg-[#CDF22B] hover:bg-[#DAF84D] text-[#08090B] font-semibold text-sm px-5 py-2.5 transition-colors cursor-pointer"
                  >
                    <span>{account ? "Access School Portal" : "Sign In"}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </Link>
                <a
                  href="#preview"
                  className="inline-flex items-center justify-center gap-2 rounded-[var(--radius-md)] border border-white/20 bg-white/5 hover:bg-white/10 text-[#FAF8F3] font-semibold text-sm px-5 py-2.5 transition-colors"
                >
                  Explore the Platform
                </a>
              </div>
            </div>

            <div className="pt-6 border-t border-white/10 grid grid-cols-1 sm:grid-cols-3 gap-6 text-xs text-[#B3B8C2]">
              <div>
                <span className="font-mono-tabular font-bold text-[#CDF22B]">01 · Onboard</span>
                <p className="mt-1">
                  Provision your school organization, primary owner, and portal identity.
                </p>
              </div>
              <div>
                <span className="font-mono-tabular font-bold text-[#CDF22B]">02 · Configure</span>
                <p className="mt-1">
                  Set branch sessions, classes, grading scales, and teacher workflows.
                </p>
              </div>
              <div>
                <span className="font-mono-tabular font-bold text-[#CDF22B]">03 · Publish</span>
                <p className="mt-1">
                  Review scores, release official PDF report cards, and manage promotions.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[var(--text-muted)]">
          <div className="space-y-1">
            <div className="flex items-center gap-2 font-bold text-[var(--text-primary)]">
              <span className="w-2 h-2 rounded-xs bg-[#CDF22B] border border-[#08090B]/20 inline-block" />
              <span>{platformName}</span>
            </div>
            <p>
              School Operations &amp; Result Platform · © {new Date().getFullYear()} {platformName}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-6 font-medium">
            <a href="#capabilities" className="hover:text-[var(--text-primary)] transition-colors">
              Capabilities
            </a>
            <a href="#preview" className="hover:text-[var(--text-primary)] transition-colors">
              Product Preview
            </a>
            <a href="#for-schools" className="hover:text-[var(--text-primary)] transition-colors">
              For Schools
            </a>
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
