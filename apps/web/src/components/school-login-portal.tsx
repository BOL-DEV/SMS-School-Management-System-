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
  const accentHex = safeHexAccent(hostContext?.portalAccentColor);
  const layout = hostContext?.portalLayout ?? "SPLIT_SHOWCASE";
  const platformName = hostContext?.platformName || "BOLXOLVE";
  const platformRootUrl = hostContext?.platformBaseDomain
    ? `https://${hostContext.platformBaseDomain}`
    : "/";

  const accentStyle: CSSProperties | undefined = accentHex
    ? {
        backgroundColor: accentHex,
        color: "#0F172A",
        borderColor: accentHex,
      }
    : undefined;

  const loginFormCard = (
    <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7 space-y-5 shadow-sm">
      {existingAccount && (
        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[var(--text-muted)]">
            Signed in as <strong className="text-[var(--text-primary)]">{existingAccount.fullName}</strong>
          </span>
          <Link
            href={routePathForAccount(existingAccount)}
            className="inline-flex items-center gap-1 font-semibold underline hover:opacity-80"
          >
            <span>Open Workspace</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      )}

      {(!isSchoolHost || layout === "MINIMAL_PORTAL") && (
        <div className="space-y-3">
          {isSchoolHost ? (
            <div className="flex items-center gap-3 pb-1">
              <div className="w-11 h-11 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-center overflow-hidden shrink-0">
                {hostContext?.organizationLogoUrl ? (
                  <img
                    src={hostContext.organizationLogoUrl}
                    alt={`${hostContext.organizationName ?? "School"} logo`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Building2 className="w-5 h-5 text-[var(--text-muted)]" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-sm)] text-[10px] font-bold uppercase tracking-wider bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
                    style={accentStyle}
                  >
                    {hostContext?.mode === "BRANCH" && hostContext.branchName
                      ? `${hostContext.branchName} PORTAL`
                      : "SCHOOL PORTAL"}
                  </span>
                  <LockKeyhole className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                </div>
                <p className="text-sm font-bold truncate mt-1">
                  {hostContext?.organizationName}
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <StatusBadge tone="lime">{`${platformName} AUTHENTICATION`}</StatusBadge>
              <LockKeyhole className="w-4 h-4 text-[var(--text-muted)]" />
            </div>
          )}
          <div>
            <h2 className="text-lg font-bold tracking-tight">
              {isSchoolHost && hostContext?.portalHeadline
                ? hostContext.portalHeadline
                : "Sign in to your workspace"}
            </h2>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed mt-1">
              {isSchoolHost && hostContext?.portalDescription
                ? hostContext.portalDescription
                : "Sign in with your username, staff email, or student admission number."}
            </p>
          </div>
        </div>
      )}

      {isSchoolHost && layout !== "MINIMAL_PORTAL" && (
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold tracking-tight">Portal Sign In</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              Enter your staff, teacher, admin, or student credentials.
            </p>
          </div>
          <LockKeyhole className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
        </div>
      )}

      {error && (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-error)]/40 bg-[var(--status-error-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-error)]">
          {error}
        </div>
      )}

      <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="username" className="block text-xs font-semibold">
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
            placeholder="e.g. adaezeokafor, staff@school.com, or BOLP-001"
            className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular focus:outline-none focus:border-[var(--brand-secondary)]"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="password" className="block text-xs font-semibold">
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
            className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm focus:outline-none focus:border-[var(--brand-secondary)]"
          />
        </div>

        <PrimaryButton
          type="submit"
          disabled={submitting || !username.trim() || !password}
          style={accentStyle}
          className="w-full py-2.5 text-sm"
        >
          <LogIn className="w-4 h-4" />
          <span>{submitting ? "Signing in..." : "Sign In"}</span>
        </PrimaryButton>
      </form>

      <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
        <span className="inline-flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5" />
          Protected Sign-In
        </span>
        {hostContext && (
          <span className="font-mono-tabular truncate max-w-[190px]">
            {hostContext.hostname}
          </span>
        )}
      </div>
    </div>
  );

  // Platform root / platform-mode sign-in keeps clean AppShell auth frame
  if (!isSchoolHost) {
    return (
      <AppShell activeNav="login" hostContext={hostContext}>
        <div className="max-w-md mx-auto py-8 sm:py-12">{loginFormCard}</div>
      </AppShell>
    );
  }

  const schoolBrandHeader = (
    <div className="flex items-center gap-3.5">
      <div className="w-14 h-14 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-center overflow-hidden shrink-0 shadow-xs">
        {hostContext?.organizationLogoUrl ? (
          <img
            src={hostContext.organizationLogoUrl}
            alt={`${hostContext.organizationName ?? "School"} logo`}
            className="w-full h-full object-cover"
          />
        ) : (
          <Building2 className="w-6 h-6 text-[var(--text-muted)]" />
        )}
      </div>
      <div className="min-w-0">
        <span
          className="inline-flex items-center px-2 py-0.5 rounded-[var(--radius-sm)] text-[10px] font-bold uppercase tracking-wider bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
          style={accentStyle}
        >
          {hostContext?.mode === "BRANCH" && hostContext.branchName
            ? hostContext.branchName
            : "Official Academic Portal"}
        </span>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight mt-1.5 leading-tight">
          {hostContext?.organizationName}
        </h1>
      </div>
    </div>
  );

  const contactItems = [
    hostContext?.locationLabel && { icon: MapPin, text: hostContext.locationLabel },
    hostContext?.contactPhone && { icon: Phone, text: hostContext.contactPhone },
    hostContext?.contactEmail && { icon: Mail, text: hostContext.contactEmail },
  ].filter(Boolean) as Array<{ icon: typeof MapPin; text: string }>;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Minimal White-Label School Top Strip */}
      <header className="h-[56px] px-4 sm:px-8 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-center overflow-hidden shrink-0">
            {hostContext?.organizationLogoUrl ? (
              <img
                src={hostContext.organizationLogoUrl}
                alt={`${hostContext.organizationName ?? "School"} logo`}
                className="w-full h-full object-cover"
              />
            ) : (
              <Building2 className="w-4 h-4 text-[var(--text-muted)]" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold leading-none truncate">
              {hostContext?.organizationName}
            </p>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5 truncate">
              {hostContext?.mode === "BRANCH" && hostContext.branchName
                ? `${hostContext.branchName} Portal`
                : "Academic & Result Portal"}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
          className="p-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)]"
        >
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 sm:px-8 py-8 sm:py-12">
        {layout === "SPLIT_SHOWCASE" ? (
          <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div
              className="lg:col-span-7 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-7 sm:p-10 space-y-6"
              style={
                accentHex
                  ? { borderTopWidth: "4px", borderTopColor: accentHex }
                  : undefined
              }
            >
              {schoolBrandHeader}

              <div className="space-y-3">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight">
                  {hostContext?.portalHeadline ||
                    `Welcome to ${hostContext?.organizationName ?? "our"} Digital Campus`}
                </h2>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed max-w-xl">
                  {hostContext?.portalDescription ||
                    "Sign in to check published term & annual results, view continuous assessment records, and stay updated with your school branch."}
                </p>
              </div>

              {contactItems.length > 0 && (
                <div className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap gap-x-5 gap-y-2 text-xs text-[var(--text-muted)]">
                  {contactItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <span key={item.text} className="inline-flex items-center gap-1.5">
                        <Icon className="w-3.5 h-3.5" />
                        <span>{item.text}</span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="lg:col-span-5">{loginFormCard}</div>
          </div>
        ) : layout === "CLASSIC_ACADEMIC" ? (
          <div className="w-full max-w-xl space-y-6">
            <div
              className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7 text-center space-y-3"
              style={
                accentHex
                  ? { borderTopWidth: "4px", borderTopColor: accentHex }
                  : undefined
              }
            >
              <div className="w-16 h-16 mx-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-center overflow-hidden">
                {hostContext?.organizationLogoUrl ? (
                  <img
                    src={hostContext.organizationLogoUrl}
                    alt={`${hostContext.organizationName ?? "School"} logo`}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Building2 className="w-7 h-7 text-[var(--text-muted)]" />
                )}
              </div>
              <div className="space-y-1.5">
                <span
                  className="inline-flex items-center px-2.5 py-0.5 rounded-[var(--radius-sm)] text-[10px] font-bold uppercase tracking-wider bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
                  style={accentStyle}
                >
                  {hostContext?.mode === "BRANCH" && hostContext.branchName
                    ? hostContext.branchName
                    : "Academic & Result Portal"}
                </span>
                <h1 className="text-2xl font-bold tracking-tight">
                  {hostContext?.organizationName}
                </h1>
                {hostContext?.portalHeadline && (
                  <p className="text-sm font-semibold">{hostContext.portalHeadline}</p>
                )}
                <p className="text-xs text-[var(--text-muted)] max-w-md mx-auto leading-relaxed">
                  {hostContext?.portalDescription ||
                    "Authorized access for school administrators, teachers, and students."}
                </p>
              </div>
              {contactItems.length > 0 && (
                <div className="pt-2 flex flex-wrap justify-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--text-muted)]">
                  {contactItems.map((item) => {
                    const Icon = item.icon;
                    return (
                      <span key={item.text} className="inline-flex items-center gap-1">
                        <Icon className="w-3 h-3" />
                        <span>{item.text}</span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {loginFormCard}
          </div>
        ) : (
          <div className="w-full max-w-md">{loginFormCard}</div>
        )}
      </main>

      <footer className="py-4 px-4 text-center text-[11px] text-[var(--text-muted)] border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/50">
        Powered by{" "}
        <a
          href={platformRootUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-[var(--text-primary)] underline-offset-2 hover:underline"
        >
          {platformName}
        </a>
      </footer>
    </div>
  );
}
