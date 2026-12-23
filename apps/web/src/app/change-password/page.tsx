"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto, LoginResponseDto } from "@bolxolve/contracts";
import { KeyRound } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  InlineLoadingState,
  PasswordInput,
  PrimaryButton,
  StatusBadge,
  useAutoFocusFirstField,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";

export default function ChangePasswordPage() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement | null>(null);
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { error, setError, toast } = useFeedback();
  useAutoFocusFirstField(formRef, !loading);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then((res) => {
        if (active) {
          setAccount(res.account);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          router.replace("/login");
        }
      });
    return () => {
      active = false;
    };
  }, [router]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match");
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiFetch<LoginResponseDto>("/api/v1/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      toast.success("Password updated successfully.");
      router.push(routePathForAccount(result.account));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update password");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell activeNav="change-password" account={account}>
      <div className="max-w-md mx-auto py-8 sm:py-12">
        <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 sm:p-7 space-y-5 shadow-sm">
          {loading ? (
            <InlineLoadingState label="Verifying active session..." />
          ) : (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <StatusBadge tone="lime">PASSWORD SECURITY</StatusBadge>
                  <KeyRound className="w-4 h-4 text-[var(--text-muted)]" />
                </div>
                <h2 className="text-xl font-bold tracking-tight">Set a new password</h2>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  Updating your password signs you out on other devices while keeping this session
                  active.
                </p>
              </div>

              {error && (
                <div className="rounded-[var(--radius-md)] border border-[var(--status-error)]/40 bg-[var(--status-error-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--status-error)]">
                  {error}
                </div>
              )}

              <form ref={formRef} onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="currentPassword" className="block text-xs font-semibold">
                    Current Password
                  </label>
                  <PasswordInput
                    id="currentPassword"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="newPassword" className="block text-xs font-semibold">
                    New Password (minimum 8 characters)
                  </label>
                  <PasswordInput
                    id="newPassword"
                    minLength={8}
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="confirmPassword" className="block text-xs font-semibold">
                    Confirm New Password
                  </label>
                  <PasswordInput
                    id="confirmPassword"
                    minLength={8}
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>

                <PrimaryButton
                  type="submit"
                  disabled={
                    submitting ||
                    !currentPassword ||
                    newPassword.length < 8 ||
                    confirmPassword.length < 8 ||
                    newPassword !== confirmPassword
                  }
                  className="w-full py-2.5 text-sm"
                >
                  {submitting ? "Updating Password..." : "Save Password & Continue"}
                </PrimaryButton>
              </form>
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}
