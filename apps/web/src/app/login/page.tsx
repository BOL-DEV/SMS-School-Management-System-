"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { LoginResponseDto, TenantHostContextDto } from "@bolxolve/contracts";
import { Building2, LockKeyhole, LogIn, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  PasswordInput,
  PrimaryButton,
  StatusBadge,
  useAutoFocusFirstField,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

export default function LoginPage() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [hostContext, setHostContext] = useState<TenantHostContextDto | null>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { error, setError, toast } = useFeedback();
  useAutoFocusFirstField(formRef, true);

  useEffect(() => {
    let active = true;
    apiFetch<TenantHostContextDto>("/api/v1/tenant-context")
      .then((ctx) => {
        if (active) setHostContext(ctx);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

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

  return (
    <AppShell activeNav="login">
      <div className="max-w-md mx-auto py-8 sm:py-12">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7 space-y-5 shadow-sm">
          <div className="space-y-3">
            {hostContext?.organizationId ? (
              <div className="flex items-center gap-3 pb-1">
                <div className="w-11 h-11 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-center overflow-hidden shrink-0">
                  {hostContext.organizationLogoUrl ? (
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
                    <StatusBadge tone="lime">
                      {hostContext.mode === "BRANCH" && hostContext.branchName
                        ? `${hostContext.branchName} PORTAL`
                        : `${hostContext.organizationName ?? "SCHOOL"} PORTAL`}
                    </StatusBadge>
                    <LockKeyhole className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                  </div>
                  <p className="text-xs font-semibold truncate mt-1">
                    {hostContext.organizationName}
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <StatusBadge tone="lime">BOLXOLVE AUTHENTICATION</StatusBadge>
                <LockKeyhole className="w-4 h-4 text-[var(--text-muted)]" />
              </div>
            )}
            <h2 className="text-xl font-bold tracking-tight">Sign in to your workspace</h2>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              Sign in with your username, staff email, or student admission number.
            </p>
          </div>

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
              <span className="font-mono-tabular">
                {hostContext.hostname} · {hostContext.mode}
              </span>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
