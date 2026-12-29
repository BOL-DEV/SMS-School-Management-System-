"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { Save, Settings } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  InlineLoadingState,
  ModalDialog,
  PageHeader,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";
import type { PlatformConfigDto } from "@/lib/platform-types";

export default function PlatformConfigurationPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [config, setConfig] = useState<PlatformConfigDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { setError, setNotice } = useFeedback();

  const [platformName, setPlatformName] = useState("Elimstac");
  const [supportEmail, setSupportEmail] = useState("");
  const [platformBaseDomain, setPlatformBaseDomain] = useState("");
  const [defaultOrgStatus, setDefaultOrgStatus] = useState<"ACTIVE" | "SETUP">("ACTIVE");
  const [defaultResultEntryMode, setDefaultResultEntryMode] = useState<
    "CLASS_TEACHER" | "SUBJECT_TEACHER"
  >("SUBJECT_TEACHER");
  const [requireBranchApprovalDefault, setRequireBranchApprovalDefault] = useState(true);
  const [allowCustomDomains, setAllowCustomDomains] = useState(true);
  const [notificationEmailEnabled, setNotificationEmailEnabled] = useState(false);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [confirmSensitiveOpen, setConfirmSensitiveOpen] = useState(false);

  const loadConfig = useCallback(async () => {
    const res = await apiFetch<{ config: PlatformConfigDto }>("/api/v1/platform/config");
    const c = res.config;
    setConfig(c);
    setPlatformName(c.platformName);
    setSupportEmail(c.supportEmail ?? "");
    setPlatformBaseDomain(c.platformBaseDomain);
    setDefaultOrgStatus(c.defaultOrganizationStatus);
    setDefaultResultEntryMode(c.defaultResultEntryMode);
    setRequireBranchApprovalDefault(c.requireBranchApprovalDefault);
    setAllowCustomDomains(c.allowCustomDomains);
    setNotificationEmailEnabled(c.notificationEmailEnabled);
    setMaintenanceMode(c.maintenanceMode);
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
        await loadConfig();
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(
          err instanceof ApiClientError ? err.message : "Failed to load platform configuration",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const isConfigDirty = Boolean(
    config &&
      (platformName !== config.platformName ||
        supportEmail.trim() !== (config.supportEmail ?? "") ||
        platformBaseDomain !== config.platformBaseDomain ||
        defaultOrgStatus !== config.defaultOrganizationStatus ||
        defaultResultEntryMode !== config.defaultResultEntryMode ||
        requireBranchApprovalDefault !== config.requireBranchApprovalDefault ||
        allowCustomDomains !== config.allowCustomDomains ||
        notificationEmailEnabled !== config.notificationEmailEnabled ||
        maintenanceMode !== config.maintenanceMode),
  );

  return () => {
      active = false;
    };
  }, [loadConfig, router]);

  const executeSaveConfig = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/platform/config", {
        method: "PUT",
        body: JSON.stringify({
          platformName,
          supportEmail: supportEmail.trim() || null,
          platformBaseDomain,
          defaultOrganizationStatus: defaultOrgStatus,
          defaultResultEntryMode,
          requireBranchApprovalDefault,
          allowCustomDomains,
          notificationEmailEnabled,
          maintenanceMode,
        }),
      });
      setNotice("Platform configuration saved and recorded in Security & Audit log.");
      setConfirmSensitiveOpen(false);
      await loadConfig();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to save platform configuration",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (config && maintenanceMode !== config.maintenanceMode) {
      setConfirmSensitiveOpen(true);
      return;
    }
    void executeSaveConfig();
  };

  const isConfigDirty = Boolean(
    config &&
      (platformName !== config.platformName ||
        supportEmail.trim() !== (config.supportEmail ?? "") ||
        platformBaseDomain !== config.platformBaseDomain ||
        defaultOrgStatus !== config.defaultOrganizationStatus ||
        defaultResultEntryMode !== config.defaultResultEntryMode ||
        requireBranchApprovalDefault !== config.requireBranchApprovalDefault ||
        allowCustomDomains !== config.allowCustomDomains ||
        notificationEmailEnabled !== config.notificationEmailEnabled ||
        maintenanceMode !== config.maintenanceMode),
  );

  return (
    <AppShell activeNav="platform-config" account={account}>
      <PageHeader
        title="Platform Configuration"
        subtitle="Global platform defaults, identity & domain settings, onboarding defaults, and system-wide feature controls."
        meta={
          config && (
            <StatusBadge status={config.maintenanceMode ? "SUSPENDED" : "ACTIVE"} dot>
              {config.maintenanceMode ? "MAINTENANCE MODE" : "PLATFORM OPERATIONAL"}
            </StatusBadge>
          )
        }
      />

      {loading ? (
        <InlineLoadingState label="Loading platform configuration..." />
      ) : (
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <SectionCard
              title="1. Platform Identity & Domain Routing"
              description="Canonical SaaS name, support contact, and root subdomain routing host."
            >
              <div className="space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="font-semibold block">Platform Brand Name</label>
                  <input
                    type="text"
                    required
                    value={platformName}
                    onChange={(e) => setPlatformName(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold block">Support Email</label>
                  <input
                    type="email"
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    placeholder="support@elimstac.com"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-semibold block">Platform Base Domain</label>
                  <input
                    type="text"
                    value={platformBaseDomain}
                    onChange={(e) => setPlatformBaseDomain(e.target.value.toLowerCase())}
                    placeholder="Not configured yet (e.g. yourplatform.com)"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                  />
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {platformBaseDomain.trim() ? (
                      <>
                        Used to generate default school subdomains (e.g.{" "}
                        <span className="font-mono-tabular">school.{platformBaseDomain}</span>).
                      </>
                    ) : (
                      "Leave blank until your primary platform domain is ready. Custom school domains still work independently."
                    )}
                  </p>
                </div>
              </div>
            </SectionCard>

            <SectionCard
              title="2. Onboarding & Academic Defaults"
              description="Global defaults applied to newly created organizations and branches (overridable per tenant)."
            >
              <div className="space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="font-semibold block">Default New Organization Status</label>
                  <select
                    value={defaultOrgStatus}
                    onChange={(e) => setDefaultOrgStatus(e.target.value as "ACTIVE" | "SETUP")}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="SETUP">SETUP</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="font-semibold block">Default Branch Result-Entry Mode</label>
                  <select
                    value={defaultResultEntryMode}
                    onChange={(e) =>
                      setDefaultResultEntryMode(
                        e.target.value as "CLASS_TEACHER" | "SUBJECT_TEACHER",
                      )
                    }
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  >
                    <option value="SUBJECT_TEACHER">SUBJECT_TEACHER</option>
                    <option value="CLASS_TEACHER">CLASS_TEACHER</option>
                  </select>
                </div>
                <label className="flex items-center justify-between p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40">
                  <span>Require Branch Approval Before Publication (Default)</span>
                  <input
                    type="checkbox"
                    checked={requireBranchApprovalDefault}
                    onChange={(e) => setRequireBranchApprovalDefault(e.target.checked)}
                  />
                </label>
              </div>
            </SectionCard>

            <SectionCard
              title="3. Feature Controls, Domains & Notifications"
              description="Platform-wide operational switches persisted in PostgreSQL."
              className="lg:col-span-2"
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <label className="flex items-center justify-between p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
                  <div>
                    <p className="font-semibold">Allow Custom School Domains</p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Enables custom domain registration per organization
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={allowCustomDomains}
                    onChange={(e) => setAllowCustomDomains(e.target.checked)}
                  />
                </label>

                <label className="flex items-center justify-between p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
                  <div>
                    <p className="font-semibold">Transactional Email Dispatch</p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Controls outbound notification worker flag
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={notificationEmailEnabled}
                    onChange={(e) => setNotificationEmailEnabled(e.target.checked)}
                  />
                </label>

                <label className="flex items-center justify-between p-3.5 rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-bg)]/30">
                  <div>
                    <p className="font-semibold">Platform Maintenance Mode</p>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Flags platform maintenance status in system configuration
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={maintenanceMode}
                    onChange={(e) => setMaintenanceMode(e.target.checked)}
                  />
                </label>
              </div>
            </SectionCard>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-[var(--text-muted)]">
              {config?.updatedBy
                ? `Last updated by ${config.updatedBy.username} on ${config.updatedAt.slice(0, 10)}`
                : "Default baseline configuration active"}
            </span>
            <PrimaryButton type="submit" disabled={!isConfigDirty || saving}>
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? "Saving..." : "Save Platform Configuration"}</span>
            </PrimaryButton>
          </div>
        </form>
      )}

      <ModalDialog
        open={confirmSensitiveOpen}
        onClose={() => setConfirmSensitiveOpen(false)}
        title="Confirm Maintenance Mode Change"
        subtitle="Platform-wide operational flag change"
      >
        <div className="space-y-4 text-xs">
          <p className="text-[var(--text-muted)] leading-relaxed">
            You are changing <strong>Platform Maintenance Mode</strong> to{" "}
            <strong>{maintenanceMode ? "ENABLED" : "DISABLED"}</strong>. This change is logged with
            CRITICAL severity in Security &amp; Audit.
          </p>
          <div className="flex justify-end gap-2">
            <SecondaryButton type="button" onClick={() => setConfirmSensitiveOpen(false)}>
              Cancel
            </SecondaryButton>
            <PrimaryButton
              type="button"
              disabled={saving}
              onClick={() => void executeSaveConfig()}
            >
              Confirm &amp; Save
            </PrimaryButton>
          </div>
        </div>
      </ModalDialog>
    </AppShell>
  );
}
