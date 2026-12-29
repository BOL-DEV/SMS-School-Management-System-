"use client";

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import {
  Building2,
  ImagePlus,
  Palette,
  Save,
  Trash2,
  UserCheck,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { OrgDomainsReadonlySection } from "@/components/org-domains-readonly";
import { BranchReportTemplateStudio } from "@/components/reports/branch-template-studio";
import {
  PageHeader,
  PageLoadingState,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
} from "@/components/ui/stitch-primitives";
import { useToast } from "@/components/ui/toast";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import { readImageFileForUpload } from "@/lib/image-upload";
import type { OrgOwnerOverviewDto } from "@/lib/org-types";

export default function OrganizationSettingsPage() {
  const router = useRouter();
  const feedback = useToast();
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [org, setOrg] = useState<OrgOwnerOverviewDto["organization"] | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [streetAddress, setStreetAddress] = useState("");
  const [city, setCity] = useState("");
  const [stateOrRegion, setStateOrRegion] = useState("");
  const [portalLayout, setPortalLayout] = useState<"SPLIT_SHOWCASE" | "MINIMAL_PORTAL">(
    "SPLIT_SHOWCASE",
  );
  const [portalHeadline, setPortalHeadline] = useState("");
  const [portalDescription, setPortalDescription] = useState("");
  const [portalAccentColor, setPortalAccentColor] = useState("");
  const [savingPortalBranding, setSavingPortalBranding] = useState(false);

  const loadSettings = useCallback(async (orgId: string) => {
    const [ovRes, meRes] = await Promise.all([
      apiFetch<OrgOwnerOverviewDto>(`/api/v1/organizations/${orgId}/owner-overview`),
      apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me"),
    ]);
    setAccount(meRes.account);
    setOrg(ovRes.organization);
    setName(ovRes.organization.name);
    setSlug(ovRes.organization.slug);
    setContactEmail(ovRes.organization.billingProfile?.billingEmail ?? "");
    setContactPhone(ovRes.organization.billingProfile?.billingPhone ?? "");
    setStreetAddress(ovRes.organization.billingProfile?.streetAddress ?? "");
    setCity(ovRes.organization.billingProfile?.city ?? "");
    setStateOrRegion(ovRes.organization.billingProfile?.stateOrRegion ?? "");
    setPortalLayout(
      ovRes.organization.portalLayout === "MINIMAL_PORTAL" ||
        ovRes.organization.portalLayout === "CLASSIC_ACADEMIC"
        ? "MINIMAL_PORTAL"
        : "SPLIT_SHOWCASE",
    );
    setPortalHeadline(ovRes.organization.portalHeadline ?? "");
    setPortalDescription(ovRes.organization.portalDescription ?? "");
    setPortalAccentColor(ovRes.organization.portalAccentColor ?? "");
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        if (res.account.scopeType === "ORGANIZATION" && res.account.organizationId) {
          await loadSettings(res.account.organizationId).catch(() => {});
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, loadSettings]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!org) return;
    setSavingProfile(true);
    try {
      await apiFetch(`/api/v1/organizations/${org.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: name.trim(),
          ...(org.status === "SETUP" ? { slug: slug.trim().toLowerCase() } : {}),
          contactEmail: contactEmail.trim() || null,
          contactPhone: contactPhone.trim() || null,
          streetAddress: streetAddress.trim() || null,
          city: city.trim() || null,
          stateOrRegion: stateOrRegion.trim() || null,
        }),
      });
      feedback.success("Organization settings saved.");
      await loadSettings(org.id);
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to save organization settings",
      );
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePortalBranding = async (e: FormEvent) => {
    e.preventDefault();
    if (!org) return;
    setSavingPortalBranding(true);
    try {
      await apiFetch(`/api/v1/organizations/${org.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          portalLayout,
          portalHeadline: portalHeadline.trim() || null,
          portalDescription: portalDescription.trim() || null,
          portalAccentColor: portalAccentColor.trim() || null,
        }),
      });
      feedback.success("School portal login appearance saved.");
      await loadSettings(org.id);
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError ? err.message : "Failed to save portal appearance",
      );
    } finally {
      setSavingPortalBranding(false);
    }
  };

  const handleLogoUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !org) return;
    setUploadingLogo(true);
    try {
      const payload = await readImageFileForUpload(file);
      await apiFetch(`/api/v1/organizations/${org.id}/logo`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      feedback.success("School logo updated.");
      await loadSettings(org.id);
    } catch (err) {
      feedback.error(
        err instanceof ApiClientError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Failed to upload school logo",
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleRemoveLogo = async () => {
    if (!org) return;
    setUploadingLogo(true);
    try {
      await apiFetch(`/api/v1/organizations/${org.id}`, {
        method: "PATCH",
        body: JSON.stringify({ logoUrl: null }),
      });
      feedback.success("School logo removed.");
      await loadSettings(org.id);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to remove school logo");
    } finally {
      setUploadingLogo(false);
    }
  };

  if (loading) {
    return (
      <AppShell activeNav="org-settings" account={account}>
        <PageLoadingState label="Loading Organization Settings..." cards={0} />
      </AppShell>
    );
  }

  if (account && account.scopeType !== "ORGANIZATION") {
    return (
      <AppShell activeNav="org-settings" account={account}>
        <SectionCard title="Organization Scope Required">
          <Link href={routePathForAccount(account)}>
            <PrimaryButton type="button">Go to Your Workspace</PrimaryButton>
          </Link>
        </SectionCard>
      </AppShell>
    );
  }

  const canUpdateOrg = Boolean(account?.permissions.includes("organization.update"));
  const isProfileDirty = Boolean(
    org &&
      (name.trim() !== org.name ||
        (org.status === "SETUP" && slug.trim().toLowerCase() !== org.slug) ||
        contactEmail.trim() !== (org.billingProfile?.billingEmail ?? "") ||
        contactPhone.trim() !== (org.billingProfile?.billingPhone ?? "") ||
        streetAddress.trim() !== (org.billingProfile?.streetAddress ?? "") ||
        city.trim() !== (org.billingProfile?.city ?? "") ||
        stateOrRegion.trim() !== (org.billingProfile?.stateOrRegion ?? "")),
  );
  const savedPortalLayout: "SPLIT_SHOWCASE" | "MINIMAL_PORTAL" =
    org?.portalLayout === "MINIMAL_PORTAL" || org?.portalLayout === "CLASSIC_ACADEMIC"
      ? "MINIMAL_PORTAL"
      : "SPLIT_SHOWCASE";
  const isPortalBrandingDirty = Boolean(
    org &&
      (portalLayout !== savedPortalLayout ||
        portalHeadline.trim() !== (org.portalHeadline ?? "") ||
        portalDescription.trim() !== (org.portalDescription ?? "") ||
        portalAccentColor.trim().toUpperCase() !== (org.portalAccentColor ?? "").toUpperCase()),
  );

  return (
    <AppShell activeNav="org-settings" account={account}>
      <PageHeader
        breadcrumbs={[account?.organizationName ?? "Organization", "Organization Settings"]}
        title="Organization Settings"
        subtitle="Manage your organization's identity, contact details, and school logo."
        meta={
          org ? (
            <span className="px-2.5 py-1 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-xs font-mono-tabular">
              {org.slug}
            </span>
          ) : undefined
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Stitch Internal Section Menu */}
        <nav
          aria-label="Organization Settings Sections"
          className="lg:col-span-3 bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--radius-md)] p-2 flex flex-col gap-1 lg:sticky lg:top-[76px]"
        >
          <a
            href="#org-profile"
            className="px-3 py-2 rounded-[var(--radius-sm)] text-xs font-semibold hover:bg-[var(--bg-surface-container)]"
          >
            Organization Profile
          </a>
          <a
            href="#org-branding"
            className="px-3 py-2 rounded-[var(--radius-sm)] text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)]"
          >
            Branding &amp; School Logo
          </a>
          <a
            href="#org-report-template"
            className="px-3 py-2 rounded-[var(--radius-sm)] text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)]"
          >
            Report Card Template
          </a>
          <a
            href="#org-domains"
            className="px-3 py-2 rounded-[var(--radius-sm)] text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)]"
          >
            Domains &amp; Portal URLs
          </a>
          <a
            href="#org-security"
            className="px-3 py-2 rounded-[var(--radius-sm)] text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)]"
          >
            Personal Account &amp; Security
          </a>
        </nav>

        {/* Stacked Settings Sections */}
        <div className="lg:col-span-9 space-y-6">
          <section id="org-profile">
            <SectionCard
              title="Organization Profile"
              description={`Core identity and contact information for ${org?.name ?? "your organization"}.`}
              actions={
                <span className="px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-muted)]">
                  Organization-wide
                </span>
              }
            >
              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <label className="sm:col-span-2 flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">Organization Name</span>
                    <input
                      type="text"
                      required
                      disabled={!canUpdateOrg}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-60"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">Organization Slug</span>
                    <input
                      type="text"
                      value={slug}
                      disabled={!canUpdateOrg || org?.status !== "SETUP"}
                      onChange={(e) => setSlug(e.target.value.toLowerCase())}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular disabled:opacity-60"
                    />
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {org?.status === "SETUP"
                        ? "Editable while in SETUP."
                        : "Locked once active."}
                    </span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">Contact Email</span>
                    <input
                      type="email"
                      disabled={!canUpdateOrg}
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="admin@school.edu.ng"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-60"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">Phone Number</span>
                    <input
                      type="text"
                      disabled={!canUpdateOrg}
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="+234 800 000 0000"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular disabled:opacity-60"
                    />
                  </label>
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold">Administrative Address</span>
                  <input
                    type="text"
                    disabled={!canUpdateOrg}
                    value={streetAddress}
                    onChange={(e) => setStreetAddress(e.target.value)}
                    placeholder="Street address"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-60"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">City</span>
                    <input
                      type="text"
                      disabled={!canUpdateOrg}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="e.g. Lagos"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-60"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">State / Region</span>
                    <input
                      type="text"
                      disabled={!canUpdateOrg}
                      value={stateOrRegion}
                      onChange={(e) => setStateOrRegion(e.target.value)}
                      placeholder="e.g. Lagos State"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-60"
                    />
                  </label>
                </div>

                <div className="pt-3 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-[var(--text-muted)]">
                    Branch academic settings remain isolated in each branch; billing profile lives
                    in Billing.
                  </p>
                  {canUpdateOrg && (
                    <PrimaryButton type="submit" disabled={!isProfileDirty || savingProfile}>
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingProfile ? "Saving..." : "Save Changes"}</span>
                    </PrimaryButton>
                  )}
                </div>
              </form>
            </SectionCard>
          </section>

          <section id="org-branding">
            <SectionCard
              title="Branding & School Logo"
              description="Upload your organization logo displayed in the workspace header and reports."
            >
              <div className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)]">
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-center overflow-hidden shrink-0">
                    {org?.logoUrl ? (
                      <img
                        src={org.logoUrl}
                        alt={`${org.name} logo`}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Building2 className="w-6 h-6 text-[var(--text-muted)]" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold">School Logo</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      PNG, JPEG, or WebP up to 1.5 MB. Recommended square 256×256px.
                    </p>
                  </div>
                </div>
                {canUpdateOrg && (
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={logoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleLogoUpload}
                      className="hidden"
                    />
                    <SecondaryButton
                      type="button"
                      disabled={uploadingLogo}
                      onClick={() => logoInputRef.current?.click()}
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>
                        {uploadingLogo
                          ? "Uploading..."
                          : org?.logoUrl
                            ? "Replace Logo"
                            : "Upload Logo"}
                      </span>
                    </SecondaryButton>
                    {org?.logoUrl && (
                      <SecondaryButton
                        type="button"
                        disabled={uploadingLogo}
                        onClick={() => void handleRemoveLogo()}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </SecondaryButton>
                    )}
                  </div>
                )}
              </div>

              <form
                onSubmit={handleSavePortalBranding}
                className="mt-5 pt-5 border-t border-[var(--border-subtle)] space-y-4"
              >
                <div className="flex items-center gap-2">
                  <Palette className="w-4 h-4 text-[var(--text-muted)]" />
                  <div>
                    <p className="text-sm font-semibold">Portal Login Page Layout &amp; Theme</p>
                    <p className="text-xs text-[var(--text-muted)]">
                      Customize how visitors see your school&apos;s domain sign-in page (both{" "}
                      <code>/</code> and <code>/login</code>).
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      {
                        id: "SPLIT_SHOWCASE",
                        title: "Split Campus Experience",
                        desc: "Full two-panel composition with school identity column and integrated sign-in pane.",
                      },
                      {
                        id: "MINIMAL_PORTAL",
                        title: "Compact School Portal",
                        desc: "Unified centered portal card with school header strip and fast focused sign-in.",
                      },
                    ] as const
                  ).map((preset) => {
                    const selected = portalLayout === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={!canUpdateOrg}
                        onClick={() => setPortalLayout(preset.id)}
                        className={`text-left rounded-[var(--radius-md)] border p-3 transition-colors disabled:opacity-60 ${
                          selected
                            ? "border-[var(--brand-secondary)] bg-[var(--bg-surface-container)]"
                            : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-container)]/50"
                        }`}
                      >
                        <p className="text-xs font-semibold flex items-center justify-between gap-2">
                          <span>{preset.title}</span>
                          {selected && (
                            <span className="text-[10px] font-bold uppercase text-[var(--brand-secondary)]">
                              Active
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)] mt-1 leading-snug">
                          {preset.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <label className="sm:col-span-2 flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">Welcome Headline (Optional)</span>
                    <input
                      type="text"
                      maxLength={160}
                      disabled={!canUpdateOrg}
                      value={portalHeadline}
                      onChange={(e) => setPortalHeadline(e.target.value)}
                      placeholder={`Welcome to ${org?.name ?? "Our School"} Portal`}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-60"
                    />
                  </label>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">Brand Accent Color</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        disabled={!canUpdateOrg}
                        value={/^#[0-9a-fA-F]{6}$/.test(portalAccentColor) ? portalAccentColor : "#84CC16"}
                        onChange={(e) => setPortalAccentColor(e.target.value.toUpperCase())}
                        className="h-9 w-11 p-0.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] cursor-pointer disabled:opacity-60"
                      />
                      <input
                        type="text"
                        maxLength={7}
                        disabled={!canUpdateOrg}
                        value={portalAccentColor}
                        onChange={(e) => setPortalAccentColor(e.target.value)}
                        placeholder="#84CC16"
                        className="flex-1 px-2.5 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs font-mono-tabular disabled:opacity-60"
                      />
                      {portalAccentColor && canUpdateOrg && (
                        <button
                          type="button"
                          onClick={() => setPortalAccentColor("")}
                          className="text-[11px] text-[var(--text-muted)] underline hover:text-[var(--text-primary)]"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold">School Motto / Intro (Optional)</span>
                  <textarea
                    rows={2}
                    maxLength={500}
                    disabled={!canUpdateOrg}
                    value={portalDescription}
                    onChange={(e) => setPortalDescription(e.target.value)}
                    placeholder="Access academic results, term reports, and campus announcements."
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-60"
                  />
                </label>

                {canUpdateOrg && (
                  <div className="flex justify-end">
                    <PrimaryButton
                      type="submit"
                      disabled={!isPortalBrandingDirty || savingPortalBranding}
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingPortalBranding ? "Saving..." : "Save Portal Branding"}</span>
                    </PrimaryButton>
                  </div>
                )}
              </form>
            </SectionCard>
          </section>

          <section id="org-report-template">
            <BranchReportTemplateStudio
              mode="organization"
              organizationId={org?.id}
              organizationName={org?.name}
              canEdit={canUpdateOrg}
            />
          </section>

          {org && (
            <section id="org-domains">
              <OrgDomainsReadonlySection
                organizationId={org.id}
                organizationName={org.name}
                organizationStatus={org.status}
              />
            </section>
          )}

          <section id="org-security">
            <SectionCard
              title="Personal Account & Security"
              description="Manage your own profile photo, contact details, password, and active sessions."
              actions={
                <Link href="/profile">
                  <SecondaryButton type="button">
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Open Profile &amp; Security</span>
                  </SecondaryButton>
                </Link>
              }
            >
              <p className="text-xs text-[var(--text-muted)]">
                Personal profile pictures, password rotation, and device session sign-out are
                managed directly in your personal <strong>Profile &amp; Security</strong>{" "}
                workspace.
              </p>
            </SectionCard>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
