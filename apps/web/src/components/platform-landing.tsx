"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { AuthAccountDto, TenantHostContextDto } from "@bolxolve/contracts";
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  FileSpreadsheet,
  Globe,
  Layers,
  Moon,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { PrimaryButton, SecondaryButton } from "@/components/ui/stitch-primitives";
import { apiFetch, routePathForAccount } from "@/lib/api-client";

export function PlatformLanding({
  initialHostContext,
}: {
  initialHostContext: TenantHostContextDto | null;
}) {
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [isDark, setIsDark] = useState(false);

  const platformName = initialHostContext?.platformName || "BOLXOLVE";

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

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="sticky top-0 z-30 h-[60px] border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 sm:px-8 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0">
            <span className="w-2.5 h-2.5 rounded-sm bg-[var(--brand-primary)] inline-block" />
          </div>
          <div className="flex flex-col">
            <span className="text-sm font-bold leading-none tracking-tight">{platformName}</span>
            <span className="text-[11px] font-medium text-[var(--text-muted)] mt-0.5">
              School Operations &amp; Result Platform
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
            className="p-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)]"
          >
            {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          {account ? (
            <Link href={routePathForAccount(account)}>
              <PrimaryButton type="button" className="text-xs px-3.5 py-2">
                <span>Open Dashboard</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </PrimaryButton>
            </Link>
          ) : (
            <Link href="/login">
              <PrimaryButton type="button" className="text-xs px-4 py-2">
                <span>Sign In</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </PrimaryButton>
            </Link>
          )}
        </div>
      </header>

      <main className="flex-1">
        <section className="max-w-6xl mx-auto px-4 sm:px-8 py-14 sm:py-20 space-y-12">
          <div className="max-w-3xl space-y-5">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] text-xs font-bold uppercase tracking-wider">
              <ShieldCheck className="w-3.5 h-3.5" />
              Multi-School &amp; Multi-Branch SaaS
            </span>
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-tight">
              Run academics, results, billing, and white-labeled school portals from one platform.
            </h1>
            <p className="text-base text-[var(--text-muted)] leading-relaxed max-w-2xl">
              Built for school groups and growing academies: flexible class &amp; subject result
              workflows, signed PDF report cards, automated class progression, and dedicated school
              domains with zero setup friction.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link href={account ? routePathForAccount(account) : "/login"}>
                <PrimaryButton type="button" className="px-5 py-2.5 text-sm">
                  <span>{account ? "Continue to Workspace" : "Sign In to Portal"}</span>
                  <ArrowRight className="w-4 h-4" />
                </PrimaryButton>
              </Link>
              <a href="#capabilities">
                <SecondaryButton type="button" className="px-5 py-2.5 text-sm">
                  Explore Capabilities
                </SecondaryButton>
              </a>
            </div>
          </div>

          <div
            id="capabilities"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 pt-4"
          >
            {[
              {
                icon: Building2,
                title: "Multi-Branch Governance",
                desc: "Manage primary, secondary, and multi-campus schools under isolated branch calendars and permissions.",
              },
              {
                icon: FileSpreadsheet,
                title: "Term & Annual Results",
                desc: "Flexible class or subject teacher entry, custom grading scales, approval workflows, and signed report cards.",
              },
              {
                icon: Globe,
                title: "White-Labeled School Portals",
                desc: "Every school receives its own dedicated portal URL and customizable login layout—plus branch domains on custom domains.",
              },
              {
                icon: Layers,
                title: "Per-Term Billing Ledger",
                desc: "Automated per-student term charges, waiver handling, payment verification, and invoice PDF receipts.",
              },
            ].map((feature) => {
              const Icon = feature.icon;
              return (
                <div
                  key={feature.title}
                  className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3"
                >
                  <div className="w-9 h-9 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-center justify-center">
                    <Icon className="w-4 h-4 text-[var(--text-primary)]" />
                  </div>
                  <h3 className="text-sm font-bold">{feature.title}</h3>
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">{feature.desc}</p>
                </div>
              );
            })}
          </div>

          <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-8 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--status-success)]">
                <CheckCircle2 className="w-4 h-4" />
                <span>Looking for your school&apos;s portal?</span>
              </div>
              <p className="text-sm text-[var(--text-muted)]">
                Visit your school&apos;s dedicated URL or sign in directly to access your branch,
                teacher, owner, or student dashboard.
              </p>
            </div>
            <Link href={account ? routePathForAccount(account) : "/login"}>
              <SecondaryButton type="button" className="text-xs px-4 py-2">
                {account ? "Go to Workspace" : "Platform & School Sign In"}
              </SecondaryButton>
            </Link>
          </div>
        </section>
      </main>

      <footer className="py-5 px-4 sm:px-8 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-muted)] flex flex-wrap items-center justify-between gap-2">
        <span>{platformName} · School Management Platform</span>
        <span className="font-mono-tabular">
          {initialHostContext?.platformBaseDomain || "Platform Portal"}
        </span>
      </footer>
    </div>
  );
}
