"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import type { AuthAccountDto, TenantHostContextDto } from "@bolxolve/contracts";
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  CreditCard,
  FileCheck2,
  Globe,
  GraduationCap,
  Layers,
  Mail,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  Users,
  X,
} from "lucide-react";
import { ElimstacMark } from "@/components/ui/elimstac-mark";
import {
  HeroProductPreview,
  OrganizationShowcaseVisual,
  StudentPortalVisual,
  TeacherWorkspaceVisual,
  TenantHierarchyCascade,
  type ShowcaseTabId,
} from "@/components/landing/platform-showcases";
import { apiFetch, routePathForAccount } from "@/lib/api-client";

const NAV_LINKS = [
  { href: "#capabilities", label: "Capabilities" },
  { href: "#architecture", label: "How it works" },
  { href: "#pricing", label: "Pricing" },
  { href: "#contact", label: "Contact Us" },
] as const;

const CAPABILITY_MATRIX = [
  {
    index: "01",
    icon: Building2,
    title: "Many campuses, one group",
    description:
      "Run primary, secondary, and annex schools under one organization without duplicating setup or mixing records.",
  },
  {
    index: "02",
    icon: Users,
    title: "Class & Subject teacher modes",
    description:
      "Let each branch choose Class Teacher collation or Subject Teacher entry with live draft saving and grade computation.",
  },
  {
    index: "03",
    icon: ShieldCheck,
    title: "Governed review & approvals",
    description:
      "Teachers submit score sheets into branch review with structured return/approve workflows before publication.",
  },
  {
    index: "04",
    icon: FileCheck2,
    title: "Term, cumulative & PDF reports",
    description:
      "Combine CA and exam weights per term, calculate multi-term averages, and issue signed A4 PDF report cards.",
  },
  {
    index: "05",
    icon: Globe,
    title: "Branded school portals",
    description:
      "Serve each organization on its own custom domain or platform subdomain with tailored branding and host isolation.",
  },
  {
    index: "06",
    icon: CreditCard,
    title: "Per-term billing oversight",
    description:
      "Track per-student, per-term enrollment billing, credits, and payment receipts transparently across all branches.",
  },
] as const;

const ONBOARDING_STEPS = [
  {
    step: "1",
    icon: Building2,
    title: "Provision your organization",
    description:
      "Onboard your school group, establish brand identity and accent styling, and configure your portal domain.",
  },
  {
    step: "2",
    icon: Layers,
    title: "Configure each campus branch",
    description:
      "Set up sessions, terms, grading scales, classes, arms, and Class or Subject Teacher workflows per branch.",
  },
  {
    step: "3",
    icon: GraduationCap,
    title: "Publish results & reports",
    description:
      "Teachers upload CA and exam scores, branch admins review and approve, and students access signed PDF reports.",
  },
] as const;

const SHOWCASE_TABS: Array<{
  id: ShowcaseTabId;
  badge: string;
  label: string;
  heading: string;
  description: string;
}> = [
  {
    id: "org",
    badge: "OWNER",
    label: "Organization Owner",
    heading: "Consolidated visibility across every campus.",
    description:
      "Inspect branch academic readiness, manage organization branding, and monitor per-term billing from one place.",
  },
  {
    id: "teacher",
    badge: "TEACHER",
    label: "Teacher Workspace",
    heading: "Fast score entry with live grade calculation.",
    description:
      "Enter continuous assessment and examination scores against branch assessment weights with automatic draft saving.",
  },
  {
    id: "student",
    badge: "STUDENT",
    label: "Student Portal",
    heading: "Published results and signed report cards.",
    description:
      "Review officially released term scores, compare cumulative averages across terms, and download A4 PDF report cards.",
  },
];

function Reveal({
  children,
  className = "",
  delayMs = 0,
}: {
  children: ReactNode;
  className?: string;
  delayMs?: number;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (
      typeof window === "undefined" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
      typeof IntersectionObserver === "undefined"
    ) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.08, rootMargin: "0px 0px -24px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={delayMs ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0 ${
        visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function PlatformLanding({
  initialHostContext,
}: {
  initialHostContext: TenantHostContextDto | null;
}) {
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [isDark, setIsDark] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeShowcase, setActiveShowcase] = useState<ShowcaseTabId>("org");

  const platformName = initialHostContext?.platformName || "Elimstac";
  const configuredBaseDomain = initialHostContext?.platformBaseDomain?.trim() || null;
  const supportEmail = initialHostContext?.contactEmail?.trim() || null;
  const standardPriceMinor = initialHostContext?.standardPriceMinor ?? null;
  const standardCurrency = initialHostContext?.standardCurrencyCode || "NGN";
  const [copiedEmail, setCopiedEmail] = useState(false);

  const formattedStandardPrice =
    standardPriceMinor !== null && standardPriceMinor > 0
      ? (() => {
          const major = standardPriceMinor / 100;
          try {
            return new Intl.NumberFormat("en-NG", {
              style: "currency",
              currency: standardCurrency,
              maximumFractionDigits: Number.isInteger(major) ? 0 : 2,
            }).format(major);
          } catch {
            return `${standardCurrency} ${major.toLocaleString()}`;
          }
        })()
      : null;

  useEffect(() => {
    const saved = window.localStorage.getItem("bolxolve_theme");
    const shouldDark =
      saved === "dark" || (!saved && document.documentElement.classList.contains("dark"));
    document.documentElement.classList.toggle("dark", shouldDark);
    setIsDark(shouldDark);

    const onScroll = () => {
      setScrolled(window.scrollY > 12);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then((res) => {
        if (active) setAccount(res.account);
      })
      .catch(() => {});
    return () => {
      active = false;
      window.removeEventListener("scroll", onScroll);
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
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] overflow-x-clip">
      {/* SECTION 1 — STICKY FROSTED NAVIGATION */}
      <header
        className={`sticky top-0 z-30 border-b transition-all duration-200 ${
          scrolled
            ? "border-[var(--border-subtle)] bg-[var(--bg-canvas)]/92 backdrop-blur-md shadow-[0_8px_28px_-14px_rgba(8,9,11,0.16)] dark:shadow-[0_8px_28px_-14px_rgba(0,0,0,0.65)]"
            : "border-[var(--border-subtle)]/70 bg-[var(--bg-canvas)]/80 backdrop-blur-sm"
        }`}
      >
        <div className="max-w-7xl mx-auto h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-3 min-w-0 group">
            <ElimstacMark className="w-9 h-10 shrink-0 transition-transform duration-200 group-hover:scale-105" />
            <span className="text-xl font-bold tracking-[-0.02em] truncate">{platformName}</span>
          </Link>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-8 text-[13px] font-medium text-[var(--text-muted)]"
          >
            {NAV_LINKS.map((link) => (
              <a
                key={link.label}
                href={link.href}
                className="relative py-1 hover:text-[var(--text-primary)] transition-colors whitespace-nowrap after:absolute after:inset-x-0 after:-bottom-0.5 after:h-0.5 after:scale-x-0 hover:after:scale-x-100 after:bg-[#08090B] dark:after:bg-[#CDF22B] after:transition-transform after:duration-200 after:origin-left"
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
              className="w-9 h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] flex items-center justify-center transition-all duration-150 active:scale-95 cursor-pointer"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <Link
              href={authHref}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg bg-[#CDF22B] hover:bg-[#DAF84D] text-[#08090B] font-semibold text-[13px] px-4 py-2 shadow-xs transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 whitespace-nowrap"
            >
              <span>{authLabel}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
              aria-expanded={mobileMenuOpen}
              className="md:hidden w-9 h-9 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] flex items-center justify-center transition-colors"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-4 space-y-3 animate-panel-swap">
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
              className="flex items-center justify-center gap-1.5 w-full rounded-lg bg-[#CDF22B] hover:bg-[#DAF84D] text-[#08090B] font-semibold text-xs py-2.5"
            >
              <span>{authLabel}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}
      </header>

      <main className="flex-1">
        {/* SECTION 2 — ARCHITECTURAL HERO */}
        <section className="relative bg-arch-grid border-b border-[var(--border-subtle)]">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 lg:py-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
              <div className="lg:col-span-6 space-y-7 animate-landing-enter">
                <p className="text-[11px] font-mono-tabular font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                  School Operations &amp; Result Platform
                </p>

                <h1 className="text-4xl sm:text-5xl lg:text-[62px] font-bold tracking-[-0.035em] leading-[1.03]">
                  Run every campus from{" "}
                  <span className="whitespace-nowrap bg-[linear-gradient(transparent_68%,rgba(205,242,43,0.75)_68%)] dark:bg-none dark:text-[#CDF22B]">
                    one platform.
                  </span>
                </h1>

                <p className="text-base sm:text-[17px] text-[var(--text-muted)] leading-relaxed max-w-[520px]">
                  {platformName} brings multi-branch governance, teacher result workflows,
                  signed report cards, and branded school portals into one clean operating system.
                </p>

                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href={authHref}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#CDF22B] hover:bg-[#DAF84D] text-[#08090B] font-semibold text-sm px-6 py-3 shadow-[0_8px_24px_-8px_rgba(205,242,43,0.6)] transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0"
                  >
                    <span>{account ? "Open Dashboard" : "Sign In to Portal"}</span>
                    <ChevronRight className="w-4 h-4" />
                  </Link>

                  <a
                    href="#architecture"
                    className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] text-[var(--text-primary)] font-semibold text-sm px-6 py-3 transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0"
                  >
                    See how it works
                  </a>
                </div>

                {/* Skolora-style crisp mono spec strip */}
                <div className="pt-6 border-t border-[var(--border-subtle)] grid grid-cols-3 divide-x divide-[var(--border-subtle)] max-w-md">
                  <div className="pr-4">
                    <p className="text-xl sm:text-2xl font-bold font-mono-tabular tracking-tight">
                      1 : &infin;
                    </p>
                    <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)] mt-1">
                      Branches Per Org
                    </p>
                  </div>
                  <div className="px-4">
                    <p className="text-xl sm:text-2xl font-bold font-mono-tabular tracking-tight">
                      2 Modes
                    </p>
                    <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)] mt-1">
                      Class &amp; Subject Flow
                    </p>
                  </div>
                  <div className="pl-4">
                    <p className="text-xl sm:text-2xl font-bold font-mono-tabular tracking-tight">
                      Signed
                    </p>
                    <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)] mt-1">
                      A4 PDF Reports
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-success)] shrink-0" />
                    Host-isolated school portals
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--status-success)] shrink-0" />
                    Term &amp; cumulative averages
                  </span>
                </div>
              </div>

              <div className="lg:col-span-6 animate-landing-enter [animation-delay:110ms]">
                <HeroProductPreview platformName={platformName} />
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3 — UNIFIED CAPABILITIES MATRIX (Seamless divided surface) */}
        <section id="capabilities" className="scroll-mt-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 sm:py-28 space-y-12">
          <Reveal className="max-w-2xl space-y-3">
            <p className="text-[11px] font-mono-tabular font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Why {platformName}
            </p>
            <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] leading-[1.08]">
              Everything a school group needs, unified cleanly
            </h2>
            <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
              Replace scattered spreadsheets, ad-hoc score collation, and disconnected campus
              setups with structured academic workflows.
            </p>
          </Reveal>

          <Reveal delayMs={60}>
            <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--border-subtle)] gap-px shadow-sm overflow-hidden grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3">
              {CAPABILITY_MATRIX.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.index}
                    className="group bg-[var(--bg-surface)] hover:bg-[var(--bg-canvas)]/55 transition-colors duration-200 p-7 sm:p-8 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="w-10 h-10 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] group-hover:border-[var(--border-strong)] transition-colors flex items-center justify-center text-[var(--text-primary)]">
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="text-xl font-bold font-mono-tabular text-[var(--border-strong)] group-hover:text-[var(--text-muted)] transition-colors select-none">
                        {item.index}
                      </span>
                    </div>

                    <div className="space-y-2">
                      <h3 className="text-base font-bold tracking-tight">{item.title}</h3>
                      <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                        {item.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </Reveal>
        </section>

        {/* SECTION 4 — ONE ORGANIZATION, MANY CAMPUSES + 3-STEP FLOW */}
        <section
          id="architecture"
          className="scroll-mt-20 border-y border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 sm:py-28 space-y-24">
            {/* Sub-band A: Staggered Hierarchy Cascade */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
              <div className="lg:col-span-5 space-y-6">
                <p className="text-[11px] font-mono-tabular font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                  One Group, Every Campus
                </p>
                <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] leading-[1.06]">
                  One organization,{" "}
                  <span className="bg-[linear-gradient(transparent_68%,rgba(205,242,43,0.75)_68%)] dark:bg-none dark:text-[#CDF22B]">
                    many branches.
                  </span>
                </h2>
                <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
                  School proprietors oversee group branding and billing from one dashboard, while
                  each branch manages its own sessions, grading standards, and teachers.
                </p>

                <ul className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)] text-xs sm:text-sm">
                  {[
                    "Organization owners manage branding and branch oversight",
                    "Branches run independent calendars and teacher workflows",
                    "Host-scoped portals isolate every organization cleanly",
                  ].map((line) => (
                    <li key={line} className="py-3 flex items-center gap-3 text-[var(--text-secondary)]">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#08090B] dark:bg-[#CDF22B] shrink-0" />
                      <span>{line}</span>
                    </li>
                  ))}
                </ul>

                <a
                  href="#preview"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-container)] px-4 py-2 text-xs font-semibold transition-colors"
                >
                  <span>Explore role workspaces</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="lg:col-span-7">
                <TenantHierarchyCascade platformName={platformName} />
              </div>
            </div>

            {/* Sub-band B: Numbered Editorial Onboarding */}
            <div className="space-y-8">
              <h2 className="text-3xl sm:text-4xl font-bold tracking-[-0.03em]">
                Structured onboarding in three steps
              </h2>

              <div className="divide-y divide-[var(--border-subtle)] border-y border-[var(--border-subtle)]">
                {ONBOARDING_STEPS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <div
                      key={item.step}
                      className="py-7 sm:py-8 grid grid-cols-1 sm:grid-cols-12 gap-4 sm:gap-6 items-center"
                    >
                      <div className="sm:col-span-3 flex items-center gap-6">
                        <span className="text-4xl sm:text-5xl font-light font-mono-tabular text-[#08090B] dark:text-[#CDF22B]">
                          {item.step}
                        </span>
                        <div className="w-11 h-11 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5 text-[var(--text-primary)]" />
                        </div>
                      </div>
                      <div className="sm:col-span-9 space-y-1">
                        <h3 className="text-lg sm:text-xl font-bold tracking-tight">
                          {item.title}
                        </h3>
                        <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed max-w-2xl">
                          {item.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 5 — ROLE WORKSPACE PREVIEW */}
        <section id="preview" className="scroll-mt-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 sm:py-28 space-y-10">
          <Reveal className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
            <div className="max-w-xl space-y-2.5">
              <p className="text-[11px] font-mono-tabular font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Built For Every Role
              </p>
              <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] leading-[1.08]">
                Everyone gets their own workspace
              </h2>
            </div>

            <div
              role="tablist"
              aria-label="Platform product previews"
              className="inline-flex flex-wrap gap-2 p-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] self-start"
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
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      selected
                        ? "bg-[#CDF22B] text-[#08090B] shadow-xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-canvas)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </Reveal>

          <Reveal delayMs={60}>
            <div key={activeShowcase} className="space-y-6 animate-panel-swap">
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 pb-2">
                <div className="flex items-center gap-3">
                  <span className="text-[10px] font-mono-tabular font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[var(--text-muted)]">
                    {currentShowcase.badge}
                  </span>
                  <h3 className="text-lg sm:text-xl font-bold tracking-tight">
                    {currentShowcase.heading}
                  </h3>
                </div>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] max-w-xl">
                  {currentShowcase.description}
                </p>
              </div>

              {activeShowcase === "org" && <OrganizationShowcaseVisual />}
              {activeShowcase === "teacher" && <TeacherWorkspaceVisual />}
              {activeShowcase === "student" && <StudentPortalVisual />}
            </div>
          </Reveal>
        </section>

        {/* SECTION 6 — TRANSPARENT PER-TERM PRICING */}
        <section
          id="pricing"
          className="scroll-mt-20 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 sm:py-28 space-y-12">
            <Reveal className="max-w-2xl space-y-3">
              <p className="text-[11px] font-mono-tabular font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                Pricing
              </p>
              <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] leading-[1.08]">
                Simple per-student, per-term billing
              </h2>
              <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
                No per-teacher seat fees or hidden setup charges. Schools are billed transparently
                based on enrolled students per active term.
              </p>
            </Reveal>

            <Reveal delayMs={70}>
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--border-subtle)] gap-px shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-2">
              {/* Standard School Plan */}
              <div className="bg-[var(--bg-surface)] p-7 sm:p-10 flex flex-col justify-between gap-8">
                <div className="space-y-6">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] font-mono-tabular font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                      Standard Campus
                    </span>
                    <span className="px-2.5 py-0.5 rounded-md bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] text-[10px] font-mono-tabular font-bold uppercase tracking-wider">
                      Per-Term
                    </span>
                  </div>

                  <div>
                    <div className="flex items-baseline gap-2 flex-wrap">
                      <span className="text-3xl sm:text-4xl font-bold font-mono-tabular tracking-tight">
                        {formattedStandardPrice ?? "Per Active Student"}
                      </span>
                      {formattedStandardPrice && (
                        <span className="text-xs sm:text-sm text-[var(--text-muted)] font-medium">
                          / active student · per term
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-2 leading-relaxed">
                      Full academic workflow and portal access for independent schools or individual
                      campuses.
                    </p>
                  </div>

                  <ul className="space-y-3 pt-4 border-t border-[var(--border-subtle)] text-xs sm:text-sm text-[var(--text-secondary)]">
                    {[
                      "Unlimited teachers, classes, arms & subjects",
                      "Class Teacher & Subject Teacher entry workflows",
                      "Branch review, approvals & signed A4 PDF reports",
                      "Organization-branded portal & student record history",
                    ].map((feature) => (
                      <li key={feature} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-[var(--status-success)] shrink-0 mt-0.5" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <a
                  href="#contact"
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#CDF22B] hover:bg-[#DAF84D] text-[#08090B] font-semibold text-sm px-5 py-3 transition-colors w-full sm:w-auto self-start"
                >
                  <span>Contact Us to Get Started</span>
                  <ArrowRight className="w-4 h-4" />
                </a>
              </div>

              {/* Multi-Campus / Group Plan */}
              <div className="bg-[var(--bg-canvas)]/55 p-7 sm:p-10 flex flex-col justify-between gap-8">
                <div className="space-y-6">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] font-mono-tabular font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">
                      Multi-Branch &amp; Custom
                    </span>
                    <span className="px-2.5 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[10px] font-mono-tabular font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      School Groups
                    </span>
                  </div>

                  <div>
                    <p className="text-3xl sm:text-4xl font-bold tracking-tight">
                      Custom Group Rate
                    </p>
                    <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-2 leading-relaxed">
                      Negotiated per-student agreements and consolidated billing across Primary,
                      Secondary, and Annex campuses.
                    </p>
                  </div>

                  <ul className="space-y-3 pt-4 border-t border-[var(--border-subtle)] text-xs sm:text-sm text-[var(--text-secondary)]">
                    {[
                      "Volume discounts or custom organization pricing",
                      "Consolidated group invoices, credits & payment ledger",
                      "Dedicated branch custom domains & subdomain routing",
                      "Guided organization & branch configuration support",
                    ].map((feature) => (
                      <li key={feature} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-[var(--status-success)] shrink-0 mt-0.5" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <a
                  href="#contact"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] text-[var(--text-primary)] font-semibold text-sm px-5 py-3 transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 w-full sm:w-auto self-start"
                >
                  <span>Request Group Pricing</span>
                  <ChevronRight className="w-4 h-4" />
                </a>
              </div>
            </div>
            </Reveal>
          </div>
        </section>

        {/* CLOSING HIGH-CONTRAST CONTACT US & ONBOARDING BANNER */}
        <section id="contact" className="scroll-mt-20 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 sm:pt-20 pb-20 sm:pb-28">
          <Reveal>
          <div className="relative overflow-hidden rounded-3xl border border-[#1E222B] dark:border-[#363A45] bg-[#08090B] dark:bg-[#111317] text-[#FAF8F3] px-6 py-12 sm:px-14 sm:py-16">
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-dot-matrix opacity-45" />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-24 w-96 h-96 rounded-full bg-[#CDF22B]/15 blur-3xl"
            />

            <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              <div className="lg:col-span-7 space-y-6">
                <p className="text-[11px] font-mono-tabular font-semibold uppercase tracking-[0.16em] text-[#CDF22B]">
                  Contact Us
                </p>

                <h2 className="text-3xl sm:text-5xl font-bold tracking-[-0.03em] leading-[1.06]">
                  Ready to onboard your school?
                </h2>

                <p className="text-sm sm:text-base text-[#B3B8C2] leading-relaxed max-w-xl">
                  Reach out to our team to provision your organization, configure branch workflows,
                  or set up your school&apos;s dedicated custom domain
                  {configuredBaseDomain
                    ? ` (or yourschool.${configuredBaseDomain})`
                    : ""}
                  .
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {supportEmail ? (
                    <a
                      href={`mailto:${supportEmail}?subject=${encodeURIComponent(`${platformName} School Onboarding Inquiry`)}`}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#CDF22B] hover:bg-[#DAF84D] text-[#08090B] font-semibold text-sm px-6 py-3 transition-colors"
                    >
                      <Mail className="w-4 h-4" />
                      <span>Contact Our Team</span>
                    </a>
                  ) : (
                    <Link
                      href={authHref}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#CDF22B] hover:bg-[#DAF84D] text-[#08090B] font-semibold text-sm px-6 py-3 transition-colors"
                    >
                      <span>{account ? "Open Dashboard" : "Sign In to Platform"}</span>
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  )}

                  {supportEmail && (
                    <Link
                      href={authHref}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/5 hover:bg-white/10 text-[#FAF8F3] font-semibold text-sm px-6 py-3 transition-colors"
                    >
                      <span>{account ? "Open Dashboard" : "Sign In to Portal"}</span>
                      <ArrowRight className="w-4 h-4" />
                    </Link>
                  )}
                </div>
              </div>

              {/* Structured Contact Details Panel */}
              <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-white/[0.04] divide-y divide-white/10 text-xs sm:text-sm">
                <div className="p-5 flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#CDF22B]">
                      Onboarding &amp; Support Email
                    </p>
                    <p className="font-semibold text-[#FAF8F3] truncate">
                      {supportEmail ?? "Configured via Platform Administration"}
                    </p>
                  </div>
                  {supportEmail && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(supportEmail).then(() => {
                          setCopiedEmail(true);
                          setTimeout(() => setCopiedEmail(false), 2000);
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-[11px] font-medium text-[#FAF8F3] shrink-0 cursor-pointer"
                    >
                      {copiedEmail ? (
                        <>
                          <Check className="w-3 h-3 text-[#CDF22B]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                <div className="p-5 space-y-1">
                  <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#9CA3AF]">
                    What To Share
                  </p>
                  <p className="text-xs text-[#B3B8C2] leading-relaxed">
                    School or organization name, number of branches, and preferred portal domain.
                  </p>
                </div>

                <div className="p-5 space-y-1">
                  <p className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#9CA3AF]">
                    Existing Schools
                  </p>
                  <p className="text-xs text-[#B3B8C2] leading-relaxed">
                    Staff, teachers, and students can sign in directly through your school&apos;s
                    branded domain or via{" "}
                    <Link href={authHref} className="text-[#CDF22B] hover:underline font-semibold">
                      {authLabel}
                    </Link>
                    .
                  </p>
                </div>
              </div>
            </div>
          </div>
          </Reveal>
        </section>
      </main>

      {/* CLEAN MULTI-COLUMN FOOTER */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 md:grid-cols-12 gap-8 text-xs text-[var(--text-muted)]">
          <div className="md:col-span-5 space-y-3">
            <div className="flex items-center gap-3 text-[var(--text-primary)] font-bold text-lg tracking-[-0.02em]">
              <ElimstacMark className="w-8 h-9 shrink-0" />
              <span>{platformName}</span>
            </div>
            <p className="max-w-sm leading-relaxed">
              Multi-tenant school operations and result management platform built for school groups,
              teachers, and dedicated campus portals.
            </p>
            <p>
              © {new Date().getFullYear()} {platformName} · School Operations &amp; Result Platform
            </p>
          </div>

          <div className="md:col-span-7 grid grid-cols-2 sm:grid-cols-3 gap-6">
            <div className="space-y-2.5">
              <p className="text-[11px] font-mono-tabular font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                Platform
              </p>
              <div className="flex flex-col gap-2">
                <a href="#capabilities" className="hover:text-[var(--text-primary)] transition-colors">
                  Capabilities
                </a>
                <a href="#architecture" className="hover:text-[var(--text-primary)] transition-colors">
                  How it works
                </a>
                <a href="#pricing" className="hover:text-[var(--text-primary)] transition-colors">
                  Pricing
                </a>
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="text-[11px] font-mono-tabular font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                Workspaces
              </p>
              <div className="flex flex-col gap-2">
                <a
                  href="#preview"
                  onClick={() => setActiveShowcase("org")}
                  className="hover:text-[var(--text-primary)] transition-colors"
                >
                  Organization Owner
                </a>
                <a
                  href="#preview"
                  onClick={() => setActiveShowcase("teacher")}
                  className="hover:text-[var(--text-primary)] transition-colors"
                >
                  Teacher Workspace
                </a>
                <a
                  href="#preview"
                  onClick={() => setActiveShowcase("student")}
                  className="hover:text-[var(--text-primary)] transition-colors"
                >
                  Student Portal
                </a>
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="text-[11px] font-mono-tabular font-semibold uppercase tracking-wider text-[var(--text-primary)]">
                Get Started
              </p>
              <div className="flex flex-col gap-2">
                <a href="#contact" className="hover:text-[var(--text-primary)] transition-colors">
                  Contact Us
                </a>
                <Link
                  href={authHref}
                  className="font-semibold text-[var(--text-primary)] hover:underline"
                >
                  {authLabel}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
