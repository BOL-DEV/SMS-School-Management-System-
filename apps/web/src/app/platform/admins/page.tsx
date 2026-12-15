"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { KeyRound, Plus, Shield } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  EmptyState,
  ModalDialog,
  PageHeader,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import type { PlatformAdminDto, PlatformRoleDto } from "@/lib/platform-types";

export default function PlatformAdministratorsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [admins, setAdmins] = useState<PlatformAdminDto[]>([]);
  const [roles, setRoles] = useState<PlatformRoleDto[]>([]);
  const [platformPermissions, setPlatformPermissions] = useState<
    Array<{ id: string; key: string; description: string }>
  >([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create Platform Admin Modal
  const [createAdminOpen, setCreateAdminOpen] = useState(false);
  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [selectedRoleId, setSelectedRoleId] = useState("");

  // Create Platform Role Modal
  const [createRoleOpen, setCreateRoleOpen] = useState(false);
  const [roleName, setRoleName] = useState("");
  const [selectedPermKeys, setSelectedPermKeys] = useState<string[]>([
    "platform.organizations.view",
    "platform.audit.view",
  ]);

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<PlatformAdminDto | null>(null);
  const [resetTempPwd, setResetTempPwd] = useState("");

  // Confirm Status Change
  const [confirmStatusTarget, setConfirmStatusTarget] = useState<PlatformAdminDto | null>(null);

  const loadAdmins = useCallback(async () => {
    const res = await apiFetch<{
      admins: PlatformAdminDto[];
      roles: PlatformRoleDto[];
      platformPermissions: Array<{ id: string; key: string; description: string }>;
    }>("/api/v1/platform/admins");
    setAdmins(res.admins);
    setRoles(res.roles);
    setPlatformPermissions(res.platformPermissions);
    if (!selectedRoleId && res.roles[0]) {
      setSelectedRoleId(res.roles[0].id);
    }
  }, [selectedRoleId]);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        if (res.account.mustChangePassword) {
          router.replace("/change-password");
          return;
        }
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
  }, [loadAdmins, router]);

  const handleCreateAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ admin: { username: string; fullName: string } }>(
        "/api/v1/platform/admins",
        {
          method: "POST",
          body: JSON.stringify({
            fullName,
            ...(username.trim() ? { username: username.trim().toLowerCase() } : {}),
            ...(email.trim() ? { email: email.trim() } : {}),
            ...(phoneNumber.trim() ? { phoneNumber: phoneNumber.trim() } : {}),
            temporaryPassword,
            ...(selectedRoleId ? { roleId: selectedRoleId } : {}),
          }),
        },
      );
      setNotice(
        `Created platform administrator @${res.admin.username} (${res.admin.fullName}).`,
      );
      setCreateAdminOpen(false);
      setFullName("");
      setUsername("");
      setEmail("");
      setPhoneNumber("");
      setTemporaryPassword("");
      await loadAdmins();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create platform admin");
    }
  };

  const handleCreateRole = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/platform/roles", {
        method: "POST",
        body: JSON.stringify({
          name: roleName,
          permissionKeys: selectedPermKeys,
        }),
      });
      setNotice(`Created least-privilege platform role "${roleName}".`);
      setCreateRoleOpen(false);
      setRoleName("");
      await loadAdmins();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create platform role");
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
      setNotice(`Platform admin @${confirmStatusTarget.username} set to ${nextStatus}.`);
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
        body: JSON.stringify({ temporaryPassword: resetTempPwd }),
      });
      setNotice(`Temporary recovery password issued for @${resetTarget.username}.`);
      setResetTarget(null);
      setResetTempPwd("");
      await loadAdmins();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to reset password");
    }
  };

  const togglePermKey = (key: string) => {
    setSelectedPermKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const adminsPagination = usePagination(admins, 10);

  return (
    <AppShell activeNav="platform-admins" account={account}>
      <PageHeader
        title="Platform Administrators"
        subtitle="Manage internal BOLXOLVE platform administration accounts and least-privilege platform roles. School organization and branch users are managed inside their respective workspaces."
        actions={
          <div className="flex flex-wrap gap-2">
            <SecondaryButton type="button" onClick={() => setCreateRoleOpen(true)}>
              <Shield className="w-3.5 h-3.5" />
              <span>New Platform Role</span>
            </SecondaryButton>
            <PrimaryButton type="button" onClick={() => setCreateAdminOpen(true)}>
              <Plus className="w-3.5 h-3.5" />
              <span>Add Platform Admin</span>
            </PrimaryButton>
          </div>
        }
      />

      {error && (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-error)]/40 bg-[var(--status-error-bg)] px-4 py-3 text-xs font-medium text-[var(--status-error)]">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/40 bg-[var(--status-success-bg)] px-4 py-3 text-xs font-medium text-[var(--status-success)]">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <SectionCard
          title={`BOLXOLVE Platform Admins (${admins.length})`}
          description="Internal platform staff with audited permission levels."
          className="lg:col-span-8"
          noPadding
        >
          {loading ? (
            <div className="p-6 text-xs text-[var(--text-muted)]">
              Loading platform administrators...
            </div>
          ) : admins.length === 0 ? (
            <EmptyState
              icon={<Shield className="w-5 h-5" />}
              title="No platform administrators found"
              description="Provision a BOLXOLVE administrator above."
            />
          ) : (
            <>
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                  <tr>
                    <th className="px-5 py-3">Administrator</th>
                    <th className="px-4 py-3">Platform Role</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {adminsPagination.paginatedItems.map((adm) => (
                    <tr key={adm.id}>
                      <td className="px-5 py-3">
                        <p className="font-semibold text-sm">{adm.fullName}</p>
                        <p className="font-mono-tabular text-[var(--text-muted)]">
                          @{adm.username}
                          {adm.email ? ` · ${adm.email}` : ""}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        {adm.accountRoles.map((ar) => ar.role.name).join(", ") || "—"}
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={adm.mustChangePassword ? "PENDING" : adm.status} dot>
                          {adm.mustChangePassword ? `${adm.status} · TEMP PWD` : adm.status}
                        </StatusBadge>
                      </td>
                      <td className="px-5 py-3 text-right">
                        <div className="inline-flex gap-1.5">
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
                  ))}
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

        <SectionCard
          title={`Platform Roles (${roles.length})`}
          description="Least-privilege permission sets scoped exclusively to platform administration."
          className="lg:col-span-4"
        >
          <div className="space-y-3 text-xs">
            {roles.map((r) => (
              <div
                key={r.id}
                className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">{r.name}</span>
                  <StatusBadge>{r._count.accountRoles} member(s)</StatusBadge>
                </div>
                <p className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                  {r.rolePermissions.length} permission(s):{" "}
                  {r.rolePermissions
                    .slice(0, 4)
                    .map((rp) => rp.permission.key.replace("platform.", ""))
                    .join(", ")}
                  {r.rolePermissions.length > 4
                    ? ` +${r.rolePermissions.length - 4} more`
                    : ""}
                </p>
              </div>
            ))}
          </div>
        </SectionCard>
      </div>

      {/* Add Platform Admin Modal */}
      <ModalDialog
        open={createAdminOpen}
        onClose={() => setCreateAdminOpen(false)}
        title="Add Platform Administrator"
        subtitle="Creates a BOLXOLVE platform-scoped account with mandatory first-login password setup."
      >
        <form onSubmit={handleCreateAdmin} className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Tunde Bakare"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Username (Optional)</label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                placeholder="Auto-generated if blank"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Platform Role</label>
              <select
                value={selectedRoleId}
                onChange={(e) => setSelectedRoleId(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Email (Optional)</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Phone (Optional)</label>
              <input
                type="text"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Temporary Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={temporaryPassword}
              onChange={(e) => setTemporaryPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateAdminOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Create Platform Admin</PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Create Least-Privilege Platform Role Modal */}
      <ModalDialog
        open={createRoleOpen}
        onClose={() => setCreateRoleOpen(false)}
        title="Create Platform Role"
        subtitle="Select specific platform.* permissions for least-privilege administration."
      >
        <form onSubmit={handleCreateRole} className="space-y-3 text-xs">
          <div className="space-y-1">
            <label className="font-semibold block">Role Name</label>
            <input
              type="text"
              required
              value={roleName}
              onChange={(e) => setRoleName(e.target.value)}
              placeholder="e.g. Billing Operations Reviewer"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
            <label className="font-semibold block">Permissions</label>
            {platformPermissions.map((p) => (
              <label
                key={p.id}
                className="flex items-start gap-2 p-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)]"
              >
                <input
                  type="checkbox"
                  checked={selectedPermKeys.includes(p.key)}
                  onChange={() => togglePermKey(p.key)}
                  className="mt-0.5"
                />
                <div>
                  <p className="font-mono-tabular font-semibold">{p.key}</p>
                  <p className="text-[11px] text-[var(--text-muted)]">{p.description}</p>
                </div>
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateRoleOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Create Role</PrimaryButton>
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
            ? `${confirmStatusTarget.fullName} (@${confirmStatusTarget.username})`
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
        subtitle={resetTarget ? `${resetTarget.fullName} (@${resetTarget.username})` : undefined}
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">New Temporary Password (min 8 chars)</label>
            <input
              type="password"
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
            <PrimaryButton type="submit">Issue Temp Password</PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
