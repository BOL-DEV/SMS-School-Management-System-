"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  BRANCH_ADMIN_PERMISSION_DEFINITIONS,
  ORGANIZATION_ADMIN_PERMISSION_DEFINITIONS,
  type AuthAccountDto,
} from "@bolxolve/contracts";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Globe,
  GraduationCap,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  School,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  XCircle,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { BranchReportTemplateStudio } from "@/components/reports/branch-template-studio";
import { readImageFileForUpload } from "@/lib/image-upload";
import {
  BRANCH_PERMISSION_PRESETS,
  ORGANIZATION_PERMISSION_PRESETS,
  PermissionSelector,
} from "@/components/ui/permission-selector";
import {
  EmptyState,
  InlineLoadingState,
  KpiCard,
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
import { formatMinorCurrency, parseDecimalToMinor } from "@/lib/currency";
import type {
  DetailedOrgBillingDto,
  OrganizationBranchActivityDto,
  OrganizationControlAccount,
  OrganizationControlRole,
  OrganizationDomainDto,
  PlatformOrganizationDetail,
  PlatformPricingOverviewDto,
} from "@/lib/platform-types";

import {
  BillingTermToggleBar,
  CollapsibleLedgerSection,
} from "@/components/billing/collapsible-ledger";

type OrgWorkspaceTab =
  | "overview"
  | "branches"
  | "people"
  | "billing"
  | "domains"
  | "settings"
  | "activity";

type AccountTierFilter = "ALL" | "ORGANIZATION" | "BRANCH_ADMIN" | "TEACHER" | "STUDENT";

const LIFECYCLE_DESCRIPTIONS: Record<
  "ACTIVE" | "SETUP" | "SUSPENDED" | "ARCHIVED",
  { title: string; summary: string }
> = {
  ACTIVE: {
    title: "ACTIVE — Live Operational Access",
    summary:
      "Organization Owner, active Branches, Teachers, and permitted Student Portal accounts can sign in and operate normally.",
  },
  SETUP: {
    title: "SETUP — Pre-Launch Configuration",
    summary:
      "Organization Owner can sign in to create branches, configure academic terms, and prepare staff before full operations.",
  },
  SUSPENDED: {
    title: "SUSPENDED — Immediate Tenant Lock",
    summary:
      "Revokes active sessions and blocks sign-ins across the Organization Owner and every Branch (staff, teachers, students) while preserving all records.",
  },
  ARCHIVED: {
    title: "ARCHIVED — Permanent Read-Only Retention",
    summary:
      "Permanently blocks organization and branch logins while retaining published results, transcripts, and financial ledgers for audit.",
  },
};

function classifyAccountTier(acc: OrganizationControlAccount): {
  label: string;
  tier: Exclude<AccountTierFilter, "ALL">;
} {
  if (acc.scopeType === "ORGANIZATION") {
    return { label: "Organization Admin", tier: "ORGANIZATION" };
  }
  if (acc.studentPortalAccount) {
    return { label: "Student Portal", tier: "STUDENT" };
  }
  if (acc.teacherProfile) {
    return { label: "Teacher", tier: "TEACHER" };
  }
  return { label: "Branch Admin / Staff", tier: "BRANCH_ADMIN" };
}

function toSlugSuggestion(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

function shiftIsoDateInput(dateStr: string, deltaDays: number): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? new Date(`${dateStr}T00:00:00.000Z`)
    : new Date();
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
}

export default function PlatformOrganizationWorkspacePage() {
  const router = useRouter();
  const params = useParams<{ organizationSlug: string }>();
  const organizationSlug = params?.organizationSlug ?? "";

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [org, setOrg] = useState<PlatformOrganizationDetail | null>(null);
  const [directoryAccounts, setDirectoryAccounts] = useState<OrganizationControlAccount[]>([]);
  const [orgRoles, setOrgRoles] = useState<OrganizationControlRole[]>([]);
  const [billing, setBilling] = useState<DetailedOrgBillingDto | null>(null);
  const [pricingOverview, setPricingOverview] = useState<PlatformPricingOverviewDto | null>(null);
  const [defaultSubdomain, setDefaultSubdomain] = useState<string | null>(null);
  const [platformBaseDomain, setPlatformBaseDomain] = useState("");
  const [allowCustomDomains, setAllowCustomDomains] = useState(true);
  const [domains, setDomains] = useState<OrganizationDomainDto[]>([]);
  const [copiedHost, setCopiedHost] = useState<string | null>(null);
  const [branchActivities, setBranchActivities] = useState<OrganizationBranchActivityDto[]>([]);
  const [activityBranchFilter, setActivityBranchFilter] = useState("ALL");
  const [activitySearch, setActivitySearch] = useState("");

  const [activeTab, setActiveTab] = useState<OrgWorkspaceTab>("overview");
  const [loading, setLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const { setError, setNotice } = useFeedback();

  // Settings tab
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const [editName, setEditName] = useState("");
  const [editSlug, setEditSlug] = useState("");
  const [editLogoUrl, setEditLogoUrl] = useState<string | null>(null);
  const [editContactEmail, setEditContactEmail] = useState("");
  const [editContactPhone, setEditContactPhone] = useState("");
  const [editStreetAddress, setEditStreetAddress] = useState("");
  const [editCity, setEditCity] = useState("");
  const [editStateOrRegion, setEditStateOrRegion] = useState("");
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [editStatus, setEditStatus] = useState<"SETUP" | "ACTIVE" | "SUSPENDED" | "ARCHIVED">(
    "ACTIVE",
  );
  const [confirmSaveSettingsOpen, setConfirmSaveSettingsOpen] = useState(false);

  // Create branch modal inside org workspace
  const [createBranchOpen, setCreateBranchOpen] = useState(false);
  const [branchName, setBranchName] = useState("");
  const [branchSlug, setBranchSlug] = useState("");
  const [branchSlugTouched, setBranchSlugTouched] = useState(false);
  const [branchAddress, setBranchAddress] = useState("");
  const [branchPhone, setBranchPhone] = useState("");
  const [branchEntryMode, setBranchEntryMode] = useState<"CLASS_TEACHER" | "SUBJECT_TEACHER">(
    "SUBJECT_TEACHER",
  );
  const [branchApprovalMode, setBranchApprovalMode] = useState<
    "DIRECT_PUBLISH" | "REQUIRES_APPROVAL"
  >("REQUIRES_APPROVAL");

  // Confirm branch status change
  const [confirmBranchTarget, setConfirmBranchTarget] = useState<{
    id: string;
    name: string;
    status: string;
  } | null>(null);

  // Per-period grace / billing date editor
  const [editingPeriodId, setEditingPeriodId] = useState<string | null>(null);
  const [periodDueDraft, setPeriodDueDraft] = useState("");
  const [periodGraceDraft, setPeriodGraceDraft] = useState("");
  const [savingPeriodDates, setSavingPeriodDates] = useState(false);

  // People & Access filters + modals
  const [dirSearch, setDirSearch] = useState("");
  const [dirTierFilter, setDirTierFilter] = useState<AccountTierFilter>("ALL");
  const [dirBranchFilter, setDirBranchFilter] = useState("ALL");
  const [addOrgAdminOpen, setAddOrgAdminOpen] = useState(false);
  const [newAdminName, setNewAdminName] = useState("");
  const [newAdminUsername, setNewAdminUsername] = useState("");
  const [newAdminUsernameValid, setNewAdminUsernameValid] = useState(true);
  const [newAdminRoleName, setNewAdminRoleName] = useState("");
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminTempPassword, setNewAdminTempPassword] = useState("");
  const [newAdminPermKeys, setNewAdminPermKeys] = useState<string[]>([]);
  const [editOrgAccountTarget, setEditOrgAccountTarget] = useState<{
    id: string;
    username: string;
    scopeType: "ORGANIZATION" | "BRANCH";
  } | null>(null);
  const [editAccountFullName, setEditAccountFullName] = useState("");
  const [editAccountRoleName, setEditAccountRoleName] = useState("");
  const [editAccountEmail, setEditAccountEmail] = useState("");
  const [editAccountPermKeys, setEditAccountPermKeys] = useState<string[]>([]);
  const [editAccountInitial, setEditAccountInitial] = useState<{
    fullName: string;
    roleName: string;
    email: string;
    permKeysKey: string;
  } | null>(null);
  const [resetTarget, setResetTarget] = useState<{
    id: string;
    fullName: string;
    username: string;
  } | null>(null);
  const [resetTempPassword, setResetTempPassword] = useState("");

  // Billing + Single-Mode NGN Private Pricing
  const [selectedBillingPeriodIds, setSelectedBillingPeriodIds] = useState<string[]>([]);
  const [agrAmountMajor, setAgrAmountMajor] = useState("");
  const [agrNotes, setAgrNotes] = useState("");
  const [endAgreementId, setEndAgreementId] = useState<string | null>(null);
  const [endReason, setEndReason] = useState("");
  const [creditModalOpen, setCreditModalOpen] = useState(false);
  const [creditPeriodId, setCreditPeriodId] = useState("");
  const [creditBranchId, setCreditBranchId] = useState("");
  const [creditAmountMajor, setCreditAmountMajor] = useState("");
  const [creditReason, setCreditReason] = useState("");
  const [confirmPaymentTarget, setConfirmPaymentTarget] = useState<{
    id: string;
    ref: string;
    amountMinor: number;
    currencyCode: string;
  } | null>(null);
  const [evidenceRef, setEvidenceRef] = useState("");

  // Domains modal & DNS instructions
  const [addDomainOpen, setAddDomainOpen] = useState(false);
  const [newHostname, setNewHostname] = useState("");
  const [newDomainBranchId, setNewDomainBranchId] = useState("");
  const [newDomainPrimary, setNewDomainPrimary] = useState(false);
  const [dnsInstructions, setDnsInstructions] = useState<{
    hostname: string;
    txtHost: string;
    txtValue: string;
    cnameTarget: string;
  } | null>(null);
  const [verifyTarget, setVerifyTarget] = useState<OrganizationDomainDto | null>(null);
  const [verifyTokenInput, setVerifyTokenInput] = useState("");
  const [verifyAdminApprove, setVerifyAdminApprove] = useState(false);
  const [confirmDeleteDomain, setConfirmDeleteDomain] = useState<OrganizationDomainDto | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const tabParam = new URLSearchParams(window.location.search).get("tab");
    if (
      tabParam === "overview" ||
      tabParam === "branches" ||
      tabParam === "people" ||
      tabParam === "billing" ||
      tabParam === "domains" ||
      tabParam === "settings" ||
      tabParam === "activity"
    ) {
      setActiveTab(tabParam);
    } else if (tabParam === "pricing") {
      setActiveTab("billing");
    }
  }, []);

  const loadOrganizationDetail = useCallback(
    async (options: { syncSettingsForm?: boolean } = {}) => {
      if (!organizationSlug) return;
      const [orgRes, dirRes, billingRes, pricingRes, domainRes, activityRes] = await Promise.all([
        apiFetch<{ organization: PlatformOrganizationDetail }>(
          `/api/v1/organizations/${encodeURIComponent(organizationSlug)}`,
        ),
        apiFetch<{
          accounts: OrganizationControlAccount[];
          roles: OrganizationControlRole[];
        }>(`/api/v1/organizations/${encodeURIComponent(organizationSlug)}/control-directory`),
        apiFetch<DetailedOrgBillingDto>(
          `/api/v1/saas/platform/organizations/${encodeURIComponent(organizationSlug)}/billing`,
        ).catch(() => null),
        apiFetch<PlatformPricingOverviewDto>("/api/v1/saas/platform/pricing").catch(() => null),
        apiFetch<{
          defaultSubdomain: string | null;
          platformBaseDomain?: string | null;
          allowCustomDomains: boolean;
          domains: OrganizationDomainDto[];
        }>(`/api/v1/organizations/${encodeURIComponent(organizationSlug)}/domains`).catch(() => ({
          defaultSubdomain: null,
          platformBaseDomain: null,
          allowCustomDomains: false,
          domains: [],
        })),
        apiFetch<{ activities: OrganizationBranchActivityDto[] }>(
          `/api/v1/organizations/${encodeURIComponent(organizationSlug)}/branch-activity?pageSize=100`,
        ).catch(() => ({ activities: [] })),
      ]);

      setOrg(orgRes.organization);
      setEditLogoUrl(orgRes.organization.logoUrl);
      if (options.syncSettingsForm) {
        setEditName(orgRes.organization.name);
        setEditSlug(orgRes.organization.slug);
        setEditContactEmail(orgRes.organization.billingProfile?.billingEmail ?? "");
        setEditContactPhone(orgRes.organization.billingProfile?.billingPhone ?? "");
        setEditStreetAddress(orgRes.organization.billingProfile?.streetAddress ?? "");
        setEditCity(orgRes.organization.billingProfile?.city ?? "");
        setEditStateOrRegion(orgRes.organization.billingProfile?.stateOrRegion ?? "");
        setEditStatus(orgRes.organization.status);
      }
      setDirectoryAccounts(dirRes.accounts);
      setOrgRoles(dirRes.roles);
      setBilling(billingRes);
      setPricingOverview(pricingRes);
      setDefaultSubdomain(domainRes.defaultSubdomain ?? null);
      setPlatformBaseDomain(domainRes.platformBaseDomain || "");
      setAllowCustomDomains(domainRes.allowCustomDomains);
      setDomains(domainRes.domains);
      setBranchActivities(activityRes.activities);
      if (billingRes?.periods[0]) {
        setCreditPeriodId(billingRes.periods[0].id);
      }
    },
    [organizationSlug],
  );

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
        await loadOrganizationDetail({ syncSettingsForm: true });
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(
          err instanceof ApiClientError ? err.message : "Failed to load organization workspace",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadOrganizationDetail, router]);

  const handleUploadOrgLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !org) return;
    setUploadingLogo(true);
    setError(null);
    setNotice(null);
    try {
      const payload = await readImageFileForUpload(file);
      const res = await apiFetch<{ logoUrl: string }>(`/api/v1/organizations/${org.id}/logo`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setEditLogoUrl(res.logoUrl);
      setNotice("School logo uploaded.");
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload school logo");
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveOrgLogo = async () => {
    if (!org) return;
    setUploadingLogo(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/organizations/${org.id}`, {
        method: "PATCH",
        body: JSON.stringify({ logoUrl: null }),
      });
      setEditLogoUrl(null);
      setNotice("School logo removed.");
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to remove school logo");
    } finally {
      setUploadingLogo(false);
    }
  };

  const executeSaveOrgSettings = async () => {
    if (!org) return;
    setSavingSettings(true);
    setError(null);
    setNotice(null);
    try {
      const trimmedSlug = editSlug.trim().toLowerCase();
      const res = await apiFetch<{ organization: { slug: string } }>(
        `/api/v1/organizations/${org.id}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            name: editName.trim(),
            ...(org.status === "SETUP" && trimmedSlug && trimmedSlug !== org.slug
              ? { slug: trimmedSlug }
              : {}),
            contactEmail: editContactEmail.trim() || null,
            contactPhone: editContactPhone.trim() || null,
            streetAddress: editStreetAddress.trim() || null,
            city: editCity.trim() || null,
            stateOrRegion: editStateOrRegion.trim() || null,
            status: editStatus,
          }),
        },
      );
      setNotice(`Organization settings updated (${editStatus}).`);
      setConfirmSaveSettingsOpen(false);
      if (res.organization.slug !== organizationSlug) {
        router.replace(`/platform/organizations/${res.organization.slug}?tab=settings`);
      } else {
        await loadOrganizationDetail({ syncSettingsForm: true });
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update organization");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveOrgSettingsForm = (e: FormEvent) => {
    e.preventDefault();
    if (!org) return;
    if (
      editStatus !== org.status &&
      (editStatus === "SUSPENDED" || editStatus === "ARCHIVED")
    ) {
      setConfirmSaveSettingsOpen(true);
      return;
    }
    void executeSaveOrgSettings();
  };

  const handleCreateBranch = async (e: FormEvent) => {
    e.preventDefault();
    if (!org) return;
    setError(null);
    setNotice(null);
    const derivedCode =
      (branchSlug.trim() || branchName.trim())
        .toUpperCase()
        .replace(/[^A-Z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 40) || "BRANCH";
    try {
      await apiFetch("/api/v1/branches", {
        method: "POST",
        body: JSON.stringify({
          organizationId: org.id,
          name: branchName,
          code: derivedCode.length >= 2 ? derivedCode : `${derivedCode}BR`,
          slug: branchSlug.toLowerCase(),
          ...(branchAddress ? { address: branchAddress } : {}),
          ...(branchPhone ? { phoneNumber: branchPhone } : {}),
          resultEntryMode: branchEntryMode,
          approvalMode: branchApprovalMode,
        }),
      });
      setNotice(`Branch "${branchName}" created inside ${org.name}.`);
      setCreateBranchOpen(false);
      setBranchName("");
      setBranchSlug("");
      setBranchSlugTouched(false);
      setBranchAddress("");
      setBranchPhone("");
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create branch");
    }
  };

  const handleConfirmToggleBranchStatus = async () => {
    if (!confirmBranchTarget) return;
    setError(null);
    setNotice(null);
    const nextStatus = confirmBranchTarget.status === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    try {
      await apiFetch(`/api/v1/branches/${confirmBranchTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(`Branch "${confirmBranchTarget.name}" set to ${nextStatus}.`);
      setConfirmBranchTarget(null);
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update branch status");
    }
  };

  const handleToggleAccountStatus = async (
    targetId: string,
    fullName: string,
    currentStatus: string,
  ) => {
    setError(null);
    setNotice(null);
    const nextStatus = currentStatus === "SUSPENDED" ? "ACTIVE" : "SUSPENDED";
    try {
      await apiFetch(`/api/v1/accounts/${targetId}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(`${fullName} account access set to ${nextStatus}.`);
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update account access");
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/accounts/${resetTarget.id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ password: resetTempPassword }),
      });
      setNotice(
        `Password updated for ${resetTarget.fullName} (${resetTarget.username}). Active sessions were revoked.`,
      );
      setResetTarget(null);
      setResetTempPassword("");
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to reset account password");
    }
  };

  const handleCreateOrgAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!org) return;
    setError(null);
    setNotice(null);
    if (newAdminPermKeys.length === 0) {
      setError("Select at least one permission for the organization user.");
      return;
    }
    try {
      const res = await apiFetch<{ account: { username: string; fullName: string } }>(
        "/api/v1/accounts",
        {
          method: "POST",
          body: JSON.stringify({
            fullName: newAdminName.trim(),
            ...(newAdminUsername.trim() ? { username: newAdminUsername.trim() } : {}),
            roleName: newAdminRoleName.trim() || "Organization Administrator",
            ...(newAdminEmail.trim() ? { email: newAdminEmail.trim() } : {}),
            password: newAdminTempPassword,
            scopeType: "ORGANIZATION",
            organizationId: org.id,
            permissionKeys: newAdminPermKeys,
          }),
        },
      );
      setNotice(`Provisioned Organization Admin ${res.account.fullName} (${res.account.username}).`);
      setAddOrgAdminOpen(false);
      setNewAdminName("");
      setNewAdminUsername("");
      setNewAdminRoleName("");
      setNewAdminEmail("");
      setNewAdminTempPassword("");
      setNewAdminPermKeys([]);
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create organization admin");
    }
  };

  const openEditScopedAdmin = (acc: {
    id: string;
    username: string;
    fullName: string;
    email: string | null;
    scopeType: "ORGANIZATION" | "BRANCH";
    accountRoles?: Array<{
      role: {
        id: string;
        name: string;
        rolePermissions?: Array<{ permission: { key: string } }>;
      };
    }>;
  }) => {
    const primaryRole = acc.accountRoles?.[0]?.role;
    const keys = Array.from(
      new Set(
        (acc.accountRoles ?? []).flatMap((ar) =>
          (ar.role.rolePermissions ?? []).map((rp) => rp.permission.key),
        ),
      ),
    );
    const nextRoleName =
      primaryRole?.name ??
      (acc.scopeType === "ORGANIZATION" ? "Organization Administrator" : "Branch Administrator");
    const sortedKeysKey = [...keys].sort().join(",");
    setEditOrgAccountTarget({
      id: acc.id,
      username: acc.username,
      scopeType: acc.scopeType,
    });
    setEditAccountFullName(acc.fullName);
    setEditAccountRoleName(nextRoleName);
    setEditAccountEmail(acc.email ?? "");
    setEditAccountPermKeys(keys);
    setEditAccountInitial({
      fullName: acc.fullName.trim(),
      roleName: nextRoleName.trim(),
      email: (acc.email ?? "").trim(),
      permKeysKey: sortedKeysKey,
    });
  };

  const handleSaveEditedScopedAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!editOrgAccountTarget) return;
    setError(null);
    setNotice(null);
    if (editAccountPermKeys.length === 0) {
      setError("Select at least one permission.");
      return;
    }
    try {
      await apiFetch(`/api/v1/accounts/${editOrgAccountTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          fullName: editAccountFullName.trim(),
          roleName: editAccountRoleName.trim(),
          email: editAccountEmail.trim() || null,
          permissionKeys: editAccountPermKeys,
        }),
      });
      setNotice(`Updated ${editAccountFullName.trim()} (${editOrgAccountTarget.username}).`);
      setEditOrgAccountTarget(null);
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update account");
    }
  };

  const handleSavePrivateAgreement = async (e: FormEvent) => {
    e.preventDefault();
    if (!org) return;
    setError(null);
    setNotice(null);
    try {
      const customUnitMinor = parseDecimalToMinor(agrAmountMajor);
      await apiFetch("/api/v1/saas/platform/pricing/agreements", {
        method: "POST",
        body: JSON.stringify({
          organizationId: org.id,
          pricingMode: "CUSTOM_UNIT_RATE",
          currencyCode: "NGN",
          customUnitMinor,
          internalNotes: agrNotes || undefined,
        }),
      });
      setAgrAmountMajor("");
      setAgrNotes("");
      setNotice(
        `Private per-student rate set to ${formatMinorCurrency(customUnitMinor, "NGN")} for ${org.name}.`,
      );
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save private pricing rate");
    }
  };

  const handleEndAgreement = async (e: FormEvent) => {
    e.preventDefault();
    if (!endAgreementId) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/saas/platform/pricing/agreements/${endAgreementId}/end`, {
        method: "POST",
        body: JSON.stringify({ endReason }),
      });
      setEndAgreementId(null);
      setEndReason("");
      setNotice("Private pricing ended. Organization reverted to the Standard Platform Rate.");
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to end private rate");
    }
  };

  const handleIssueCredit = async (e: FormEvent) => {
    e.preventDefault();
    if (!org) return;
    setError(null);
    setNotice(null);
    try {
      const amountMinor = parseDecimalToMinor(creditAmountMajor);
      await apiFetch("/api/v1/saas/platform/credits", {
        method: "POST",
        body: JSON.stringify({
          organizationId: org.id,
          organizationBillingPeriodId: creditPeriodId,
          ...(creditBranchId ? { branchId: creditBranchId } : {}),
          amountMinor,
          reason: creditReason,
        }),
      });
      setCreditAmountMajor("");
      setCreditReason("");
      setCreditBranchId("");
      setCreditModalOpen(false);
      setNotice("Manual billing credit issued and recorded on ledger.");
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to issue billing credit");
    }
  };

  const handleConfirmPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!confirmPaymentTarget) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/saas/platform/payments/${confirmPaymentTarget.id}/confirm`, {
        method: "POST",
        body: JSON.stringify({ verifiedEvidenceReference: evidenceRef }),
      });
      setConfirmPaymentTarget(null);
      setEvidenceRef("");
      setNotice("Payment confirmed and verified receipt issued.");
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to confirm payment");
    }
  };

  const handleFailPayment = async (paymentId: string) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/saas/platform/payments/${paymentId}/fail`, {
        method: "POST",
        body: JSON.stringify({ failureReason: "Settlement evidence not confirmed" }),
      });
      setNotice("Payment marked as failed.");
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update payment");
    }
  };

  const handlePeriodLifecycle = async (
    periodId: string,
    body: {
      simulationPreset?: "RESET_OPEN" | "SIMULATE_GRACE_PERIOD" | "SIMULATE_OVERDUE_RESTRICT";
      restrictAccess?: boolean;
      dueAt?: string | null;
      gracePeriodEndsAt?: string | null;
    },
    successMsg: string,
  ) => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/saas/platform/periods/${periodId}/access`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      setNotice(successMsg);
      await loadOrganizationDetail();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to update period lifecycle state",
      );
    }
  };

  const handleSavePeriodDates = async (periodId: string, displayName: string) => {
    setSavingPeriodDates(true);
    try {
      await handlePeriodLifecycle(
        periodId,
        {
          dueAt: periodDueDraft
            ? new Date(`${periodDueDraft}T00:00:00.000Z`).toISOString()
            : null,
          gracePeriodEndsAt: periodGraceDraft
            ? new Date(`${periodGraceDraft}T23:59:59.999Z`).toISOString()
            : null,
        },
        `Updated billing due and grace dates for ${displayName}.`,
      );
      setEditingPeriodId(null);
    } finally {
      setSavingPeriodDates(false);
    }
  };

  const handleCopyHost = (hostname: string) => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(`https://${hostname}`).then(() => {
      setCopiedHost(hostname);
      window.setTimeout(() => {
        setCopiedHost((prev) => (prev === hostname ? null : prev));
      }, 2000);
    });
  };

  const handleCreateDomain = async (e: FormEvent) => {
    e.preventDefault();
    if (!org) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        domain: OrganizationDomainDto;
        dnsInstructions: { txtHost: string; txtValue: string; cnameTarget: string } | null;
      }>(`/api/v1/organizations/${org.id}/domains`, {
        method: "POST",
        body: JSON.stringify({
          hostname: newHostname.trim().toLowerCase(),
          branchId: newDomainBranchId || null,
          isPrimary: newDomainPrimary,
        }),
      });
      if (res.dnsInstructions) {
        setDnsInstructions({ hostname: res.domain.hostname, ...res.dnsInstructions });
        setNotice(`Registered custom domain ${res.domain.hostname} (pending verification).`);
      } else {
        setDnsInstructions(null);
        setNotice(`Provisioned active platform subdomain ${res.domain.hostname}.`);
      }
      setAddDomainOpen(false);
      setNewHostname("");
      setNewDomainBranchId("");
      setNewDomainPrimary(false);
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to register custom domain");
    }
  };

  const handleRegenerateDomainToken = async (dom: OrganizationDomainDto) => {
    if (!org) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        domain: OrganizationDomainDto;
        dnsInstructions: { txtHost: string; txtValue: string; cnameTarget: string };
      }>(`/api/v1/organizations/${org.id}/domains/${dom.id}/regenerate-token`, {
        method: "POST",
      });
      setDnsInstructions({ hostname: res.domain.hostname, ...res.dnsInstructions });
      setNotice(`Generated a fresh DNS TXT verification token for ${res.domain.hostname}.`);
      await loadOrganizationDetail();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to regenerate verification token",
      );
    }
  };

  const handleReassignDomainBranch = async (dom: OrganizationDomainDto, nextBranchId: string) => {
    if (!org) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/organizations/${org.id}/domains/${dom.id}`, {
        method: "PATCH",
        body: JSON.stringify({ branchId: nextBranchId || null }),
      });
      setNotice(`Updated target routing for ${dom.hostname}.`);
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update domain target");
    }
  };

  const handleSetPrimaryDomain = async (dom: OrganizationDomainDto) => {
    if (!org) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/organizations/${org.id}/domains/${dom.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isPrimary: true }),
      });
      setNotice(`Set ${dom.hostname} as primary domain.`);
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update primary domain");
    }
  };

  const handleDeleteDomain = async () => {
    if (!org || !confirmDeleteDomain) return;
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/organizations/${org.id}/domains/${confirmDeleteDomain.id}`, {
        method: "DELETE",
      });
      setNotice(`Removed domain ${confirmDeleteDomain.hostname}.`);
      setConfirmDeleteDomain(null);
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to remove domain");
    }
  };

  const handleVerifyDomain = async (e: FormEvent) => {
    e.preventDefault();
    if (!org || !verifyTarget) return;
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ domain: OrganizationDomainDto; verifiedVia: string }>(
        `/api/v1/organizations/${org.id}/domains/${verifyTarget.id}/verify`,
        {
          method: "POST",
          body: JSON.stringify({
            ...(verifyTokenInput.trim() ? { verificationToken: verifyTokenInput.trim() } : {}),
            forceAdminApprove: verifyAdminApprove,
          }),
        },
      );
      setNotice(`Verified ${res.domain.hostname} (${res.verifiedVia}).`);
      setVerifyTarget(null);
      setVerifyTokenInput("");
      setVerifyAdminApprove(false);
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Domain verification failed");
    }
  };

  const handleToggleDomainActive = async (dom: OrganizationDomainDto) => {
    if (!org) return;
    setError(null);
    setNotice(null);
    const nextStatus = dom.status === "DISABLED" ? "ACTIVE" : "DISABLED";
    try {
      await apiFetch(`/api/v1/organizations/${org.id}/domains/${dom.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(`Domain ${dom.hostname} set to ${nextStatus}.`);
      await loadOrganizationDetail();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to update domain status");
    }
  };

  // Filtered directory & activity + unconditional pagination hooks
  const filteredDirectory = directoryAccounts.filter((acc) => {
    const { tier } = classifyAccountTier(acc);
    if (dirTierFilter !== "ALL" && tier !== dirTierFilter) return false;
    if (dirBranchFilter !== "ALL" && acc.branchId !== dirBranchFilter) return false;
    const q = dirSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      acc.fullName.toLowerCase().includes(q) ||
      acc.username.toLowerCase().includes(q) ||
      (acc.studentPortalAccount?.student.admissionNumber.toLowerCase().includes(q) ?? false)
    );
  });

  const filteredActivities = branchActivities.filter((ev) => {
    if (activityBranchFilter !== "ALL" && ev.branchId !== activityBranchFilter) return false;
    const q = activitySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      ev.action.toLowerCase().includes(q) ||
      ev.context.toLowerCase().includes(q) ||
      ev.branchName.toLowerCase().includes(q) ||
      ev.actorName.toLowerCase().includes(q)
    );
  });

  const branchesPagination = usePagination(org?.branches ?? [], 10);
  const directoryPagination = usePagination(filteredDirectory, 10);
  const activityPagination = usePagination(filteredActivities, 15);

  const orgAgreements =
    pricingOverview?.agreements.filter((a) => a.organizationId === org?.id) ?? [];
  const activeAgreement = orgAgreements.find((a) => a.status === "ACTIVE") ?? null;
  const activeStandardRate = pricingOverview?.standardRates.find((r) => r.status === "ACTIVE");

  const activeBranchesCount = org?.branches.filter((b) => b.status === "ACTIVE").length ?? 0;
  const suspendedBranchesCount =
    org?.branches.filter((b) => b.status !== "ACTIVE").length ?? 0;
  const totalTeachers =
    org?.branches.reduce((sum, b) => sum + b._count.teacherProfiles, 0) ?? 0;
  const totalStudents =
    org?.branches.reduce((sum, b) => sum + b._count.students, 0) ?? 0;
  const totalOutstandingMinor =
    billing?.periods.reduce((sum, p) => sum + p.outstandingBalanceMinor, 0) ?? 0;
  const totalPaymentsMinor =
    billing?.periods.reduce((sum, p) => sum + p.paymentsTotalMinor, 0) ?? 0;

  return (
    <AppShell activeNav="platform-orgs" account={account}>
      <PageHeader
        title={org?.name ?? "Organization Workspace"}
        subtitle={org ? org.slug : "Loading organization workspace..."}
        meta={
          org ? (
            <div className="flex items-center gap-3">
              {org.logoUrl && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={org.logoUrl}
                  alt={`${org.name} logo`}
                  className="w-12 h-12 rounded-[var(--radius-md)] object-cover border border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0"
                />
              )}
              <StatusBadge status={org.status} dot>
                {org.status}
              </StatusBadge>
            </div>
          ) : undefined
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/platform/organizations">
              <SecondaryButton type="button">
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>All Organizations</span>
              </SecondaryButton>
            </Link>
            <PrimaryButton
              type="button"
              onClick={() => {
                setActiveTab("branches");
                setCreateBranchOpen(true);
              }}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Branch</span>
            </PrimaryButton>
          </div>
        }
      />

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Campus Branches"
          value={org?.branches.length ?? 0}
          subtext={`${activeBranchesCount} active · ${suspendedBranchesCount} inactive`}
          icon={<School className="w-4 h-4" />}
        />
        <KpiCard
          label="Registered Students"
          value={totalStudents}
          subtext={`${totalTeachers} teacher(s) across branches`}
          icon={<GraduationCap className="w-4 h-4" />}
          tone="info"
        />
        <KpiCard
          label="Applicable Term Rate"
          value={
            billing?.applicablePricing
              ? formatMinorCurrency(billing.applicablePricing.unitPriceMinor, "NGN")
              : "Unconfigured"
          }
          subtext={activeAgreement ? "Private Negotiated Rate" : "Standard Platform Rate"}
          icon={<UserCheck className="w-4 h-4" />}
        />
        <KpiCard
          label="Outstanding Balance"
          value={formatMinorCurrency(totalOutstandingMinor, "NGN")}
          subtext={`Collected: ${formatMinorCurrency(totalPaymentsMinor, "NGN")}`}
          icon={<CreditCard className="w-4 h-4" />}
          tone={totalOutstandingMinor > 0 ? "warning" : "success"}
        />
      </section>

      {/* Required 7 Sections */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border-subtle)] pb-3">
        {(
          [
            { id: "overview", label: "Overview" },
            { id: "branches", label: `Branches (${org?.branches.length ?? 0})` },
            { id: "people", label: `People & Access (${directoryAccounts.length})` },
            { id: "billing", label: `Billing (${billing?.periods.length ?? 0})` },
            { id: "domains", label: `Domains (${domains.length})` },
            { id: "settings", label: "Settings" },
            { id: "activity", label: `Organization Activity (${branchActivities.length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`px-3.5 py-1.5 rounded-[var(--radius-md)] text-xs font-semibold transition-colors ${
              activeTab === tab.id
                ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)]"
                : "bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <InlineLoadingState label="Loading organization workspace..." />
      ) : !org ? (
        <EmptyState
          icon={<Building2 className="w-5 h-5" />}
          title="Organization not found"
          description="Return to the Organizations directory and choose a valid tenant."
        />
      ) : (
        <>
          {/* 1. OVERVIEW */}
          {activeTab === "overview" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <SectionCard
                  title="Organization Summary & Owner"
                  description={`Registered on ${org.createdAt.slice(0, 10)} · Slug: ${org.slug}`}
                  className="lg:col-span-6"
                >
                  <div className="space-y-3 text-xs">
                    <div className="flex justify-between py-1.5 border-b border-[var(--border-subtle)]">
                      <span className="text-[var(--text-muted)]">Lifecycle Status</span>
                      <StatusBadge status={org.status} dot>
                        {org.status}
                      </StatusBadge>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[var(--border-subtle)]">
                      <span className="text-[var(--text-muted)]">Organization Owners / Admins</span>
                      <span className="font-semibold">
                        {org.userAccounts.map((u) => u.fullName).join(", ") ||
                          "None"}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5 border-b border-[var(--border-subtle)]">
                      <span className="text-[var(--text-muted)]">Total Staff &amp; Portal Accounts</span>
                      <span className="font-mono-tabular font-semibold">
                        {directoryAccounts.length}
                      </span>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <span className="text-[var(--text-muted)]">Active Branches / Total</span>
                      <span className="font-mono-tabular font-semibold">
                        {activeBranchesCount} / {org.branches.length}
                      </span>
                    </div>
                  </div>
                </SectionCard>

                <SectionCard
                  title="Recent Organization Activity"
                  description="Latest organization-wide and branch actions recorded for this tenant."
                  className="lg:col-span-6"
                  noPadding
                  actions={
                    <SecondaryButton
                      type="button"
                      onClick={() => setActiveTab("activity")}
                      className="py-1 px-2.5 text-xs"
                    >
                      <span>View All</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </SecondaryButton>
                  }
                >
                  {branchActivities.length === 0 ? (
                    <div className="p-5 text-xs text-[var(--text-muted)]">
                      No organization activity recorded yet.
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border-subtle)]">
                      {branchActivities.slice(0, 5).map((ev) => (
                        <div key={ev.id} className="px-5 py-3 text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold">{ev.branchName}</span>
                            <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                              {new Date(ev.occurredAt).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-[var(--text-muted)]">{ev.context}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </SectionCard>
              </div>

              <SectionCard
                title={`Branch Summary (${org.branches.length})`}
                description="Select any branch to open its dedicated 10-section Branch Detail workspace."
                noPadding
                actions={
                  <SecondaryButton
                    type="button"
                    onClick={() => setActiveTab("branches")}
                    className="py-1 px-2.5 text-xs"
                  >
                    Manage Branches
                  </SecondaryButton>
                }
              >
                {org.branches.length === 0 ? (
                  <EmptyState
                    icon={<School className="w-5 h-5" />}
                    title="No branches yet"
                    description="Create a branch inside this organization or let the Organization Owner configure campuses."
                  />
                ) : (
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Branch</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Teachers</th>
                        <th className="px-4 py-3 text-right">Students</th>
                        <th className="px-5 py-3 text-right">Workspace</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {org.branches.slice(0, 6).map((b) => (
                        <tr key={b.id} className="hover:bg-[var(--bg-surface-container)]/40">
                          <td className="px-5 py-3">
                            <Link
                              href={`/platform/organizations/${org.slug}/branches/${b.slug}`}
                              className="font-semibold hover:underline"
                            >
                              {b.name}
                            </Link>
                            <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                              {b.code} · {b.slug}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge status={b.status} dot>
                              {b.status}
                            </StatusBadge>
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular">
                            {b._count.teacherProfiles}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-tabular">
                            {b._count.students}
                          </td>
                          <td className="px-5 py-3 text-right">
                            <Link href={`/platform/organizations/${org.slug}/branches/${b.slug}`}>
                              <SecondaryButton type="button" className="py-1 px-2.5 text-[11px]">
                                <span>View Branch</span>
                                <ArrowRight className="w-3 h-3" />
                              </SecondaryButton>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </SectionCard>
            </div>
          )}

          {/* 2. BRANCHES */}
          {activeTab === "branches" && (
            <SectionCard
              title={`Campus Branches (${org.branches.length})`}
              description="Create branches within this organization, toggle branch lifecycle status, or open the dedicated Branch Detail workspace."
              noPadding
              actions={
                <PrimaryButton
                  type="button"
                  onClick={() => setCreateBranchOpen(true)}
                  className="py-1.5 px-3 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create Branch</span>
                </PrimaryButton>
              }
            >
              {org.branches.length === 0 ? (
                <EmptyState
                  icon={<School className="w-5 h-5" />}
                  title="No branches provisioned yet"
                  description="Click Create Branch above to add a campus under this organization."
                />
              ) : (
                <>
                  <table className="w-full text-left border-collapse text-sm">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Branch</th>
                        <th className="px-4 py-3 hidden md:table-cell">Location</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right hidden sm:table-cell">Teachers</th>
                        <th className="px-4 py-3 text-right">Students</th>
                        <th className="px-4 py-3 text-right hidden lg:table-cell">Staff Accounts</th>
                        <th className="px-5 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {branchesPagination.paginatedItems.map((branch) => (
                        <tr key={branch.id} className="hover:bg-[var(--bg-surface-container)]/40">
                          <td className="px-5 py-3.5">
                            <Link
                              href={`/platform/organizations/${org.slug}/branches/${branch.slug}`}
                              className="font-semibold hover:underline"
                            >
                              {branch.name}
                            </Link>
                            <p className="text-xs font-mono-tabular text-[var(--text-muted)]">
                              {branch.code} · {branch.slug}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 text-xs text-[var(--text-muted)] hidden md:table-cell">
                            {branch.address ?? "—"}
                          </td>
                          <td className="px-4 py-3.5">
                            <StatusBadge status={branch.status} dot>
                              {branch.status}
                            </StatusBadge>
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono-tabular hidden sm:table-cell">
                            {branch._count.teacherProfiles}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono-tabular">
                            {branch._count.students}
                          </td>
                          <td className="px-4 py-3.5 text-right font-mono-tabular hidden lg:table-cell">
                            {branch._count.userAccounts}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <SecondaryButton
                                type="button"
                                onClick={() =>
                                  setConfirmBranchTarget({
                                    id: branch.id,
                                    name: branch.name,
                                    status: branch.status,
                                  })
                                }
                                className="py-1 px-2.5 text-[11px]"
                              >
                                {branch.status === "SUSPENDED" ? "Activate" : "Suspend"}
                              </SecondaryButton>
                              <Link
                                href={`/platform/organizations/${org.slug}/branches/${branch.slug}`}
                              >
                                <PrimaryButton type="button" className="py-1 px-2.5 text-[11px]">
                                  <span>View Branch</span>
                                  <ArrowRight className="w-3 h-3" />
                                </PrimaryButton>
                              </Link>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <TablePagination
                    page={branchesPagination.page}
                    pageSize={branchesPagination.pageSize}
                    totalItems={branchesPagination.totalItems}
                    totalPages={branchesPagination.totalPages}
                    startItem={branchesPagination.startItem}
                    endItem={branchesPagination.endItem}
                    onPageChange={branchesPagination.setPage}
                    onPageSizeChange={branchesPagination.setPageSize}
                  />
                </>
              )}
            </SectionCard>
          )}

          {/* 3. PEOPLE & ACCESS */}
          {activeTab === "people" && (
            <div className="space-y-6">
              <SectionCard
                title={`Organization Owners & Admins (${org.userAccounts.length})`}
                description="Organization-level accounts authorized for branch provisioning and consolidated billing."
                noPadding
                actions={
                  <PrimaryButton
                    type="button"
                    onClick={() => {
                      setNewAdminName("");
                      setNewAdminRoleName("Organization Administrator");
                      setNewAdminEmail("");
                      setNewAdminTempPassword("");
                      setNewAdminPermKeys([]);
                      setAddOrgAdminOpen(true);
                    }}
                    className="py-1.5 px-3 text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Org Admin</span>
                  </PrimaryButton>
                }
              >
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="px-5 py-2.5">Name / Username</th>
                      <th className="px-4 py-2.5 hidden sm:table-cell">Contact</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-5 py-2.5 text-right">Access Controls</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {org.userAccounts.map((u) => (
                      <tr key={u.id}>
                        <td className="px-5 py-3">
                          <p className="font-semibold text-sm">{u.fullName}</p>
                          <p className="font-mono-tabular text-[var(--text-muted)]">{u.username}</p>
                        </td>
                        <td className="px-4 py-3 text-[var(--text-muted)] hidden sm:table-cell">
                          <p className="font-medium text-[var(--text-primary)]">
                            {u.accountRoles?.map((ar) => ar.role.name).join(", ") || "Organization Admin"}
                          </p>
                          <p>
                            {u.email ?? "No email"}
                            {u.accountRoles?.[0]?.role.rolePermissions
                              ? ` · ${u.accountRoles[0].role.rolePermissions.length} perms`
                              : ""}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={u.status} dot>
                            {u.status}
                          </StatusBadge>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <SecondaryButton
                              type="button"
                              onClick={() =>
                                openEditScopedAdmin({
                                  id: u.id,
                                  username: u.username,
                                  fullName: u.fullName,
                                  email: u.email,
                                  scopeType: "ORGANIZATION",
                                  accountRoles: u.accountRoles,
                                })
                              }
                              className="py-1 px-2 text-[11px]"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Edit</span>
                            </SecondaryButton>
                            <SecondaryButton
                              type="button"
                              onClick={() =>
                                void handleToggleAccountStatus(u.id, u.fullName, u.status)
                              }
                              className="py-1 px-2 text-[11px]"
                            >
                              {u.status === "SUSPENDED" ? "Activate" : "Suspend"}
                            </SecondaryButton>
                            <SecondaryButton
                              type="button"
                              onClick={() =>
                                setResetTarget({
                                  id: u.id,
                                  fullName: u.fullName,
                                  username: u.username,
                                })
                              }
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
              </SectionCard>

              <SectionCard
                title={`Full Organization People Directory (${filteredDirectory.length})`}
                description="All scoped accounts across Organization Admins, Branch Heads, Teachers, and Student Portal users."
                noPadding
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={dirTierFilter}
                      onChange={(e) => setDirTierFilter(e.target.value as AccountTierFilter)}
                      className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                    >
                      <option value="ALL">All Tiers</option>
                      <option value="ORGANIZATION">Organization Admins</option>
                      <option value="BRANCH_ADMIN">Branch Heads &amp; Staff</option>
                      <option value="TEACHER">Teachers</option>
                      <option value="STUDENT">Student Portal Accounts</option>
                    </select>
                    <select
                      value={dirBranchFilter}
                      onChange={(e) => setDirBranchFilter(e.target.value)}
                      className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                    >
                      <option value="ALL">All Branches</option>
                      {org.branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={dirSearch}
                        onChange={(e) => setDirSearch(e.target.value)}
                        placeholder="Search name or username..."
                        className="pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs w-48"
                      />
                    </div>
                  </div>
                }
              >
                {filteredDirectory.length === 0 ? (
                  <EmptyState
                    icon={<ShieldCheck className="w-5 h-5" />}
                    title="No matching accounts"
                    description="Adjust your tier, branch, or search filter."
                  />
                ) : (
                  <>
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                        <tr>
                          <th className="px-5 py-3">Account</th>
                          <th className="px-4 py-3 hidden sm:table-cell">Tier / Role</th>
                          <th className="px-4 py-3 hidden md:table-cell">Branch</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-5 py-3 text-right">Controls</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {directoryPagination.paginatedItems.map((acc) => {
                          const { label } = classifyAccountTier(acc);
                          return (
                            <tr key={acc.id} className="hover:bg-[var(--bg-surface-container)]/40">
                              <td className="px-5 py-3">
                                <p className="font-semibold text-sm">{acc.fullName}</p>
                                <p className="font-mono-tabular text-[var(--text-muted)]">
                                  {acc.username}
                                  {acc.studentPortalAccount
                                    ? ` · ${acc.studentPortalAccount.student.admissionNumber}`
                                    : ""}
                                </p>
                              </td>
                              <td className="px-4 py-3 hidden sm:table-cell">
                                <p className="font-medium">{label}</p>
                                <p className="text-[11px] text-[var(--text-muted)]">
                                  {acc.accountRoles.map((ar) => ar.role.name).join(", ") || "—"}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-[var(--text-muted)] hidden md:table-cell">
                                {acc.branch ? (
                                  <Link
                                    href={`/platform/organizations/${org.slug}/branches/${acc.branch.slug}`}
                                    className="hover:underline"
                                  >
                                    {acc.branch.name}
                                  </Link>
                                ) : (
                                  "Organization Root"
                                )}
                              </td>
                              <td className="px-4 py-3">
                                <StatusBadge status={acc.status} dot>
                                  {acc.status}
                                </StatusBadge>
                              </td>
                              <td className="px-5 py-3 text-right">
                                <div className="inline-flex flex-wrap justify-end gap-1.5">
                                  {!acc.teacherProfile && !acc.studentPortalAccount && (
                                    <SecondaryButton
                                      type="button"
                                      onClick={() => openEditScopedAdmin(acc)}
                                      className="py-1 px-2 text-[11px]"
                                    >
                                      <Pencil className="w-3 h-3" />
                                      <span>Edit</span>
                                    </SecondaryButton>
                                  )}
                                  <SecondaryButton
                                    type="button"
                                    onClick={() =>
                                      void handleToggleAccountStatus(
                                        acc.id,
                                        acc.fullName,
                                        acc.status,
                                      )
                                    }
                                    className="py-1 px-2 text-[11px]"
                                  >
                                    {acc.status === "SUSPENDED" ? "Activate" : "Suspend"}
                                  </SecondaryButton>
                                  <SecondaryButton
                                    type="button"
                                    onClick={() =>
                                      setResetTarget({
                                        id: acc.id,
                                        fullName: acc.fullName,
                                        username: acc.username,
                                      })
                                    }
                                    className="py-1 px-2 text-[11px]"
                                  >
                                    Reset Pwd
                                  </SecondaryButton>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <TablePagination
                      page={directoryPagination.page}
                      pageSize={directoryPagination.pageSize}
                      totalItems={directoryPagination.totalItems}
                      totalPages={directoryPagination.totalPages}
                      startItem={directoryPagination.startItem}
                      endItem={directoryPagination.endItem}
                      onPageChange={directoryPagination.setPage}
                      onPageSizeChange={directoryPagination.setPageSize}
                    />
                  </>
                )}
              </SectionCard>
            </div>
          )}

          {/* 4. BILLING (Term Billing + Single-Mode Private Rate) */}
          {activeTab === "billing" && (
            <div className="space-y-6">
              {/* Single-mode NGN Private Pricing */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <SectionCard
                  title="Negotiated Per-Student Rate (₦)"
                  description="Applies strictly to future term enrollments for this organization."
                  className="lg:col-span-5"
                >
                  <form onSubmit={handleSavePrivateAgreement} className="space-y-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">
                        Custom Per-Student Term Rate (₦)
                      </label>
                      <input
                        type="text"
                        required
                        value={agrAmountMajor}
                        onChange={(e) => setAgrAmountMajor(e.target.value)}
                        placeholder="Enter custom unit rate"
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Internal Notes (Optional)</label>
                      <input
                        type="text"
                        value={agrNotes}
                        onChange={(e) => setAgrNotes(e.target.value)}
                        placeholder="Contract approval notes..."
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      />
                    </div>
                    <PrimaryButton type="submit" disabled={!agrAmountMajor.trim()} className="w-full">
                      Save Private Pricing Rate
                    </PrimaryButton>
                  </form>
                </SectionCard>

                <SectionCard
                  title="Active Organization Pricing"
                  description="Rate applied automatically as students register for academic terms."
                  className="lg:col-span-7"
                  actions={
                    billing && billing.periods.length > 0 ? (
                      <SecondaryButton
                        type="button"
                        onClick={() => setCreditModalOpen(true)}
                        className="py-1 px-2.5 text-xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Issue Manual Credit</span>
                      </SecondaryButton>
                    ) : undefined
                  }
                >
                  {activeAgreement ? (
                    <div className="p-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm">Private Organization Rate</span>
                          <StatusBadge status="ACTIVE">ACTIVE</StatusBadge>
                        </div>
                        <p className="text-2xl font-bold font-mono-tabular mt-1">
                          {formatMinorCurrency(
                            activeAgreement.customUnitMinor ??
                              billing?.applicablePricing?.unitPriceMinor ??
                              0,
                            "NGN",
                          )}
                        </p>
                        <p className="text-[var(--text-muted)] mt-1">
                          Set by {activeAgreement.createdBy.fullName} ({activeAgreement.createdBy.username}) on{" "}
                          {activeAgreement.effectiveFrom.slice(0, 10)}
                          {activeAgreement.internalNotes
                            ? ` · ${activeAgreement.internalNotes}`
                            : ""}
                        </p>
                      </div>
                      <SecondaryButton
                        type="button"
                        onClick={() => setEndAgreementId(activeAgreement.id)}
                      >
                        End Private Rate
                      </SecondaryButton>
                    </div>
                  ) : (
                    <div className="p-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-sm">Global Standard Rate</span>
                        <StatusBadge status="ACTIVE">DEFAULT</StatusBadge>
                      </div>
                      <p className="text-xl font-bold font-mono-tabular">
                        {activeStandardRate
                          ? formatMinorCurrency(activeStandardRate.unitAmountMinor, "NGN")
                          : "Unconfigured"}
                      </p>
                      <p className="text-[var(--text-muted)]">
                        No private rate override active. Using platform standard per-student term
                        rate.
                      </p>
                    </div>
                  )}
                </SectionCard>
              </div>

              {billing && billing.periods.length === 0 ? (
                <EmptyState
                  icon={<CreditCard className="w-5 h-5" />}
                  title="No billing periods recorded yet"
                  description="Consolidated term charges appear automatically once branches activate terms with enrolled students."
                />
              ) : billing ? (
                (() => {
                  const effectivePeriodIds =
                    selectedBillingPeriodIds.length > 0
                      ? selectedBillingPeriodIds
                      : billing.periods.filter((p) => p.outstandingBalanceMinor > 0).length > 0
                        ? billing.periods
                            .filter((p) => p.outstandingBalanceMinor > 0)
                            .map((p) => p.id)
                        : [billing.periods[0].id];
                  const selectedSet = new Set(effectivePeriodIds);
                  const visiblePeriods = billing.periods.filter((p) => selectedSet.has(p.id));
                  const totalStudentTerms = visiblePeriods.reduce(
                    (s, p) => s + p.registeredStudentsCount,
                    0,
                  );
                  const totalCharges = visiblePeriods.reduce(
                    (s, p) => s + p.chargesTotalMinor,
                    0,
                  );
                  const totalCredits = visiblePeriods.reduce(
                    (s, p) => s + p.creditsTotalMinor,
                    0,
                  );
                  const totalPayments = visiblePeriods.reduce(
                    (s, p) => s + p.paymentsTotalMinor,
                    0,
                  );
                  const totalOutstanding = visiblePeriods.reduce(
                    (s, p) => s + p.outstandingBalanceMinor,
                    0,
                  );
                  const currencyCode = billing.periods[0]?.currencyCode ?? "NGN";

                  return (
                    <div className="space-y-4">
                      <SectionCard
                        title="Term Billing Calculator"
                        description="Toggle terms below to calculate total outstanding across selected billing periods."
                      >
                        <div className="space-y-4">
                          <BillingTermToggleBar
                            periods={billing.periods}
                            selectedPeriodIds={effectivePeriodIds}
                            onTogglePeriod={(pid) =>
                              setSelectedBillingPeriodIds((prev) => {
                                const base = prev.length > 0 ? prev : effectivePeriodIds;
                                return base.includes(pid)
                                  ? base.filter((id) => id !== pid)
                                  : [...base, pid];
                              })
                            }
                            onSelectAll={() =>
                              setSelectedBillingPeriodIds(billing.periods.map((p) => p.id))
                            }
                            onSelectUnpaid={() => {
                              const unpaid = billing.periods
                                .filter((p) => p.outstandingBalanceMinor > 0)
                                .map((p) => p.id);
                              setSelectedBillingPeriodIds(
                                unpaid.length > 0 ? unpaid : [billing.periods[0].id],
                              );
                            }}
                          />
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                            <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50">
                              <span className="text-[var(--text-muted)]">Student-Terms</span>
                              <p className="font-mono-tabular font-bold text-sm mt-1">
                                {totalStudentTerms}
                              </p>
                            </div>
                            <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50">
                              <span className="text-[var(--text-muted)]">Total Charges</span>
                              <p className="font-mono-tabular font-bold text-sm mt-1">
                                {formatMinorCurrency(totalCharges, currencyCode)}
                              </p>
                            </div>
                            <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50">
                              <span className="text-[var(--text-muted)]">Credits</span>
                              <p className="font-mono-tabular font-bold text-sm mt-1">
                                {formatMinorCurrency(totalCredits, currencyCode)}
                              </p>
                            </div>
                            <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50">
                              <span className="text-[var(--text-muted)]">Payments</span>
                              <p className="font-mono-tabular font-bold text-sm mt-1">
                                {formatMinorCurrency(totalPayments, currencyCode)}
                              </p>
                            </div>
                            <div className="p-3 rounded-[var(--radius-md)] border border-[var(--brand-primary)]/40 bg-[var(--bg-surface-container)]/50 col-span-2 sm:col-span-1">
                              <span className="text-[var(--text-muted)]">Total Outstanding</span>
                              <p className="font-mono-tabular font-bold text-sm mt-1 text-[var(--brand-primary)]">
                                {formatMinorCurrency(totalOutstanding, currencyCode)}
                              </p>
                            </div>
                          </div>
                        </div>
                      </SectionCard>

                      {visiblePeriods.map((period) => (
                        <SectionCard
                          key={period.id}
                          title={period.displayName}
                          description={`Period Code: ${period.periodCode} · Registered Students: ${period.registeredStudentsCount}`}
                          actions={<StatusBadge status={period.status}>{period.status}</StatusBadge>}
                        >
                          <div className="space-y-5">
                            <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40 space-y-3 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex flex-wrap items-center gap-4 text-[var(--text-muted)]">
                                  <span className="inline-flex items-center gap-1.5">
                                    <Clock className="w-3.5 h-3.5" />
                                    Due:{" "}
                                    <strong className="font-mono-tabular text-[var(--text-primary)]">
                                      {period.dueAt ? period.dueAt.slice(0, 10) : "Unset"}
                                    </strong>
                                  </span>
                                  <span>
                                    Grace Ends:{" "}
                                    <strong className="font-mono-tabular text-[var(--text-primary)]">
                                      {period.gracePeriodEndsAt
                                        ? period.gracePeriodEndsAt.slice(0, 10)
                                        : "Unset"}
                                    </strong>
                                  </span>
                                  {period.needsTermDateSync && (
                                    <StatusBadge tone="warning">Term Dates Differ</StatusBadge>
                                  )}
                                  {period.accessRestrictedAt && (
                                    <span className="inline-flex items-center gap-1 text-[var(--status-danger)] font-semibold">
                                      <AlertTriangle className="w-3.5 h-3.5" />
                                      Restricted {period.accessRestrictedAt.slice(0, 10)}
                                    </span>
                                  )}
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  <SecondaryButton
                                    type="button"
                                    onClick={() => {
                                      if (editingPeriodId === period.id) {
                                        setEditingPeriodId(null);
                                      } else {
                                        setEditingPeriodId(period.id);
                                        setPeriodDueDraft(
                                          period.dueAt
                                            ? period.dueAt.slice(0, 10)
                                            : (period.termExpectedDueAt?.slice(0, 10) ?? ""),
                                        );
                                        setPeriodGraceDraft(
                                          period.gracePeriodEndsAt
                                            ? period.gracePeriodEndsAt.slice(0, 10)
                                            : (period.termExpectedGraceEndsAt?.slice(0, 10) ?? ""),
                                        );
                                      }
                                    }}
                                    className="py-1 px-2.5 text-[11px]"
                                  >
                                    {editingPeriodId === period.id
                                      ? "Close Date Editor"
                                      : "Adjust Grace / Dates"}
                                  </SecondaryButton>
                                  <SecondaryButton
                                    type="button"
                                    disabled={period.outstandingBalanceMinor === 0}
                                    disabledReason="Period is already fully settled."
                                    onClick={() =>
                                      void handlePeriodLifecycle(
                                        period.id,
                                        { simulationPreset: "SIMULATE_GRACE_PERIOD" },
                                        `${period.displayName} moved into Grace Period (result viewing & downloads locked across organization).`,
                                      )
                                    }
                                    className="py-1 px-2.5 text-[11px]"
                                  >
                                    Simulate Grace (Lock Results)
                                  </SecondaryButton>
                                  <SecondaryButton
                                    type="button"
                                    disabled={period.outstandingBalanceMinor === 0}
                                    disabledReason="Period is already fully settled."
                                    onClick={() =>
                                      void handlePeriodLifecycle(
                                        period.id,
                                        { simulationPreset: "SIMULATE_OVERDUE_RESTRICT" },
                                        `${period.displayName} marked Overdue & Restricted (results, admissions, and activations locked).`,
                                      )
                                    }
                                    className="py-1 px-2.5 text-[11px]"
                                  >
                                    Simulate Overdue &amp; Restrict
                                  </SecondaryButton>
                                  {period.needsTermDateSync && (
                                    <SecondaryButton
                                      type="button"
                                      onClick={() =>
                                        void handlePeriodLifecycle(
                                          period.id,
                                          { simulationPreset: "RESET_OPEN" },
                                          `${period.displayName} synced to configured term dates.`,
                                        )
                                      }
                                      className="py-1 px-2.5 text-[11px]"
                                    >
                                      Sync to Term Dates
                                    </SecondaryButton>
                                  )}
                                </div>
                              </div>

                              {editingPeriodId === period.id && (
                                <div className="pt-3 border-t border-[var(--border-subtle)] grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                                  <div className="md:col-span-3 space-y-1">
                                    <label className="text-[11px] font-semibold block">
                                      Due Date (Grace Starts)
                                    </label>
                                    <input
                                      type="date"
                                      value={periodDueDraft}
                                      onChange={(e) => setPeriodDueDraft(e.target.value)}
                                      className="w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                                    />
                                  </div>
                                  <div className="md:col-span-3 space-y-1">
                                    <label className="text-[11px] font-semibold block">
                                      Grace Ends (Overdue Lock)
                                    </label>
                                    <input
                                      type="date"
                                      value={periodGraceDraft}
                                      onChange={(e) => setPeriodGraceDraft(e.target.value)}
                                      className="w-full px-2.5 py-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                                    />
                                  </div>
                                  <div className="md:col-span-4 flex flex-wrap gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPeriodGraceDraft((prev) =>
                                          shiftIsoDateInput(prev || periodDueDraft, 7),
                                        )
                                      }
                                      className="px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] text-[11px] font-medium"
                                    >
                                      +7d Grace
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPeriodGraceDraft((prev) =>
                                          shiftIsoDateInput(prev || periodDueDraft, 14),
                                        )
                                      }
                                      className="px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] text-[11px] font-medium"
                                    >
                                      +14d Grace
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPeriodGraceDraft((prev) =>
                                          shiftIsoDateInput(prev || periodDueDraft, -7),
                                        )
                                      }
                                      className="px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] text-[11px] font-medium"
                                    >
                                      -7d Grace
                                    </button>
                                  </div>
                                  <div className="md:col-span-2 flex justify-end gap-2">
                                    <PrimaryButton
                                      type="button"
                                      disabled={savingPeriodDates}
                                      onClick={() =>
                                        void handleSavePeriodDates(period.id, period.displayName)
                                      }
                                      className="py-1.5 px-3 text-[11px]"
                                    >
                                      {savingPeriodDates ? "Saving..." : "Save Dates"}
                                    </PrimaryButton>
                                  </div>
                                </div>
                              )}
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                              <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50">
                                <span className="text-[var(--text-muted)]">Charges</span>
                                <p className="font-mono-tabular font-bold text-sm mt-1">
                                  {formatMinorCurrency(period.chargesTotalMinor, period.currencyCode)}
                                </p>
                              </div>
                              <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50">
                                <span className="text-[var(--text-muted)]">Credits</span>
                                <p className="font-mono-tabular font-bold text-sm mt-1">
                                  {formatMinorCurrency(period.creditsTotalMinor, period.currencyCode)}
                                </p>
                              </div>
                              <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50">
                                <span className="text-[var(--text-muted)]">Payments</span>
                                <p className="font-mono-tabular font-bold text-sm mt-1">
                                  {formatMinorCurrency(period.paymentsTotalMinor, period.currencyCode)}
                                </p>
                              </div>
                              <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50">
                                <span className="text-[var(--text-muted)]">Outstanding</span>
                                <p className="font-mono-tabular font-bold text-sm mt-1">
                                  {formatMinorCurrency(
                                    period.outstandingBalanceMinor,
                                    period.currencyCode,
                                  )}
                                </p>
                              </div>
                            </div>

                            {period.branchBreakdown.length > 0 && (
                              <div className="space-y-2">
                                <p className="text-xs font-semibold">Branch Charge Breakdown</p>
                                <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] overflow-hidden">
                                  <table className="w-full text-left border-collapse text-xs">
                                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                                      <tr>
                                        <th className="px-4 py-2">Branch / Term</th>
                                        <th className="px-4 py-2 text-right">Billed Students</th>
                                        <th className="px-4 py-2 text-right">Active</th>
                                        <th className="px-4 py-2 text-right">Withdrawn</th>
                                        <th className="px-4 py-2 text-right">Total Charges</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-[var(--border-subtle)]">
                                      {period.branchBreakdown.map((b) => (
                                        <tr key={`${b.branchId}-${b.academicTermId}`}>
                                          <td className="px-4 py-2.5">
                                            <span className="font-semibold">{b.branchName}</span> ·{" "}
                                            <span className="text-[var(--text-muted)]">
                                              {b.academicTermName}
                                            </span>
                                          </td>
                                          <td className="px-4 py-2.5 text-right font-mono-tabular">
                                            {b.billedStudentCount}
                                          </td>
                                          <td className="px-4 py-2.5 text-right font-mono-tabular">
                                            {b.activeEnrollmentCount}
                                          </td>
                                          <td className="px-4 py-2.5 text-right font-mono-tabular">
                                            {b.withdrawnEnrollmentCount}
                                          </td>
                                          <td className="px-4 py-2.5 text-right font-mono-tabular font-semibold">
                                            {formatMinorCurrency(b.chargesTotalMinor, period.currencyCode)}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </div>
                            )}

                            {period.payments.length > 0 && (
                              <div className="space-y-2">
                                <p className="text-xs font-semibold">Payment Verifications</p>
                                {period.payments.map((pay) => (
                                  <div
                                    key={pay.id}
                                    className="p-3 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)]/40 border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2 text-xs"
                                  >
                                    <div>
                                      <span className="font-mono-tabular font-semibold">
                                        {pay.paymentReference}
                                      </span>{" "}
                                      · {formatMinorCurrency(pay.amountMinor, pay.currencyCode)} ·{" "}
                                      <StatusBadge status={pay.status}>{pay.status}</StatusBadge>
                                      {pay.verifiedEvidenceReference && (
                                        <span className="ml-2 font-mono-tabular text-[var(--text-muted)]">
                                          Evidence: {pay.verifiedEvidenceReference}
                                        </span>
                                      )}
                                    </div>
                                    {pay.status === "PENDING" && (
                                      <div className="flex gap-2">
                                        <PrimaryButton
                                          type="button"
                                          onClick={() =>
                                            setConfirmPaymentTarget({
                                              id: pay.id,
                                              ref: pay.paymentReference,
                                              amountMinor: pay.amountMinor,
                                              currencyCode: pay.currencyCode,
                                            })
                                          }
                                          className="py-1 px-2.5 text-[11px]"
                                        >
                                          <CheckCircle2 className="w-3 h-3" />
                                          <span>Confirm Verified</span>
                                        </PrimaryButton>
                                        <SecondaryButton
                                          type="button"
                                          onClick={() => void handleFailPayment(pay.id)}
                                          className="py-1 px-2.5 text-[11px]"
                                        >
                                          <XCircle className="w-3 h-3" />
                                          <span>Mark Failed</span>
                                        </SecondaryButton>
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}

                            {period.credits.length > 0 && (
                              <div className="space-y-2">
                                <p className="text-xs font-semibold">Issued Manual Credits</p>
                                <div className="space-y-1.5 text-xs">
                                  {period.credits.map((c) => (
                                    <div
                                      key={c.id}
                                      className="p-2.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] flex flex-wrap justify-between gap-2"
                                    >
                                      <div>
                                        <span className="font-semibold">
                                          {formatMinorCurrency(c.amountMinor, c.currencyCode)}
                                        </span>
                                        {c.branch ? ` · ${c.branch.name}` : ""} — {c.reason}
                                      </div>
                                      <span className="text-[var(--text-muted)] font-mono-tabular">
                                        {c.issuedAt.slice(0, 10)}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {period.ledgerEntries.length > 0 && (
                              <CollapsibleLedgerSection entries={period.ledgerEntries} />
                            )}
                          </div>
                        </SectionCard>
                      ))}
                    </div>
                  );
                })()
              ) : null}
            </div>
          )}

          {/* 5. DOMAINS */}
          {activeTab === "domains" && (
            <div className="space-y-6">
              <SectionCard
                title="Default Platform Subdomain"
                description="Single organization portal subdomain for schools without their own custom domain. Branch-specific subdomains require a school-owned custom domain."
              >
                {defaultSubdomain ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-mono-tabular text-sm font-semibold">{defaultSubdomain}</p>
                      <p className="text-[var(--text-muted)] mt-0.5">
                        Resolves automatically to {org.name} when organization status is ACTIVE or
                        SETUP.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={org.status} dot>
                        {org.status === "ACTIVE" || org.status === "SETUP"
                          ? "ROUTING ACTIVE"
                          : "LOCKED"}
                      </StatusBadge>
                      <SecondaryButton
                        type="button"
                        onClick={() => handleCopyHost(defaultSubdomain)}
                        className="py-1 px-2.5 text-[11px]"
                      >
                        {copiedHost === defaultSubdomain ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        <span>{copiedHost === defaultSubdomain ? "Copied" : "Copy"}</span>
                      </SecondaryButton>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-[var(--text-muted)]">
                    Platform base domain is not set yet. Configure it under{" "}
                    <Link href="/platform/config" className="font-semibold underline">
                      Platform Configuration
                    </Link>{" "}
                    when ready, or register the school&apos;s own custom domain below.
                  </div>
                )}
              </SectionCard>

              {dnsInstructions && (
                <div className="rounded-[var(--radius-lg)] border border-[var(--status-info)]/40 bg-[var(--status-info-bg)] p-4 text-xs space-y-1.5">
                  <p className="font-semibold">
                    DNS Configuration Required for {dnsInstructions.hostname}
                  </p>
                  <p>
                    Add a <strong>TXT</strong> record at{" "}
                    <code className="font-mono-tabular font-semibold">{dnsInstructions.txtHost}</code>{" "}
                    with value{" "}
                    <code className="font-mono-tabular font-semibold">{dnsInstructions.txtValue}</code>
                    , and point CNAME to{" "}
                    <code className="font-mono-tabular font-semibold">
                      {dnsInstructions.cnameTarget}
                    </code>
                    . Copy and save this TXT verification value now — it won&apos;t be shown in
                    full again.
                  </p>
                </div>
              )}

              <SectionCard
                title={`Configured Domains & Branch Hostnames (${domains.length})`}
                description="Super-Admin-managed custom school domains, school subdomains, or additional platform subdomains routed organization-wide or to a specific branch."
                noPadding
                actions={
                  <PrimaryButton
                    type="button"
                    onClick={() => setAddDomainOpen(true)}
                    className="py-1.5 px-3 text-xs"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Register Domain / Subdomain</span>
                  </PrimaryButton>
                }
              >
                {domains.length === 0 ? (
                  <EmptyState
                    icon={<Globe className="w-5 h-5" />}
                    title="No custom domains registered"
                    description="Schools without a domain automatically use the platform subdomains above. Register a custom domain (school.edu.ng), custom subdomain (secondary.school.edu.ng), or extra platform subdomain."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                        <tr>
                          <th className="px-5 py-3">Hostname</th>
                          <th className="px-4 py-3">Target Scope</th>
                          <th className="px-4 py-3">Verification / Status</th>
                          <th className="px-4 py-3 hidden md:table-cell">SSL Status</th>
                          <th className="px-5 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {domains.map((dom) => (
                          <tr key={dom.id}>
                            <td className="px-5 py-3.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-mono-tabular font-semibold text-sm">
                                  {dom.hostname}
                                </span>
                                {dom.isPrimary && <StatusBadge tone="info">PRIMARY</StatusBadge>}
                                <StatusBadge
                                  tone={
                                    Boolean(platformBaseDomain) &&
                                    dom.hostname.endsWith(`.${platformBaseDomain}`)
                                      ? "lime"
                                      : "neutral"
                                  }
                                >
                                  {Boolean(platformBaseDomain) &&
                                  dom.hostname.endsWith(`.${platformBaseDomain}`)
                                    ? "PLATFORM"
                                    : "CUSTOM"}
                                </StatusBadge>
                              </div>
                              <p className="text-[var(--text-muted)] mt-0.5">
                                {dom.verifiedAt
                                  ? `Verified ${dom.verifiedAt.slice(0, 10)}`
                                  : "Awaiting DNS TXT verification"}
                              </p>
                            </td>
                            <td className="px-4 py-3.5">
                              <select
                                aria-label={`Target branch for ${dom.hostname}`}
                                value={dom.branchId ?? ""}
                                onChange={(e) =>
                                  void handleReassignDomainBranch(dom, e.target.value)
                                }
                                className="px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                              >
                                <option value="">Organization-wide</option>
                                {org.branches
                                  .filter((b) => b.status !== "ARCHIVED")
                                  .map((b) => (
                                    <option key={b.id} value={b.id}>
                                      Branch: {b.name} ({b.code})
                                    </option>
                                  ))}
                              </select>
                            </td>
                            <td className="px-4 py-3.5">
                              <StatusBadge status={dom.status} dot>
                                {dom.status}
                              </StatusBadge>
                            </td>
                            <td className="px-4 py-3.5 hidden md:table-cell">
                              <StatusBadge status={dom.sslStatus}>{dom.sslStatus}</StatusBadge>
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <div className="inline-flex flex-wrap justify-end gap-1.5">
                                {dom.status === "PENDING_VERIFICATION" && (
                                  <>
                                    <PrimaryButton
                                      type="button"
                                      onClick={() => setVerifyTarget(dom)}
                                      className="py-1 px-2.5 text-[11px]"
                                    >
                                      Verify
                                    </PrimaryButton>
                                    <SecondaryButton
                                      type="button"
                                      onClick={() => void handleRegenerateDomainToken(dom)}
                                      title="Regenerate DNS TXT token"
                                      className="py-1 px-2 text-[11px]"
                                    >
                                      <RefreshCw className="w-3 h-3" />
                                    </SecondaryButton>
                                  </>
                                )}
                                {dom.verifiedAt && !dom.isPrimary && (
                                  <SecondaryButton
                                    type="button"
                                    onClick={() => void handleSetPrimaryDomain(dom)}
                                    className="py-1 px-2 text-[11px]"
                                  >
                                    Set Primary
                                  </SecondaryButton>
                                )}
                                {dom.verifiedAt && (
                                  <SecondaryButton
                                    type="button"
                                    onClick={() => void handleToggleDomainActive(dom)}
                                    className="py-1 px-2.5 text-[11px]"
                                  >
                                    {dom.status === "DISABLED" ? "Activate" : "Disable"}
                                  </SecondaryButton>
                                )}
                                <SecondaryButton
                                  type="button"
                                  onClick={() => setConfirmDeleteDomain(dom)}
                                  title="Remove domain"
                                  className="py-1 px-2 text-[11px] text-[var(--status-error)]"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </SecondaryButton>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </SectionCard>
            </div>
          )}

          {/* 6. SETTINGS */}
          {activeTab === "settings" && (
            <div className="space-y-6">
              <SectionCard
                title="Organization Settings & Lifecycle Control"
                description="Manage organization branding, contact information, and lifecycle state. Branch-specific academic rules stay isolated inside each Branch workspace."
                className="max-w-3xl"
              >
              <form onSubmit={handleSaveOrgSettingsForm} className="space-y-5">
                {/* School Logo Upload */}
                <div className="p-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40 flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-16 h-16 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-center overflow-hidden shrink-0">
                      {editLogoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={editLogoUrl}
                          alt={`${org.name} logo`}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Building2 className="w-6 h-6 text-[var(--text-muted)]" />
                      )}
                    </div>
                    <div className="space-y-0.5 text-xs">
                      <p className="font-semibold text-sm">School Logo</p>
                      <p className="text-[var(--text-muted)]">
                        Optional PNG, JPEG, or WebP emblem (max 1.5 MB) displayed on school headers
                        and documents.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => void handleUploadOrgLogo(e)}
                      className="hidden"
                    />
                    <SecondaryButton
                      type="button"
                      disabled={uploadingLogo}
                      onClick={() => logoInputRef.current?.click()}
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {uploadingLogo
                          ? "Uploading..."
                          : editLogoUrl
                            ? "Change Logo"
                            : "Upload Logo"}
                      </span>
                    </SecondaryButton>
                    {editLogoUrl && (
                      <SecondaryButton
                        type="button"
                        disabled={uploadingLogo}
                        onClick={() => void handleRemoveOrgLogo()}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </SecondaryButton>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Organization Name</label>
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">
                      Organization Slug {org.status !== "SETUP" && "(Locked once active)"}
                    </label>
                    <input
                      type="text"
                      required
                      disabled={org.status !== "SETUP"}
                      value={editSlug}
                      onChange={(e) => setEditSlug(e.target.value.toLowerCase())}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular disabled:opacity-60"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Contact Email (Optional)</label>
                    <input
                      type="email"
                      value={editContactEmail}
                      onChange={(e) => setEditContactEmail(e.target.value)}
                      placeholder="info@school.edu.ng"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Contact Phone (Optional)</label>
                    <input
                      type="tel"
                      value={editContactPhone}
                      onChange={(e) => setEditContactPhone(e.target.value)}
                      placeholder="+234 800 000 0000"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold">Administrative Address (Optional)</label>
                  <input
                    type="text"
                    value={editStreetAddress}
                    onChange={(e) => setEditStreetAddress(e.target.value)}
                    placeholder="Head office / main campus street address"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">City (Optional)</label>
                    <input
                      type="text"
                      value={editCity}
                      onChange={(e) => setEditCity(e.target.value)}
                      placeholder="e.g. Lagos"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">State / Region (Optional)</label>
                    <input
                      type="text"
                      value={editStateOrRegion}
                      onChange={(e) => setEditStateOrRegion(e.target.value)}
                      placeholder="e.g. Lagos State"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold">Lifecycle Status</label>
                  <select
                    value={editStatus === "SUSPENDED" ? "SUSPENDED" : "ACTIVE"}
                    onChange={(e) =>
                      setEditStatus(e.target.value as "ACTIVE" | "SUSPENDED")
                    }
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    <option value="ACTIVE">ACTIVE — Live Operational Access</option>
                    <option value="SUSPENDED">SUSPENDED — Lock Org &amp; Branch Access</option>
                  </select>
                  <div className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 text-xs space-y-1">
                    <p className="font-semibold text-[var(--text-primary)]">
                      {LIFECYCLE_DESCRIPTIONS[editStatus === "SUSPENDED" ? "SUSPENDED" : "ACTIVE"].title}
                    </p>
                    <p className="text-[var(--text-muted)] leading-relaxed">
                      {LIFECYCLE_DESCRIPTIONS[editStatus === "SUSPENDED" ? "SUSPENDED" : "ACTIVE"].summary}
                    </p>
                  </div>
                </div>
                <PrimaryButton
                  type="submit"
                  disabled={
                    savingSettings ||
                    !org ||
                    (editName.trim() === org.name.trim() &&
                      editSlug.trim() === org.slug.trim() &&
                      (editLogoUrl ?? null) === (org.logoUrl ?? null) &&
                      editContactEmail.trim() ===
                        (org.billingProfile?.billingEmail ?? "").trim() &&
                      editContactPhone.trim() ===
                        (org.billingProfile?.billingPhone ?? "").trim() &&
                      editStreetAddress.trim() ===
                        (org.billingProfile?.streetAddress ?? "").trim() &&
                      editCity.trim() === (org.billingProfile?.city ?? "").trim() &&
                      editStateOrRegion.trim() ===
                        (org.billingProfile?.stateOrRegion ?? "").trim() &&
                      editStatus === org.status)
                  }
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingSettings ? "Saving..." : "Save Organization Settings"}</span>
                </PrimaryButton>
              </form>
            </SectionCard>

              <BranchReportTemplateStudio
                mode="organization"
                allowCustomCode
                organizationId={org.id}
                organizationName={org.name}
              />
            </div>
          )}

          {/* 7. ORGANIZATION ACTIVITY */}
          {activeTab === "activity" && (
            <SectionCard
              title={`Organization Activity (${filteredActivities.length})`}
              description="Live operational events across this organization: organization setup, branch changes, teacher & student provisioning, academic sessions, and result workflows."
              noPadding
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={activityBranchFilter}
                    onChange={(e) => setActivityBranchFilter(e.target.value)}
                    className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
                  >
                    <option value="ALL">All Branches</option>
                    {org.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={activitySearch}
                      onChange={(e) => setActivitySearch(e.target.value)}
                      placeholder="Filter activity..."
                      className="pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs w-48"
                    />
                  </div>
                </div>
              }
            >
              {filteredActivities.length === 0 ? (
                <EmptyState
                  icon={<Activity className="w-5 h-5" />}
                  title="No matching organization activity"
                  description="Organization updates, branch creation, status changes, academic sessions, and result publications appear here."
                />
              ) : (
                <>
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                      <tr>
                        <th className="px-5 py-3">Date &amp; Time</th>
                        <th className="px-4 py-3">Branch</th>
                        <th className="px-4 py-3">Action</th>
                        <th className="px-4 py-3">Context</th>
                        <th className="px-5 py-3 hidden md:table-cell">Actor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {activityPagination.paginatedItems.map((ev) => (
                        <tr key={ev.id}>
                          <td className="px-5 py-3 font-mono-tabular text-[var(--text-muted)]">
                            {new Date(ev.occurredAt).toLocaleString()}
                          </td>
                          <td className="px-4 py-3 font-semibold">
                            {ev.branchSlug ? (
                              <Link
                                href={`/platform/organizations/${org.slug}/branches/${ev.branchSlug}`}
                                className="hover:underline"
                              >
                                {ev.branchName}
                              </Link>
                            ) : (
                              ev.branchName
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <StatusBadge>{ev.action}</StatusBadge>
                          </td>
                          <td className="px-4 py-3">{ev.context}</td>
                          <td className="px-5 py-3 hidden md:table-cell">
                            <span className="font-medium">{ev.actorName}</span>
                            {ev.actorUsername && (
                              <span className="ml-1 font-mono-tabular text-[var(--text-muted)]">
                                {ev.actorUsername}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <TablePagination
                    page={activityPagination.page}
                    pageSize={activityPagination.pageSize}
                    totalItems={activityPagination.totalItems}
                    totalPages={activityPagination.totalPages}
                    startItem={activityPagination.startItem}
                    endItem={activityPagination.endItem}
                    onPageChange={activityPagination.setPage}
                    onPageSizeChange={activityPagination.setPageSize}
                  />
                </>
              )}
            </SectionCard>
          )}
        </>
      )}

      {/* Confirm Lifecycle Suspension / Archival */}
      <ModalDialog
        open={confirmSaveSettingsOpen}
        onClose={() => setConfirmSaveSettingsOpen(false)}
        title={`Confirm ${editStatus} Transition`}
        subtitle={org?.name}
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            {LIFECYCLE_DESCRIPTIONS[editStatus].summary}
          </p>
          <div className="flex justify-end gap-2">
            <SecondaryButton type="button" onClick={() => setConfirmSaveSettingsOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="button"
              disabled={savingSettings}
              onClick={() => void executeSaveOrgSettings()}
            >
              Confirm {editStatus}
            </PrimaryButton>
          </div>
        </div>
      </ModalDialog>

      {/* Create Branch Modal */}
      <ModalDialog
        open={createBranchOpen}
        onClose={() => setCreateBranchOpen(false)}
        title="Create Branch Within Organization"
        subtitle={`Creates an independent school campus under ${org?.name ?? "this organization"}.`}
      >
        <form onSubmit={handleCreateBranch} className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Branch Name</label>
            <input
              type="text"
              required
              value={branchName}
              onChange={(e) => {
                const v = e.target.value;
                setBranchName(v);
                if (!branchSlugTouched) setBranchSlug(toSlugSuggestion(v));
              }}
              placeholder="Lekki Campus"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Branch Slug</label>
            <input
              type="text"
              required
              value={branchSlug}
              onChange={(e) => {
                setBranchSlugTouched(true);
                setBranchSlug(e.target.value.toLowerCase());
              }}
              placeholder="lekki-campus"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Location / Address (Optional)</label>
              <input
                type="text"
                value={branchAddress}
                onChange={(e) => setBranchAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Phone (Optional)</label>
              <input
                type="text"
                value={branchPhone}
                onChange={(e) => setBranchPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Result Entry Mode</label>
              <select
                value={branchEntryMode}
                onChange={(e) =>
                  setBranchEntryMode(e.target.value as "CLASS_TEACHER" | "SUBJECT_TEACHER")
                }
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
              >
                <option value="SUBJECT_TEACHER">SUBJECT_TEACHER</option>
                <option value="CLASS_TEACHER">CLASS_TEACHER</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Approval Mode</label>
              <select
                value={branchApprovalMode}
                onChange={(e) =>
                  setBranchApprovalMode(e.target.value as "DIRECT_PUBLISH" | "REQUIRES_APPROVAL")
                }
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
              >
                <option value="REQUIRES_APPROVAL">REQUIRES_APPROVAL</option>
                <option value="DIRECT_PUBLISH">DIRECT_PUBLISH</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreateBranchOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={!branchName.trim() || !branchSlug.trim()}
            >
              Create Branch
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Confirm Branch Suspend/Activate */}
      <ModalDialog
        open={Boolean(confirmBranchTarget)}
        onClose={() => setConfirmBranchTarget(null)}
        title={
          confirmBranchTarget?.status === "SUSPENDED"
            ? "Activate Branch Access"
            : "Suspend Branch Access"
        }
        subtitle={confirmBranchTarget?.name}
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            {confirmBranchTarget?.status === "SUSPENDED"
              ? "Restores ACTIVE access for this campus branch."
              : "Suspending immediately revokes active branch sessions and blocks branch logins while keeping student and result records intact."}
          </p>
          <div className="flex justify-end gap-2">
            <SecondaryButton type="button" onClick={() => setConfirmBranchTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="button" onClick={() => void handleConfirmToggleBranchStatus()}>
              Confirm
            </PrimaryButton>
          </div>
        </div>
      </ModalDialog>

      {/* Register Custom Domain / Subdomain Modal */}
      <ModalDialog
        open={addDomainOpen}
        onClose={() => setAddDomainOpen(false)}
        title="Register Domain or Subdomain"
        subtitle="Configure an organization-wide or branch-dedicated custom domain, custom subdomain, or platform subdomain."
      >
        <form onSubmit={handleCreateDomain} className="space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Target Scope</label>
            <select
              value={newDomainBranchId}
              onChange={(e) => setNewDomainBranchId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              <option value="">Organization-wide (all branches)</option>
              {(org?.branches ?? [])
                .filter((b) => b.status !== "ARCHIVED")
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    Specific Branch: {b.name} ({b.code})
                  </option>
                ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Hostname</label>
            <input
              type="text"
              required
              value={newHostname}
              onChange={(e) => setNewHostname(e.target.value)}
              placeholder={
                platformBaseDomain
                  ? `portal.school.edu.ng or alias.${platformBaseDomain}`
                  : "portal.school.edu.ng"
              }
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
            />
            <p className="text-[11px] text-[var(--text-muted)]">
              Enter a school-owned custom domain (<code>school.edu.ng</code>) or custom
              branch/portal subdomain (<code>secondary.school.edu.ng</code>)
              {platformBaseDomain ? (
                <>
                  , or an org-wide platform subdomain (<code>school.{platformBaseDomain}</code>)
                </>
              ) : null}
              . Specific branches require a custom domain.
              {!allowCustomDomains ? " Note: external custom domains are currently disabled." : ""}
            </p>
          </div>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={newDomainPrimary}
              onChange={(e) => setNewDomainPrimary(e.target.checked)}
            />
            <span>Set as primary domain for this target</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setAddDomainOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={!newHostname.trim()}>
              Register Domain
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Confirm Delete Domain Modal */}
      <ModalDialog
        open={Boolean(confirmDeleteDomain)}
        onClose={() => setConfirmDeleteDomain(null)}
        title="Remove Domain Mapping"
        subtitle={confirmDeleteDomain?.hostname}
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            Removing <span className="font-mono-tabular font-semibold">{confirmDeleteDomain?.hostname}</span>{" "}
            immediately stops tenant routing from that hostname. Automatic platform subdomains will
            continue operating normally.
          </p>
          <div className="flex justify-end gap-2">
            <SecondaryButton type="button" onClick={() => setConfirmDeleteDomain(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="button" onClick={() => void handleDeleteDomain()}>
              Remove Domain
            </PrimaryButton>
          </div>
        </div>
      </ModalDialog>

      {/* Verify Domain Modal */}
      <ModalDialog
        open={Boolean(verifyTarget)}
        onClose={() => setVerifyTarget(null)}
        title="Verify Custom Domain"
        subtitle={verifyTarget?.hostname}
      >
        <form onSubmit={handleVerifyDomain} className="space-y-3 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            Checks live DNS TXT records at{" "}
            <code className="font-mono-tabular">_bolxolve.{verifyTarget?.hostname}</code>, or you
            may supply the issued verification token.
          </p>
          <div className="space-y-1">
            <label className="font-semibold block">Verification Token (Optional if DNS TXT live)</label>
            <input
              type="text"
              value={verifyTokenInput}
              onChange={(e) => setVerifyTokenInput(e.target.value)}
              placeholder="bolxolve-verify-..."
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
            />
          </div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={verifyAdminApprove}
              onChange={(e) => setVerifyAdminApprove(e.target.checked)}
            />
            <span>Confirm out-of-band administrator verification (audited)</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setVerifyTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit">Run Verification</PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Add Org Admin Modal */}
      <ModalDialog
        open={addOrgAdminOpen}
        onClose={() => setAddOrgAdminOpen(false)}
        title="Add Organization Administrator"
        subtitle="Provisions an active organization-scoped account with selected permissions."
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleCreateOrgAdmin} autoComplete="off" className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Full Name</label>
              <input
                type="text"
                autoComplete="off"
                required
                value={newAdminName}
                onChange={(e) => setNewAdminName(e.target.value)}
                placeholder="e.g. Chinedu Okafor"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Organization Role</label>
              <input
                type="text"
                autoComplete="off"
                required
                value={newAdminRoleName}
                onChange={(e) => setNewAdminRoleName(e.target.value)}
                placeholder="e.g. Finance Officer"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <UsernameInput
            value={newAdminUsername}
            onChange={setNewAdminUsername}
            onAvailabilityChange={setNewAdminUsernameValid}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Email (Optional — for sign-in)</label>
              <input
                type="email"
                autoComplete="off"
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="admin@school.edu.ng"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Password (min 8 chars)</label>
              <PasswordInput
                autoComplete="new-password"
                required
                minLength={8}
                value={newAdminTempPassword}
                onChange={(e) => setNewAdminTempPassword(e.target.value)}
                placeholder="Min 8 characters"
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <PermissionSelector
            definitions={ORGANIZATION_ADMIN_PERMISSION_DEFINITIONS}
            selectedKeys={newAdminPermKeys}
            onChange={setNewAdminPermKeys}
            presets={ORGANIZATION_PERMISSION_PRESETS}
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setAddOrgAdminOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                !newAdminUsernameValid ||
                !newAdminName.trim() ||
                !newAdminRoleName.trim() ||
                newAdminTempPassword.length < 8 ||
                newAdminPermKeys.length === 0
              }
            >
              Create Org Admin
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Edit Scoped Admin Permissions Modal */}
      <ModalDialog
        open={Boolean(editOrgAccountTarget)}
        onClose={() => setEditOrgAccountTarget(null)}
        title={
          editOrgAccountTarget?.scopeType === "ORGANIZATION"
            ? "Edit Organization User"
            : "Edit Branch Administrator"
        }
        subtitle={editOrgAccountTarget ? editOrgAccountTarget.username : undefined}
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSaveEditedScopedAdmin} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">Full Name</label>
              <input
                type="text"
                required
                value={editAccountFullName}
                onChange={(e) => setEditAccountFullName(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">Role</label>
              <input
                type="text"
                required
                value={editAccountRoleName}
                onChange={(e) => setEditAccountRoleName(e.target.value)}
                className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
              />
            </div>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Email</label>
            <input
              type="email"
              value={editAccountEmail}
              onChange={(e) => setEditAccountEmail(e.target.value)}
              placeholder="admin@school.edu.ng"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <PermissionSelector
            definitions={
              editOrgAccountTarget?.scopeType === "ORGANIZATION"
                ? ORGANIZATION_ADMIN_PERMISSION_DEFINITIONS
                : BRANCH_ADMIN_PERMISSION_DEFINITIONS
            }
            selectedKeys={editAccountPermKeys}
            onChange={setEditAccountPermKeys}
            presets={
              editOrgAccountTarget?.scopeType === "ORGANIZATION"
                ? ORGANIZATION_PERMISSION_PRESETS
                : BRANCH_PERMISSION_PRESETS
            }
          />
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEditOrgAccountTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                !editAccountInitial ||
                (editAccountFullName.trim() === editAccountInitial.fullName &&
                  editAccountRoleName.trim() === editAccountInitial.roleName &&
                  editAccountEmail.trim() === editAccountInitial.email &&
                  [...editAccountPermKeys].sort().join(",") === editAccountInitial.permKeysKey)
              }
            >
              Save Changes
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Reset Account Password Modal */}
      <ModalDialog
        open={Boolean(resetTarget)}
        onClose={() => {
          setResetTarget(null);
          setResetTempPassword("");
        }}
        title="Reset Account Password"
        subtitle={resetTarget ? `${resetTarget.fullName} (${resetTarget.username})` : undefined}
      >
        <form onSubmit={handleResetPassword} autoComplete="off" className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">New Password (min 8 chars)</label>
            <PasswordInput
              autoComplete="new-password"
              required
              minLength={8}
              value={resetTempPassword}
              onChange={(e) => setResetTempPassword(e.target.value)}
              placeholder="Enter new password"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setResetTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={resetTempPassword.length < 8}>
              Reset Password
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* End Agreement Modal */}
      <ModalDialog
        open={Boolean(endAgreementId)}
        onClose={() => setEndAgreementId(null)}
        title="End Private Pricing Rate"
        subtitle="Future enrollments will revert to the global standard platform rate."
      >
        <form onSubmit={handleEndAgreement} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Mandatory End Reason</label>
            <input
              type="text"
              required
              minLength={3}
              value={endReason}
              onChange={(e) => setEndReason(e.target.value)}
              placeholder="e.g. Annual negotiated rate expired"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setEndAgreementId(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={endReason.trim().length < 3}>
              Confirm End Rate
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Manual Billing Credit Modal */}
      <ModalDialog
        open={creditModalOpen}
        onClose={() => setCreditModalOpen(false)}
        title="Issue Manual Billing Credit"
        subtitle="Creates an audited credit entry without erasing original enrollment charges."
      >
        <form onSubmit={handleIssueCredit} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Billing Period</label>
            <select
              required
              value={creditPeriodId}
              onChange={(e) => setCreditPeriodId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              {billing?.periods.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.displayName} (Outstanding:{" "}
                  {formatMinorCurrency(p.outstandingBalanceMinor, p.currencyCode)})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Affected Branch (Optional)</label>
            <select
              value={creditBranchId}
              onChange={(e) => setCreditBranchId(e.target.value)}
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            >
              <option value="">Organization-wide credit</option>
              {org?.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Credit Amount (₦)</label>
            <input
              type="text"
              required
              value={creditAmountMajor}
              onChange={(e) => setCreditAmountMajor(e.target.value)}
              placeholder="Enter credit amount"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-semibold">Mandatory Justification Reason</label>
            <input
              type="text"
              required
              minLength={3}
              value={creditReason}
              onChange={(e) => setCreditReason(e.target.value)}
              placeholder="e.g. Verified withdrawal prior to mid-term exams"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setCreditModalOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="submit"
              disabled={
                !creditPeriodId || !creditAmountMajor.trim() || creditReason.trim().length < 3
              }
            >
              Issue Billing Credit
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>

      {/* Confirm Payment Modal */}
      <ModalDialog
        open={Boolean(confirmPaymentTarget)}
        onClose={() => setConfirmPaymentTarget(null)}
        title="Confirm Verified Payment"
        subtitle={
          confirmPaymentTarget
            ? `${confirmPaymentTarget.ref} · ${formatMinorCurrency(
                confirmPaymentTarget.amountMinor,
                confirmPaymentTarget.currencyCode,
              )}`
            : undefined
        }
      >
        <form onSubmit={handleConfirmPayment} className="space-y-4">
          <div className="space-y-1">
            <label className="text-xs font-semibold">Verified Settlement Evidence Reference</label>
            <input
              type="text"
              required
              minLength={3}
              value={evidenceRef}
              onChange={(e) => setEvidenceRef(e.target.value)}
              placeholder="e.g. BANK-NIBSS-20261213-88412"
              className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <SecondaryButton type="button" onClick={() => setConfirmPaymentTarget(null)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton type="submit" disabled={evidenceRef.trim().length < 3}>
              Confirm &amp; Issue Receipt
            </PrimaryButton>
          </div>
        </form>
      </ModalDialog>
    </AppShell>
  );
}
