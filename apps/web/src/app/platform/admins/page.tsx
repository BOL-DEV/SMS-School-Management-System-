"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  PLATFORM_PERMISSION_DEFINITIONS,
  type AuthAccountDto,
} from "@bolxolve/contracts";
import { KeyRound, Pencil, Plus, Shield } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  PLATFORM_PERMISSION_PRESETS,
  PermissionSelector,
} from "@/components/ui/permission-selector";
import {
  EmptyState,
  InlineLoadingState,
  ModalDialog,
  PageHeader,
  PasswordInput,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";
import { UsernameInput } from "@/components/ui/username-input";
import type { PlatformAdminDto } from "@/lib/platform-types";

export default function PlatformAdministratorsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [admins, setAdmins] = useState<PlatformAdminDto[]>([]);

  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  // Create Platform Admin Modal
  const [createAdminOpen, setCreateAdminOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameValid, setUsernameValid] = useState(true);
  const [roleName, setRoleName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [selectedPermKeys, setSelectedPermKeys] = useState<string[]>([]);

  // Edit Platform Admin Modal
  const [editTarget, setEditTarget] = useState<PlatformAdminDto | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editRoleName, setEditRoleName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPermKeys, setEditPermKeys] = useState<string[]>([]);

  const isEditAdminDirty = (() => {
    if (!editTarget) return false;
    const initialRoleName = editTarget.accountRoles[0]?.role.name ?? "Platform Administrator";
    const initialKeys = Array.from(
      new Set(
        editTarget.accountRoles.flatMap((ar) =>
          ar.role.rolePermissions.map((rp) => rp.permission.key),
        ),
      ),
    )
      .sort()
      .join(",");
    const currentKeys = [...editPermKeys].sort().join(",");
    return (
      editFullName.trim() !== editTarget.fullName.trim() ||
      editRoleName.trim() !== initialRoleName.trim() ||
      editEmail.trim() !== (editTarget.email ?? "").trim() ||
      currentKeys !== initialKeys
    );
  })();

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<PlatformAdminDto | null>(null);
  const [resetTempPwd, setResetTempPwd] = useState("");

  // Confirm Status Change
  const [confirmStatusTarget, setConfirmStatusTarget] = useState<PlatformAdminDto | null>(null);

  const loadAdmins = useCallback(async () => {
    const res = await apiFetch<{
      admins: PlatformAdminDto[];
    }>("/api/v1/platform/admins");
    setAdmins(res.admins);
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        if (res.account.scopeType !== "PLATFORM") {
          router.replace(routePathForAccount(res.account));
          return;
        }
        setAccount(res.account);
        await loadAdmins();
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(
          err instanceof ApiClientError ? err.message : "Failed to load platform administrators",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadAdmins, router, setError]);

  const handleCreateAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (selectedPermKeys.length === 0) {
      setError("Select at least one permission for the platform administrator.");
      return;
    }
    try {
      const res = await apiFetch<{ admin: { username: string; fullName: string } }>(
        "/api/v1/platform/admins",
        {
          method: "POST",
          body: JSON.stringify({
            fullName: fullName.trim(),
            ...(username.trim() ? { username: username.trim() } : {}),
            roleName: roleName.trim() || "Platform Administrator",
            ...(email.trim() ? { email: email.trim() } : {}),
            password,
            permissionKeys: selectedPermKeys,
          }),
        },
      );
      setNotice(
        `Created platform administrator ${res.admin.fullName} (${res.admin.username}).`,
      );
      setCreateAdminOpen(false);
      setFullName("");
      setUsername("");
      setRoleName("");
      setEmail("");
      setPassword("");
      setSelectedPermKeys([]);
      await loadAdmins();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create platform admin");
    }
  };

  const openEditAdmin = (adm: PlatformAdminDto) => {
    const primaryRole = adm.accountRoles[0]?.role;
    const currentKeys = Array.from(
      new Set(
        adm.accountRoles.flatMap((ar) =>
          ar.role.rolePermissions.map((rp) => rp.permission.key),
        ),
      ),
    );
    setEditTarget(adm);
    setEditFullName(adm.fullName);
    setEditRoleName(primaryRole?.name ?? "Platform Administrator");
    setEditEmail(adm.email ?? "");
    setEditPermKeys(currentKeys);
  };

  const handleUpdateAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setError(null);
    setNotice(null);
    if (editPermKeys.length === 0) {
      setError("Select at least one permission.");
      return;
    }
    try {
      await apiFetch(`/api/v1/platform/admins/${editTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          fullName: editFullName.trim(),
          roleName: editRoleName.trim() || "Platform Administrator",
          email: editEmail.trim() || null,
          permissionKeys: editPermKeys,
        }),
      });
      setNotice(`Updated platform administrator ${editFullName.trim()}.`);
      setEditTarget(null);
      await loadAdmins();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update platform admin");
    }
  };

  const handleConfirmStatusChange = async () => {
    if (!confirmStatusTarget) return;
    setError(null);
    setNotice(null);
    const nextStatus = confirmStatusTarget.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    try {
      await apiFetch(`/api/v1/platform/admins/${confirmStatusTarget.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(`Platform admin ${confirmStatusTarget.fullName} set to ${nextStatus}.`);
      setConfirmStatusTarget(null);
      await loadAdmins();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update admin status");
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/platform/admins/${resetTarget.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ password: resetTempPwd }),
      });
      setNotice(`Password reset for ${resetTarget.fullName}.`);
      setResetTarget(null);
      setResetTempPwd("");
      await loadAdmins();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to reset password");
    }
  };

  const adminsPagination = usePagination(admins, 10);

  return (
    <AppShell activeNav="platform-admins" account={account}>
      <PageHeader
        title="Platform Administrators"
        subtitle="Manage Elimstac platform administration accounts and configure per-user permissions directly."
        actions={
          <PrimaryButton
            type="button"
            onClick={() => {
              setFullName("");
              setRoleName("Platform Administrator");
              setEmail("");
              setPassword("");
              setSelectedPermKeys([]);
              setCreateAdminOpen(true);
            }}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Platform Admin</span>
          </PrimaryButton>
        }
      />

      <SectionCard
        title={`Elimstac Platform Admins (${admins.length})`}
        description="Configure role label and permissions directly when provisioning or editing each administrator."
        noPadding
      >
        {loading ? (
          <InlineLoadingState label="Loading platform administrators..." />
        ) : admins.length === 0 ? (
          <EmptyState
            icon={<Shield className="w-5 h-5" />}
            title="No platform administrators found"
            description="Provision an Elimstac administrator above."
          />
        ) : (
          <>
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3">Administrator</th>
                  <th className="px-4 py-3">Platform Role &amp; Access</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {adminsPagination.paginatedItems.map((adm) => {
                  const permCount = new Set(
                    adm.accountRoles.flatMap((ar) =>
                      ar.role.rolePermissions.map((rp) => rp.permission.key),
                    ),
                  ).size;
                  return (
                    <tr key={adm.id}>
                      <td className="px-5 py-3">
                        <p className="font-semibold text-sm">{adm.fullName}</p>
                        <p className="font-mono-tabular text-[var(--text-muted)]">
                          {adm.username}
                          {adm.email ? ` · ${adm.email}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold">
                          {adm.accountRoles.map((ar) => ar.role.name).join(", ") || "—"}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {permCount} permission(s) granted
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={adm.status} dot>
                          {adm.status}
                        </StatusBadge>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <SecondaryButton
                            type="button"
                            onClick={() => openEditAdmin(adm)}
                            className="py-1 px-2 text-[11px]"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </SecondaryButton>
                          {adm.id !== account?.id && (
                            <SecondaryButton
                              type="button"
                              onClick={() => setConfirmStatusTarget(adm)}
                              className="py-1 px-2 text-[11px]"
                            >
                              {adm.status === "SUSPENDED" ? "Activate" : "Deactivate"}
                            </SecondaryButton>
                          )}
                          <SecondaryButton
                            type="button"
                            onClick={() => setResetTarget(adm)}
                            className="py-1 px-2 text-[11px]"
                          >
                            <KeyRound className="w-3 h-3" />
                            <span>Reset Pwd</span>
                          </SecondaryButton>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <TablePagination
              page={adminsPagination.page}
              pageSize={adminsPagination.pageSize}
              totalItems={adminsPagination.totalItems}
              totalPages={adminsPagination.totalPages}
              startItem={adminsPagination.startItem}
              endItem={adminsPagination.endItem}
              onPageChange={adminsPagination.setPage}
              onPageSizeChange={adminsPagination.setPageSize}
            />
          </>
        )}
      </SectionCard>

      {/* Add Platform Admin Modal */}
      <ModalDialog
        open={createAdminOpen}
        onClose={() => setCreateAdminOpen(false)}
        title="Add Platform Administrator"
        subtitle="Creates an active Elimstac platform account with its assigned permissions."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateAdmin} autoComplete="off" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Full Name</label>
              <input
                type="text"
                autoComplete="off"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Tunde Bakare"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Platform Role</label>
              <input
                type="text"
                autoComplete="off"
                required
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="e.g. Billing Operations Officer"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <UsernameInput
              value={username}
              onChange={setUsername}
              onAvailabilityChange={setUsernameValid}
            />
            <div className="space-y-1">
              <label className="text-xs font-semibold">Email (Optional — for sign-in)</label>
              <input
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@elimstac.com"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold">Password (min 8 chars)</label>
            <PasswordInput
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min 8 characters"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>

          <PermissionSelector
            definitions={PLATFORM_PERMISSION_DEFINITIONS}
            selectedKeys={selectedPermKeys}
            onChange={setSelectedPermKeys}
            presets={PLATFORM_PERMISSION_PRESETS}
          />

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateAdminOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                !usernameValid ||
                !fullName.trim() ||
                !roleName.trim() ||
                password.length < 8 ||
                selectedPermKeys.length === 0
              }
            >
              Create Platform Admin
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Edit Platform Admin Modal */}
      <ModalDialog
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit Platform Administrator"
        subtitle={editTarget ? editTarget.username : undefined}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleUpdateAdmin} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Full Name</label>
              <input
                type="text"
                required
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Platform Role</label>
              <input
                type="text"
                required
                value={editRoleName}
                onChange={(e) => setEditRoleName(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold">Email</label>
            <input
              type="email"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
              placeholder="admin@elimstac.com"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>

          <PermissionSelector
            definitions={PLATFORM_PERMISSION_DEFINITIONS}
            selectedKeys={editPermKeys}
            onChange={setEditPermKeys}
            presets={PLATFORM_PERMISSION_PRESETS}
          />

          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={!isEditAdminDirty}>
              Save Changes
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Confirm Deactivate/Activate */}
      <ModalDialog
        open={Boolean(confirmStatusTarget)}
        onClose={() => setConfirmStatusTarget(null)}
        title={
          confirmStatusTarget?.status === "SUSPENDED"
            ? "Activate Platform Administrator"
            : "Deactivate Platform Administrator"
        }
        subtitle={
          confirmStatusTarget
            ? `${confirmStatusTarget.fullName} (${confirmStatusTarget.username})`
            : undefined
        }
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            {confirmStatusTarget?.status === "SUSPENDED"
              ? "Restores sign-in access for this platform administrator."
              : "Suspending immediately revokes all active sessions and prevents platform login."}
          </p>
          <div className="flex justify-end gap-2">
            <SecondaryButton type="button" onClick={() => setConfirmStatusTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="button" onClick={() => void handleConfirmStatusChange()}>
              Confirm
            </PrimaryButton>
          </div>
        </div>
      </ModalDialog>

      {/* Reset Platform Admin Password */}
      <ModalDialog
        open={Boolean(resetTarget)}
        onClose={() => {
          setResetTarget(null);
          setResetTempPwd("");
        }}
        title="Recover Platform Administrator Account"
        subtitle={resetTarget ? `${resetTarget.fullName} (${resetTarget.username})` : undefined}
      >
        <form onSubmit={handleResetPassword} autoComplete="off" className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">New Password (min 8 chars)</label>
            <PasswordInput
              autoComplete="new-password"
              required
              minLength={8}
              value={resetTempPwd}
              onChange={(e) => setResetTempPwd(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setResetTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={resetTempPwd.length < 8}>
              Reset Password
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
