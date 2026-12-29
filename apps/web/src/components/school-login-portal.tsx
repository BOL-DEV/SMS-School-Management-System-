"use client";

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  AuthAccountDto,
  LoginResponseDto,
  TenantHostContextDto,
} from "@bolxolve/contracts";
import {
  ArrowRight,
  Award,
  BookOpen,
  Building2,
  LockKeyhole,
  LogIn,
  Mail,
  MapPin,
  Moon,
  Phone,
  ShieldCheck,
  Sun,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  PasswordInput,
  PrimaryButton,
  StatusBadge,
  useAutoFocusFirstField,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

function safeHexAccent(color?: string | null): string | null {
  if (!color) return null;
  return /^#[0-9a-fA-F]{6}$/.test(color.trim()) ? color.trim() : null;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "");
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Returns WCAG-safe high-contrast text color (#08090B or #FAF8F3)
 * for any solid organization accent color fill.
 */
function getContrastInkHex(hex: string): string {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.34 ? "#08090B" : "#FAF8F3";
}

function getOrganizationInitials(name?: string | null): string {
  if (!name?.trim()) return "";
  const words = name
    .trim()
    .split(/\s+/)
    .filter((w) => !/^(of|the|and|for)$/i.test(w));
  if (words.length >= 2) {
    return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
  }
  return name.trim().slice(0, 2).toUpperCase();
}

function SchoolCrest({
  logoUrl,
  name,
  sizeClass = "w-14 h-14",
  textClass = "text-lg",
  accentHex,
}: {
  logoUrl?: string | null;
  name?: string | null;
  sizeClass?: string;
  textClass?: string;
  accentHex?: string | null;
}) {
  const initials = getOrganizationInitials(name);
  return (
    <div
      className={`${sizeClass} rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-center overflow-hidden shrink-0 shadow-xs`}
      style={accentHex ? { borderColor: hexToRgba(accentHex, 0.38) } : undefined}
    >
      {logoUrl ? (
        <img
          src={logoUrl}
          alt={`${name ?? "School"} logo`}
          className="w-full h-full object-cover"
        />
      ) : initials ? (
        <span className={`${textClass} font-bold tracking-tight text-[var(--text-primary)]`}>
          {initials}
        </span>
      ) : (
        <Building2 className="w-5 h-5 text-[var(--text-muted)]" />
      )}
    </div>
  );
}

export function SchoolLoginPortal({
  initialHostContext,
}: {
  initialHostContext: TenantHostContextDto | null;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [hostContext, setHostContext] = useState<TenantHostContextDto | null>(initialHostContext);
  const [existingAccount, setExistingAccount] = useState<AuthAccountDto | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const { error, setError, toast } = useFeedback();
  useAutoFocusFirstField(formRef, true);

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
    let active = true;

    apiFetch<TenantHostContextDto>("/api/v1/tenant-context")
      .then((ctx) => {
        if (active) setHostContext(ctx);
      })
      .catch(() => {});

    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then((res) => {
        if (active) setExistingAccount(res.account);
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
    localStorage.setItem("bolxolve-theme", nextDark ? "dark" : "light");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const result = await apiFetch<LoginResponseDto>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({
          username,
          password,
          deviceLabel: "web-browser",
        }),
      });
      toast.success(`Signed in as ${result.account.fullName}.`);
      router.push(routePathForAccount(result.account));
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError("Unable to reach authentication server");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isSchoolHost = Boolean(hostContext?.organizationId);
  const customAccentHex = safeHexAccent(hostContext?.portalAccentColor);
  const effectiveAccent = customAccentHex ?? "#CDF22B";
  const layout = hostContext?.portalLayout ?? "SPLIT_SHOWCASE";
  const platformName = hostContext?.platformName || "BOLXOLVE";
  const platformRootUrl = hostContext?.platformBaseDomain
    ? `https://${hostContext.platformBaseDomain}`
    : "/";

  const customButtonStyle: CSSProperties | undefined = customAccentHex
    ? {
        backgroundColor: customAccentHex,
        color: getContrastInkHex(customAccentHex),
        borderColor: customAccentHex,
      }
    : undefined;

  const portalLabel =
    hostContext?.mode === "BRANCH" && hostContext.branchName
      ? `${hostContext.branchName} Campus`
      : "Official Academic Portal";

  const portalHeadline =
    hostContext?.portalHeadline?.trim() ||
    (isSchoolHost
      ? `Welcome to ${hostContext?.organizationName ?? "our school"} Portal`
      : "Sign in to your workspace");

  const portalDescription =
    hostContext?.portalDescription?.trim() ||
    "Access published term and annual results, assessment records, and academic workflows securely from one place.";

  const contactItems = [
    hostContext?.locationLabel && { icon: MapPin, text: hostContext.locationLabel },
    hostContext?.contactPhone && { icon: Phone, text: hostContext.contactPhone },
    hostContext?.contactEmail && { icon: Mail, text: hostContext.contactEmail },
  ].filter(Boolean) as Array<{ icon: typeof MapPin; text: string }>;

  const renderSessionNotice = () => {
    if (!existingAccount) return null;
    return (
      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-[var(--text-muted)]">
          Signed in as{" "}
          <strong className="text-[var(--text-primary)]">{existingAccount.fullName}</strong>
        </span>
        <Link
          href={routePathForAccount(existingAccount)}
          className="inline-flex items-center gap-1 font-semibold text-[var(--text-primary)] underline underline-offset-2 hover:opacity-80"
        >
          <span>Open Workspace</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>
    );
  };

  const renderAuthFields = () => (
    <>
      {error && (
        <div
          role="alert"
          className="rounded-[var(--radius-md)] border border-[var(--status-error)]/40 bg-[var(--status-error-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-error)]"
        >
          {error}
        </div>
      )}

      <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="username" className="block text-xs font-semibold text-[var(--text-primary)]">
            Username, Email, or Admission Number
          </label>
          <input
            id="username"
            name="username"
            type="text"
            autoComplete="username"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="e.g. adaezeokafor, staff@school.com, or ADM-001"
            className="w-full px-3.5 py-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/45 focus:border-[var(--border-strong)] transition-shadow"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="password" className="block text-xs font-semibold text-[var(--text-primary)]">
            Password
          </label>
          <PasswordInput
            id="password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
            className="w-full px-3.5 py-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/45 focus:border-[var(--border-strong)] transition-shadow"
          />
        </div>

        <PrimaryButton
          type="submit"
          disabled={submitting}
          style={customButtonStyle}
          className="w-full py-2.5 text-sm font-semibold shadow-xs"
        >
          <LogIn className="w-4 h-4" />
          <span>{submitting ? "Signing in..." : "Sign In"}</span>
        </PrimaryButton>
      </form>

      <div className="pt-3.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3 text-[11px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1.5 shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-success)]" />
          <span>Protected Sign-In</span>
        </span>
        {hostContext?.hostname && (
          <span className="font-mono-tabular truncate text-right">{hostContext.hostname}</span>
        )}
      </div>
    </>
  );

  const renderAttribution = (align: "left" | "center" = "center") => (
    <p
      className={`text-[11px] text-[var(--text-muted)] ${
        align === "center" ? "text-center" : "text-left"
      }`}
    >
      Powered by{" "}
      <a
        href={platformRootUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline-offset-2 hover:underline"
      >
        {platformName}
      </a>
    </p>
  );

  // Platform root / platform-mode sign-in keeps clean AppShell auth frame
  if (!isSchoolHost) {
    return (
      <AppShell activeNav="login" hostContext={hostContext}>
        <div className="max-w-md mx-auto py-8 sm:py-12">
          <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7 space-y-5 shadow-sm">
            {renderSessionNotice()}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <StatusBadge tone="lime">{`${platformName} AUTHENTICATION`}</StatusBadge>
                <LockKeyhole className="w-4 h-4 text-[var(--text-muted)]" />
              </div>
              <h2 className="text-xl font-bold tracking-tight">Sign in to your workspace</h2>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Sign in with your username, staff email, or student admission number.
              </p>
            </div>
            {renderAuthFields()}
          </div>
        </div>
      </AppShell>
    );
  }

  const themeToggleButton = (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      title={isDark ? "Switch to Light Theme" : "Switch to Dark Theme"}
      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] text-xs font-medium text-[var(--text-secondary)] transition-colors"
    >
      {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
      <span className="hidden sm:inline">{isDark ? "Light" : "Dark"}</span>
    </button>
  );

  // Subtle architectural grid background (works crisply in both Soft Ivory light & Midnight Black dark)
  const gridBackdropStyle: CSSProperties = {
    backgroundImage: `radial-gradient(${
      isDark ? "rgba(255,255,255,0.06)" : "rgba(8,9,11,0.06)"
    } 1px, transparent 1px)`,
    backgroundSize: "24px 24px",
  };

  const ambientGlowStyle: CSSProperties = {
    background: `radial-gradient(620px circle at 20% 15%, ${hexToRgba(
      effectiveAccent,
      isDark ? 0.14 : 0.16,
    )}, transparent 62%)`,
  };

  // ============================================================================
  // LAYOUT OPTION A — SPLIT CAMPUS EXPERIENCE (`SPLIT_SHOWCASE`)
  // ============================================================================
  if (layout === "SPLIT_SHOWCASE") {
    return (
      <div className="min-h-screen flex flex-col lg:grid lg:grid-cols-12 bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        {/* Mobile Top Identity Bar (compact so form is immediately accessible) */}
        <header className="lg:hidden px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <SchoolCrest
              logoUrl={hostContext?.organizationLogoUrl}
              name={hostContext?.organizationName}
              sizeClass="w-9 h-9"
              textClass="text-xs"
              accentHex={customAccentHex}
            />
            <div className="min-w-0">
              <p className="text-sm font-bold leading-tight truncate">
                {hostContext?.organizationName}
              </p>
              <p className="text-[11px] text-[var(--text-muted)] truncate">{portalLabel}</p>
            </div>
          </div>
          {themeToggleButton}
        </header>

        {/* Left Panel — Coherent School Identity Column */}
        <section
          aria-label="School Identity"
          className="relative lg:col-span-7 flex flex-col justify-between bg-[var(--bg-surface-container)] lg:min-h-screen overflow-hidden"
          style={gridBackdropStyle}
        >
          <div className="absolute inset-0 pointer-events-none" style={ambientGlowStyle} />
          <div
            className="hidden lg:block absolute top-0 left-0 right-0 h-1"
            style={{ backgroundColor: effectiveAccent }}
          />

          <div className="relative z-10 w-full max-w-2xl mx-auto px-5 py-6 sm:px-10 sm:py-9 lg:px-12 lg:py-10 flex-1 flex flex-col justify-between gap-8">
            {/* Desktop Top Lockup */}
            <div className="hidden lg:flex items-center justify-between gap-4">
              <div className="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/90 backdrop-blur-xs">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: effectiveAccent }}
                />
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  {portalLabel}
                </span>
              </div>
              {hostContext?.hostname && (
                <span className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                  {hostContext.hostname}
                </span>
              )}
            </div>

            {/* Centerpiece School Story */}
            <div className="space-y-5 lg:my-auto py-1">
              <div className="flex items-start sm:items-center gap-4">
                <SchoolCrest
                  logoUrl={hostContext?.organizationLogoUrl}
                  name={hostContext?.organizationName}
                  sizeClass="w-14 h-14 sm:w-16 sm:h-16"
                  textClass="text-lg sm:text-xl"
                  accentHex={customAccentHex}
                />
                <div className="min-w-0 space-y-1">
                  <span className="lg:hidden inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: effectiveAccent }}
                    />
                    {portalLabel}
                  </span>
                  <h1 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-[var(--text-primary)] leading-[1.15] break-words">
                    {hostContext?.organizationName}
                  </h1>
                </div>
              </div>

              <div className="space-y-2.5 pt-1">
                <h2 className="text-base sm:text-xl font-semibold text-[var(--text-secondary)] leading-snug">
                  {portalHeadline}
                </h2>
                <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed max-w-xl">
                  {portalDescription}
                </p>
              </div>

              {/* Clean Institutional Portal Pillars */}
              <div className="hidden sm:grid grid-cols-2 gap-3 pt-2 max-w-lg">
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 px-3.5 py-3 flex items-start gap-2.5">
                  <Award className="w-4 h-4 text-[var(--text-primary)] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Published Reports
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Term &amp; annual student transcripts
                    </p>
                  </div>
                </div>
                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 px-3.5 py-3 flex items-start gap-2.5">
                  <BookOpen className="w-4 h-4 text-[var(--text-primary)] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">
                      Academic Workspace
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Staff, teacher &amp; branch access
                    </p>
                  </div>
                </div>
              </div>

              {contactItems.length > 0 && (
                <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap gap-x-5 gap-y-2 text-xs text-[var(--text-muted)]">
                  {contactItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <span key={item.text} className="inline-flex items-center gap-1.5">
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span>{item.text}</span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Desktop Footer Attribution on Left Panel */}
            <div className="hidden lg:flex items-center justify-between gap-4 pt-4 border-t border-[var(--border-subtle)]/70">
              {renderAttribution("left")}
              <span className="text-[11px] text-[var(--text-muted)]">
                Authorized Tenant Access
              </span>
            </div>
          </div>
        </section>

        {/* Right Panel — Seamless Dedicated Sign-In Column */}
        <section
          aria-label="Portal Sign In"
          className="lg:col-span-5 flex flex-col justify-between bg-[var(--bg-surface)] lg:border-l border-t lg:border-t-0 border-[var(--border-subtle)]"
        >
          <div className="hidden lg:flex justify-end px-8 pt-6">{themeToggleButton}</div>

          <div className="flex-1 flex items-center justify-center px-5 py-7 sm:px-10 sm:py-10">
            <div className="w-full max-w-[390px] space-y-5">
              {renderSessionNotice()}

              <div className="space-y-3">
                <div className="hidden lg:flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <SchoolCrest
                      logoUrl={hostContext?.organizationLogoUrl}
                      name={hostContext?.organizationName}
                      sizeClass="w-9 h-9"
                      textClass="text-xs"
                      accentHex={customAccentHex}
                    />
                    <span className="text-xs font-semibold text-[var(--text-secondary)] truncate">
                      {hostContext?.organizationName}
                    </span>
                  </div>
                  <LockKeyhole className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                </div>

                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                      Portal Sign In
                    </h2>
                    <p className="text-xs text-[var(--text-muted)] mt-1 leading-relaxed">
                      Sign in with your school username, email address, or student admission ID.
                    </p>
                  </div>
                  <LockKeyhole className="lg:hidden w-4 h-4 text-[var(--text-muted)] shrink-0 mt-1" />
                </div>
              </div>

              {renderAuthFields()}
            </div>
          </div>

          <footer className="lg:hidden px-5 py-4 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50">
            {renderAttribution("center")}
          </footer>
          <div className="hidden lg:block h-6" />
        </section>
      </div>
    );
  }

  // ============================================================================
  // LAYOUT OPTION B — COMPACT SCHOOL PORTAL EXPERIENCE (`MINIMAL_PORTAL` & `CLASSIC_ACADEMIC`)
  // ============================================================================
  const isClassicBanner = layout === "CLASSIC_ACADEMIC";
  const compactAmbientStyle: CSSProperties = {
    backgroundImage: `radial-gradient(640px circle at 50% 18%, ${hexToRgba(
      effectiveAccent,
      isDark ? 0.13 : 0.14,
    )}, transparent 62%), radial-gradient(${
      isDark ? "rgba(255,255,255,0.05)" : "rgba(8,9,11,0.05)"
    } 1px, transparent 1px)`,
    backgroundSize: "100% 100%, 24px 24px",
  };

  return (
    <div
      className="min-h-screen flex flex-col justify-between bg-[var(--bg-canvas)] text-[var(--text-primary)]"
      style={compactAmbientStyle}
    >
      {/* Restrained School Header Bar */}
      <header className="h-[56px] px-4 sm:px-8 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 backdrop-blur-xs flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <SchoolCrest
            logoUrl={hostContext?.organizationLogoUrl}
            name={hostContext?.organizationName}
            sizeClass="w-8 h-8"
            textClass="text-xs"
            accentHex={customAccentHex}
          />
          <div className="min-w-0">
            <p className="text-sm font-bold leading-none truncate">
              {hostContext?.organizationName}
            </p>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">{portalLabel}</p>
          </div>
        </div>
        {themeToggleButton}
      </header>

      {/* Compact Unified Portal Composition */}
      <main className="flex-1 flex items-center justify-center px-4 py-6 sm:px-6 sm:py-10">
        <div
          className={`w-full ${
            isClassicBanner ? "max-w-[580px]" : "max-w-[520px]"
          } space-y-4`}
        >
          <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-md overflow-hidden">
            {/* Accent Top Rule */}
            <div className="h-1 w-full" style={{ backgroundColor: effectiveAccent }} />

            {/* Integrated School Identity Zone */}
            {isClassicBanner ? (
              <div className="px-6 py-6 sm:px-8 bg-[var(--bg-surface-container)]/75 border-b border-[var(--border-subtle)] text-center space-y-3">
                <div className="flex justify-center">
                  <SchoolCrest
                    logoUrl={hostContext?.organizationLogoUrl}
                    name={hostContext?.organizationName}
                    sizeClass="w-14 h-14 sm:w-16 sm:h-16"
                    textClass="text-lg"
                    accentHex={customAccentHex}
                  />
                </div>
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                    <span
                      className="w-1.5 h-1.5 rounded-full"
                      style={{ backgroundColor: effectiveAccent }}
                    />
                    <span>{portalLabel}</span>
                  </div>
                  <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                    {hostContext?.organizationName}
                  </h1>
                  <p className="text-xs sm:text-sm font-medium text-[var(--text-secondary)]">
                    {portalHeadline}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
                    {portalDescription}
                  </p>
                </div>
              </div>
            ) : (
              <div className="px-6 py-5 sm:px-7 bg-[var(--bg-surface-container)]/75 border-b border-[var(--border-subtle)] flex items-center gap-3.5">
                <SchoolCrest
                  logoUrl={hostContext?.organizationLogoUrl}
                  name={hostContext?.organizationName}
                  sizeClass="w-12 h-12"
                  textClass="text-sm"
                  accentHex={customAccentHex}
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: effectiveAccent }}
                    />
                    <span className="truncate">{portalLabel}</span>
                  </div>
                  <h1 className="text-base sm:text-lg font-bold tracking-tight text-[var(--text-primary)] truncate">
                    {hostContext?.organizationName}
                  </h1>
                  <p className="text-xs text-[var(--text-muted)] line-clamp-2 leading-snug">
                    {portalHeadline}
                  </p>
                </div>
              </div>
            )}

            {/* Integrated Authentication Form Surface */}
            <div className="p-6 sm:p-7 space-y-4">
              {renderSessionNotice()}

              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base sm:text-lg font-bold tracking-tight text-[var(--text-primary)]">
                    Sign in to portal
                  </h2>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Enter your username, staff email, or student admission number.
                  </p>
                </div>
                <LockKeyhole className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              </div>

              {renderAuthFields()}
            </div>

            {contactItems.length > 0 && (
              <div className="px-6 py-3 sm:px-7 bg-[var(--bg-surface-container)]/50 border-t border-[var(--border-subtle)] flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--text-muted)]">
                {contactItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <span key={item.text} className="inline-flex items-center gap-1">
                      <Icon className="w-3 h-3 shrink-0" />
                      <span>{item.text}</span>
                    </span>
                  );
                })}
              </div>
            )}
          </div>

          {renderAttribution("center")}
        </div>
      </main>
    </div>
  );
}
