"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto, LoginResponseDto } from "@bolxolve/contracts";
import {
  Camera,
  KeyRound,
  LogOut,
  Save,
  ShieldCheck,
  Trash2,
  UserCheck,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  InlineLoadingState,
  PageHeader,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { readImageFileForUpload } from "@/lib/image-upload";
import { useFeedback } from "@/components/ui/toast";
import { SignatureManagerCard } from "@/components/reports/signature-manager-card";

function getInitials(fullName?: string | null): string {
  if (!fullName) return "BX";
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export default function ProfileWorkspacePage() {
  const router = useRouter();
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const { setError, setNotice } = useFeedback();

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [loading, setLoading] = useState(true);

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [revokingAll, setRevokingAll] = useState(false);

  const syncFormFromAccount = (acc: AuthAccountDto) => {
    setAccount(acc);
    setFullName(acc.fullName);
    setEmail(acc.email ?? "");
    setPhoneNumber(acc.phoneNumber ?? "");
  };

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then((res) => {
        if (!active) return;
        syncFormFromAccount(res.account);
      })
      .catch(() => {
        if (active) router.replace("/login");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    const isProfileDirty = Boolean(
    account &&
      (fullName.trim() !== account.fullName ||
        email.trim() !== (account.email ?? "") ||
        phoneNumber.trim() !== (account.phoneNumber ?? "")),
  );
  const isPasswordDirty = Boolean(currentPassword && newPassword && confirmPassword);

  return () => {
      active = false;
    };
  }, [router]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim() || null,
          phoneNumber: phoneNumber.trim() || null,
        }),
      });
      syncFormFromAccount(res.account);
      setNotice("Profile details updated.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update profile details");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setUploadingAvatar(true);
    setError(null);
    setNotice(null);
    try {
      const payload = await readImageFileForUpload(file);
      const res = await apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/profile/avatar", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      syncFormFromAccount(res.account);
      setNotice("Profile picture updated.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload profile picture");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setUploadingAvatar(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({ avatarUrl: null }),
      });
      syncFormFromAccount(res.account);
      setNotice("Profile picture removed.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to remove profile picture");
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match");
      return;
    }
    setSavingPassword(true);
    try {
      const result = await apiFetch<LoginResponseDto>("/api/v1/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      syncFormFromAccount(result.account);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setNotice("Password updated and previous sessions rotated.");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update password");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogoutAllSessions = async () => {
    setRevokingAll(true);
    setError(null);
    try {
      await apiFetch("/api/v1/auth/logout-all", { method: "POST" });
      router.push("/login");
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to sign out all devices");
      setRevokingAll(false);
    }
  };

  const isProfileDirty = Boolean(
    account &&
      (fullName.trim() !== account.fullName ||
        email.trim() !== (account.email ?? "") ||
        phoneNumber.trim() !== (account.phoneNumber ?? "")),
  );
  const isPasswordDirty = Boolean(currentPassword && newPassword && confirmPassword);

  return (
    <AppShell activeNav="profile" account={account}>
      <PageHeader
        title="Profile & Security"
        subtitle="Manage your personal account details, optional profile photo, and password security."
        meta={
          account ? (
            <StatusBadge status={account.status} dot>
              {account.status}
            </StatusBadge>
          ) : undefined
        }
      />

      {loading ? (
        <InlineLoadingState label="Loading profile workspace..." />
      ) : account ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Profile Identity + Optional Avatar */}
          <SectionCard
            title="Account Identity"
            description="Your profile picture is optional and visible only in your active sessions."
            className="lg:col-span-5"
          >
            <div className="space-y-5 text-xs">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-full border border-[var(--border-subtle)] bg-[var(--brand-secondary)] text-[var(--bg-canvas)] flex items-center justify-center text-lg font-bold overflow-hidden shrink-0">
                  {account.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={account.avatarUrl}
                      alt={account.fullName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    getInitials(account.fullName)
                  )}
                </div>
                <div className="min-w-0 space-y-1">
                  <p className="text-base font-bold truncate">{account.fullName}</p>
                  <p className="font-mono-tabular text-[var(--text-muted)] truncate">
                    @{account.username} · {account.scopeType}
                  </p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {account.roles.map((r) => (
                      <StatusBadge key={r} tone="lime">
                        {r}
                      </StatusBadge>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleAvatarSelected(e)}
                  className="hidden"
                />
                <SecondaryButton
                  type="button"
                  disabled={uploadingAvatar}
                  onClick={() => avatarInputRef.current?.click()}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>
                    {uploadingAvatar
                      ? "Uploading..."
                      : account.avatarUrl
                        ? "Change Photo (Optional)"
                        : "Upload Photo (Optional)"}
                  </span>
                </SecondaryButton>
                {account.avatarUrl && (
                  <SecondaryButton
                    type="button"
                    disabled={uploadingAvatar}
                    onClick={() => void handleRemoveAvatar()}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Remove</span>
                  </SecondaryButton>
                )}
              </div>

              <div className="border-t border-[var(--border-subtle)] pt-4 space-y-2.5">
                {account.organizationName && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[var(--text-muted)]">Organization</span>
                    <span className="font-semibold text-right">{account.organizationName}</span>
                  </div>
                )}
                {account.branchName && (
                  <div className="flex justify-between gap-3">
                    <span className="text-[var(--text-muted)]">Branch</span>
                    <span className="font-semibold text-right">{account.branchName}</span>
                  </div>
                )}
                <div className="flex justify-between gap-3">
                  <span className="text-[var(--text-muted)]">Last Sign-In</span>
                  <span className="font-mono-tabular text-right">
                    {account.lastLoginAt
                      ? new Date(account.lastLoginAt).toLocaleString()
                      : "Current session"}
                  </span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-[var(--text-muted)]">Granted Permissions</span>
                  <span className="font-mono-tabular font-semibold">
                    {account.permissions.length}
                  </span>
                </div>
              </div>
            </div>
          </SectionCard>

          {/* Edit Profile Details + Change Password */}
          <div className="lg:col-span-7 space-y-6">
            <SectionCard
              title="Edit Profile Details"
              description="Update your display name and personal contact details."
              actions={<UserCheck className="w-4 h-4 text-[var(--text-muted)]" />}
            >
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="space-y-1">
                  <label htmlFor="profileFullName" className="block text-xs font-semibold">
                    Full Name
                  </label>
                  <input
                    id="profileFullName"
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="profileEmail" className="block text-xs font-semibold">
                      Email (Optional)
                    </label>
                    <input
                      id="profileEmail"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@domain.com"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="profilePhone" className="block text-xs font-semibold">
                      Phone Number (Optional)
                    </label>
                    <input
                      id="profilePhone"
                      type="tel"
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="+234 800 000 0000"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                </div>
                <PrimaryButton type="submit" disabled={!isProfileDirty || savingProfile}>
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingProfile ? "Saving Profile..." : "Save Profile Details"}</span>
                </PrimaryButton>
              </form>
            </SectionCard>

            <SectionCard
              title="Password & Session Security"
              description="Changing your password revokes older session tokens and keeps only this updated session."
              actions={<KeyRound className="w-4 h-4 text-[var(--text-muted)]" />}
            >
              <form onSubmit={handleChangePassword} className="space-y-4">
                <div className="space-y-1">
                  <label htmlFor="currentPassword" className="block text-xs font-semibold">
                    Current Password
                  </label>
                  <input
                    id="currentPassword"
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="newPassword" className="block text-xs font-semibold">
                      New Password (min 8 chars)
                    </label>
                    <input
                      id="newPassword"
                      type="password"
                      minLength={8}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="confirmPassword" className="block text-xs font-semibold">
                      Confirm New Password
                    </label>
                    <input
                      id="confirmPassword"
                      type="password"
                      minLength={8}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <PrimaryButton type="submit" disabled={!isPasswordDirty || savingPassword}>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{savingPassword ? "Updating..." : "Update Password"}</span>
                  </PrimaryButton>
                  <SecondaryButton
                    type="button"
                    disabled={revokingAll}
                    onClick={() => void handleLogoutAllSessions()}
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{revokingAll ? "Signing out..." : "Sign Out All Devices"}</span>
                  </SecondaryButton>
                </div>
              </form>
            </SectionCard>
          </div>

          {(account.canSignAsClassTeacher || account.canSignAsBranchHead) && (
            <div className="lg:col-span-12">
              <SignatureManagerCard
                account={account}
                onAccountUpdated={(updated) => syncFormFromAccount(updated)}
                title={
                  account.canSignAsBranchHead
                    ? "Branch Manager / Principal Report Signature"
                    : "Class Teacher Report Card Signature"
                }
              />
            </div>
          )}
        </div>
      ) : null}
    </AppShell>
  );
}
