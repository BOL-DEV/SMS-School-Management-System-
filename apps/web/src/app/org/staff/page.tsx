"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BRANCH_ADMIN_PERMISSION_DEFINITIONS,
  ORGANIZATION_ADMIN_PERMISSION_DEFINITIONS,
  type AuthAccountDto,
} from "@bolxolve/contracts";
import {
  Ban,
  KeyRound,
  Pencil,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  BRANCH_PERMISSION_PRESETS,
  ORGANIZATION_PERMISSION_PRESETS,
  PermissionSelector,
  filterPresetsByAllowedKeys,
} from "@/components/ui/permission-selector";
import {
  KpiCard,
  ModalDialog,
  PageHeader,
  PageLoadingState,
  PasswordInput,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";
import { useToast } from "@/components/ui/toast";
import { UsernameInput } from "@/components/ui/username-input";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import type { OrgAccountItemDto } from "@/lib/org-types";

interface BranchOption {
  id: string;
  name: string;
  code: string;
}

export default function OrganizationStaffPage() {
  const router = useRouter();
  const feedback = useToast();

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [accounts, setAccounts] = useState<OrgAccountItemDto[]>([]);
  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<
    "ALL" | "ORGANIZATION_OWNER" | "ORGANIZATION_ADMIN" | "BRANCH_ADMIN" | "TEACHER"
  >("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "SUSPENDED">("ALL");

  const [createOpen, setCreateOpen] = useState(false);
  const [staffName, setStaffName] = useState("");
  const [staffUsername, setStaffUsername] = useState("");
  const [staffUsernameValid, setStaffUsernameValid] = useState(true);
  const [staffEmail, setStaffEmail] = useState("");
  const [staffScopeType, setStaffScopeType] = useState<"ORGANIZATION" | "BRANCH">("BRANCH");
  const [staffBranchId, setStaffBranchId] = useState("");
  const [staffRoleName, setStaffRoleName] = useState("");
  const [staffPermKeys, setStaffPermKeys] = useState<string[]>([]);
  const [staffPassword, setStaffPassword] = useState("");

  const [editTarget, setEditTarget] = useState<OrgAccountItemDto | null>(null);
  const [editFullName, setEditFullName] = useState("");
  const [editRoleName, setEditRoleName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPermKeys, setEditPermKeys] = useState<string[]>([]);

  const [resetTarget, setResetTarget] = useState<OrgAccountItemDto | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    const [aRes, bRes] = await Promise.all([
      apiFetch<{ accounts: OrgAccountItemDto[] }>("/api/v1/accounts").catch(() => ({
        accounts: [],
      })),
      apiFetch<{ branches: BranchOption[] }>("/api/v1/branches").catch(() => ({
        branches: [],
      })),
    ]);
    setAccounts(aRes.accounts);
    setBranches(bRes.branches);
    setStaffBranchId((prev) => prev || bRes.branches[0]?.id || "");
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const qs = new URLSearchParams(window.location.search);
      if (qs.get("create") === "1") {
        setCreateOpen(true);
      }
    }
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        if (res.account.scopeType === "ORGANIZATION") {
          await loadData();
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, loadData]);

  const handleCreateAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (staffPermKeys.length === 0) {
      feedback.error("Select at least one permission for this administrator.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ account: OrgAccountItemDto }>("/api/v1/accounts", {
        method: "POST",
        body: JSON.stringify({
          fullName: staffName.trim(),
          ...(staffUsername.trim() ? { username: staffUsername.trim() } : {}),
          roleName:
            staffRoleName.trim() ||
            (staffScopeType === "ORGANIZATION" ? "Organization Administrator" : "Branch Administrator"),
          ...(staffEmail.trim() ? { email: staffEmail.trim() } : {}),
          scopeType: staffScopeType,
          ...(staffScopeType === "BRANCH" ? { branchId: staffBranchId } : {}),
          permissionKeys: staffPermKeys,
          password: staffPassword,
        }),
      });
      feedback.success(`Created ${res.account.fullName} (${res.account.username}).`);
      setStaffName("");
      setStaffUsername("");
      setStaffRoleName("");
      setStaffEmail("");
      setStaffPassword("");
      setStaffPermKeys([]);
      setCreateOpen(false);
      await loadData();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to create account");
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (acc: OrgAccountItemDto) => {
    const primaryRole = acc.accountRoles[0]?.role;
    const currentPerms = Array.from(
      new Set(
        acc.accountRoles.flatMap((ar) =>
          (ar.role.rolePermissions ?? []).map((rp) => rp.permission.key),
        ),
      ),
    );
    setEditTarget(acc);
    setEditFullName(acc.fullName);
    setEditRoleName(
      primaryRole?.name ??
        (acc.scopeType === "ORGANIZATION" ? "Organization Administrator" : "Branch Administrator"),
    );
    setEditEmail(acc.email ?? "");
    setEditPermKeys(currentPerms);
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    if (editPermKeys.length === 0) {
      feedback.error("Select at least one permission.");
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/accounts/${editTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          fullName: editFullName.trim(),
          roleName: editRoleName.trim(),
          email: editEmail.trim() || null,
          permissionKeys: editPermKeys,
        }),
      });
      feedback.success(`Updated access for ${editTarget.fullName}.`);
      setEditTarget(null);
      await loadData();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to update account");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (acc: OrgAccountItemDto) => {
    const nextStatus = acc.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    try {
      await apiFetch(`/api/v1/accounts/${acc.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      feedback.success(`${acc.fullName} is now ${nextStatus}.`);
      await loadData();
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to change status");
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/accounts/${resetTarget.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ password: resetPassword }),
      });
      feedback.success(`Password updated for ${resetTarget.fullName}.`);
      setResetTarget(null);
      setResetPassword("");
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to reset password");
    } finally {
      setSubmitting(false);
    }
  };

  // Exclude student portal accounts from the Organization Staff & Admin directory
  const staffAccounts = accounts.filter((a) => !a.studentPortalAccount);
  const activeCount = staffAccounts.filter((a) => a.status === "ACTIVE").length;
  const orgScopedCount = staffAccounts.filter((a) => a.scopeType === "ORGANIZATION").length;
  const suspendedCount = staffAccounts.filter((a) => a.status === "SUSPENDED").length;

  const filtered = staffAccounts.filter((acc) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      acc.fullName.toLowerCase().includes(q) ||
      acc.username.toLowerCase().includes(q) ||
      (acc.email ?? "").toLowerCase().includes(q);
    const isTeacher = Boolean(acc.teacherProfile);
    const isOrgOwner =
      acc.scopeType === "ORGANIZATION" &&
      acc.accountRoles.some((ar) => ar.role.name.trim().toLowerCase() === "organization owner");
    const isOrgAdmin = acc.scopeType === "ORGANIZATION" && !isOrgOwner;
    const isBranchAdmin = acc.scopeType === "BRANCH" && !isTeacher;

    const matchesRole =
      roleFilter === "ALL" ||
      (roleFilter === "ORGANIZATION_OWNER" && isOrgOwner) ||
      (roleFilter === "ORGANIZATION_ADMIN" && isOrgAdmin) ||
      (roleFilter === "BRANCH_ADMIN" && isBranchAdmin) ||
      (roleFilter === "TEACHER" && isTeacher);
    const matchesStatus = statusFilter === "ALL" || acc.status === statusFilter;
    return matchesSearch && matchesRole && matchesStatus;
  });

  const pagination = usePagination(filtered, 10);

  if (loading) {
    return (
      <AppShell activeNav="org-staff" account={account}>
        <PageLoadingState label="Loading Organization Staff..." />
      </AppShell>
    );
  }

  if (account && account.scopeType !== "ORGANIZATION") {
    return (
      <AppShell activeNav="org-staff" account={account}>
        <SectionCard title="Organization Scope Required">
          <Link href={routePathForAccount(account)}>
            <PrimaryButton type="button">Go to Your Workspace</PrimaryButton>
          </Link>
        </SectionCard>
      </AppShell>
    );
  }

  const assignableOrgPerms = ORGANIZATION_ADMIN_PERMISSION_DEFINITIONS.filter((p) =>
    account?.permissions.includes(p.key),
  );
  const assignableBranchPerms = BRANCH_ADMIN_PERMISSION_DEFINITIONS;

  const canCreate = Boolean(account?.permissions.includes("accounts.create"));
  const canUpdate = Boolean(account?.permissions.includes("accounts.update"));
  const canSuspend = Boolean(account?.permissions.includes("accounts.suspend"));

  const isEditStaffDirty = (() => {
    if (!editTarget) return false;
    const origRole =
      editTarget.accountRoles[0]?.role.name ??
      (editTarget.scopeType === "ORGANIZATION"
        ? "Organization Administrator"
        : "Branch Administrator");
    const origPerms = Array.from(
      new Set(
        editTarget.accountRoles.flatMap((ar) =>
          (ar.role.rolePermissions ?? []).map((rp) => rp.permission.key),
        ),
      ),
    ).sort();
    const curPerms = [...new Set(editPermKeys)].sort();
    return (
      editFullName.trim() !== editTarget.fullName ||
      editRoleName.trim() !== origRole ||
      editEmail.trim() !== (editTarget.email ?? "") ||
      origPerms.length !== curPerms.length ||
      origPerms.some((k, i) => k !== curPerms[i])
    );
  })();

  return (
    <AppShell activeNav="org-staff" account={account}>
      <PageHeader
        breadcrumbs={[account?.organizationName ?? "Organization", "Organization Staff"]}
        title="Organization Staff"
        subtitle="Manage organization administrators, branch administrators, and scoped permissions."
        actions={
          canCreate ? (
            <PrimaryButton
              type="button"
              onClick={() => {
                setStaffScopeType("BRANCH");
                setStaffRoleName("");
                setStaffEmail("");
                setStaffPassword("");
                setStaffPermKeys([]);
                setCreateOpen(true);
              }}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Create Administrator</span>
            </PrimaryButton>
          ) : undefined
        }
      />

      {/* Stitch 4 Summary Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Total Staff & Admins"
          value={staffAccounts.length}
          icon={<Users className="w-4 h-4" />}
        />
        <KpiCard
          label="Active Accounts"
          value={activeCount}
          icon={<ShieldCheck className="w-4 h-4" />}
          tone="success"
        />
        <KpiCard
          label="Organization Scope"
          value={orgScopedCount}
          subtext={`${staffAccounts.length - orgScopedCount} branch-scoped`}
          icon={<Users className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Suspended Accounts"
          value={suspendedCount}
          icon={<Ban className="w-4 h-4" />}
          tone={suspendedCount > 0 ? "warning" : "default"}
        />
      </section>

      <SectionCard
        title={`Administrator & Staff Directory (${filtered.length})`}
        description="Accounts created here are immediately active with least-privilege permissions."
        noPadding
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by name, username, or email..."
                className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
              />
            </div>
            <select
              aria-label="Filter by role type"
              value={roleFilter}
              onChange={(e) =>
                setRoleFilter(
                  e.target.value as
                    | "ALL"
                    | "ORGANIZATION_OWNER"
                    | "ORGANIZATION_ADMIN"
                    | "BRANCH_ADMIN"
                    | "TEACHER",
                )
              }
              className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
            >
              <option value="ALL">Role: All</option>
              <option value="BRANCH_ADMIN">Branch Admin</option>
              <option value="TEACHER">Teacher</option>
              <option value="ORGANIZATION_ADMIN">Organization Admin</option>
              <option value="ORGANIZATION_OWNER">Organization Owner</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "SUSPENDED")}
              className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-medium"
            >
              <option value="ALL">Status: All</option>
              <option value="ACTIVE">Active</option>
              <option value="SUSPENDED">Suspended</option>
            </select>
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <tr>
                <th className="px-5 py-3">Administrator</th>
                <th className="px-4 py-3">Scope &amp; Branch</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last Active</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {pagination.paginatedItems.map((acc) => {
                const isSelf = acc.id === account?.id;
                const canEditPerms = !acc.teacherProfile && canUpdate && !isSelf;
                return (
                  <tr key={acc.id} className="hover:bg-[var(--bg-surface-container)]/50">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold">{acc.fullName}</p>
                      <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                        {acc.username}
                        {acc.email ? ` · ${acc.email}` : ""}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <span className="font-mono-tabular font-semibold">{acc.scopeType}</span>
                      {acc.branch && (
                        <p className="text-[var(--text-muted)]">
                          {acc.branch.name} ({acc.branch.code})
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {acc.accountRoles.map((ar) => ar.role.name).join(", ") || "—"}
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={acc.status} dot>
                        {acc.status}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-3.5 font-mono-tabular text-xs text-[var(--text-muted)]">
                      {acc.lastLoginAt
                        ? new Date(acc.lastLoginAt).toLocaleDateString()
                        : "Never signed in"}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {canEditPerms && (
                          <SecondaryButton
                            type="button"
                            onClick={() => openEditModal(acc)}
                            className="py-1 px-2.5 text-xs"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit Access</span>
                          </SecondaryButton>
                        )}
                        {canUpdate && !isSelf && (
                          <SecondaryButton
                            type="button"
                            onClick={() => {
                              setResetTarget(acc);
                              setResetPassword("");
                            }}
                            className="py-1 px-2.5 text-xs"
                          >
                            <KeyRound className="w-3 h-3" />
                            <span>Reset Pwd</span>
                          </SecondaryButton>
                        )}
                        {canSuspend && !isSelf && (
                          <SecondaryButton
                            type="button"
                            onClick={() => void handleToggleStatus(acc)}
                            className="py-1 px-2.5 text-xs"
                          >
                            {acc.status === "SUSPENDED" ? "Activate" : "Suspend"}
                          </SecondaryButton>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <TablePagination
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalItems={pagination.totalItems}
          totalPages={pagination.totalPages}
          startItem={pagination.startItem}
          endItem={pagination.endItem}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
        />
      </SectionCard>

      {/* Create Administrator Modal */}
      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Administrator Account"
        subtitle="Provisions an active account with inline role label and granular permissions."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateAccount} autoComplete="off" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Full Name</label>
              <input
                type="text"
                name="staff_create_full_name"
                autoComplete="off"
                required
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="Administrator Full Name"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Role Label</label>
              <input
                type="text"
                name="staff_create_role_label"
                autoComplete="off"
                required
                value={staffRoleName}
                onChange={(e) => setStaffRoleName(e.target.value)}
                placeholder={
                  staffScopeType === "ORGANIZATION"
                    ? "e.g. Finance Officer, Operations Admin"
                    : "e.g. Branch Head, Exam Officer"
                }
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Account Scope</label>
              <select
                value={staffScopeType}
                onChange={(e) => {
                  const next = e.target.value as "ORGANIZATION" | "BRANCH";
                  setStaffScopeType(next);
                  setStaffRoleName("");
                  setStaffPermKeys([]);
                }}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              >
                <option value="BRANCH">Branch Administrator</option>
                <option value="ORGANIZATION">Organization Administrator</option>
              </select>
            </div>
            {staffScopeType === "BRANCH" ? (
              <div className="space-y-1">
                <label className="text-xs font-semibold">Target Branch</label>
                <select
                  required
                  value={staffBranchId}
                  onChange={(e) => setStaffBranchId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="">Select branch...</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="space-y-1">
                <label className="text-xs font-semibold">Email (Optional)</label>
                <input
                  type="email"
                  name="staff_create_org_email"
                  autoComplete="off"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="admin@school.edu.ng"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
            )}
          </div>
          <UsernameInput
            value={staffUsername}
            onChange={setStaffUsername}
            onAvailabilityChange={setStaffUsernameValid}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {staffScopeType === "BRANCH" && (
              <div className="space-y-1">
                <label className="text-xs font-semibold">Email (Optional — for sign-in)</label>
                <input
                  type="email"
                  name="staff_create_branch_email"
                  autoComplete="off"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="head@school.edu.ng"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </div>
            )}
            <div className={`space-y-1 ${staffScopeType === "ORGANIZATION" ? "sm:col-span-2" : ""}`}>
              <label className="text-xs font-semibold">Password (min 8 chars)</label>
              <PasswordInput
                name="staff_create_new_password"
                autoComplete="new-password"
                required
                minLength={8}
                value={staffPassword}
                onChange={(e) => setStaffPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <PermissionSelector
            definitions={
              staffScopeType === "ORGANIZATION" ? assignableOrgPerms : assignableBranchPerms
            }
            selectedKeys={staffPermKeys}
            onChange={setStaffPermKeys}
            presets={
              staffScopeType === "ORGANIZATION"
                ? filterPresetsByAllowedKeys(
                    ORGANIZATION_PERMISSION_PRESETS,
                    assignableOrgPerms.map((p) => p.key),
                  )
                : filterPresetsByAllowedKeys(
                    BRANCH_PERMISSION_PRESETS,
                    assignableBranchPerms.map((p) => p.key),
                  )
            }
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                submitting ||
                !staffUsernameValid ||
                !staffName.trim() ||
                !staffRoleName.trim() ||
                staffPassword.length < 8 ||
                staffPermKeys.length === 0 ||
                (staffScopeType === "BRANCH" && !staffBranchId)
              }
            >
              {submitting ? "Creating..." : "Create Account"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Edit Administrator Modal */}
      <ModalDialog
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="Edit Administrator Permissions"
        subtitle={editTarget ? editTarget.username : undefined}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4">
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
              <label className="text-xs font-semibold">Role Label</label>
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
              placeholder="admin@school.edu.ng"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <PermissionSelector
            definitions={
              editTarget?.scopeType === "ORGANIZATION"
                ? assignableOrgPerms
                : assignableBranchPerms
            }
            selectedKeys={editPermKeys}
            onChange={setEditPermKeys}
            presets={
              editTarget?.scopeType === "ORGANIZATION"
                ? filterPresetsByAllowedKeys(
                    ORGANIZATION_PERMISSION_PRESETS,
                    assignableOrgPerms.map((p) => p.key),
                  )
                : filterPresetsByAllowedKeys(
                    BRANCH_PERMISSION_PRESETS,
                    assignableBranchPerms.map((p) => p.key),
                  )
            }
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={!isEditStaffDirty || submitting}>
              {submitting ? "Saving..." : "Save Changes"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Reset Password Modal */}
      <ModalDialog
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title="Reset Account Password"
        subtitle={resetTarget ? `${resetTarget.fullName} (${resetTarget.username})` : undefined}
      >
        <form onSubmit={handleResetPassword} autoComplete="off" className="space-y-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">New Password (min 8 chars)</span>
            <PasswordInput
              name="staff_reset_new_password"
              autoComplete="new-password"
              required
              minLength={8}
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              placeholder="Enter new password"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setResetTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={submitting || resetPassword.length < 8}>
              {submitting ? "Resetting..." : "Set New Password"}
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
