"use client";

import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto, UploadImageAssetDto } from "@bolxolve/contracts";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Trash2,
  Upload,
} from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  InlineLoadingState,
  PageHeader,
  PasswordInput,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  useAutoFocusFirstField,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import { readImageFileForUpload } from "@/lib/image-upload";
import { useFeedback } from "@/components/ui/toast";
import { UsernameInput } from "@/components/ui/username-input";

function toSlugSuggestion(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export default function CreatePlatformOrganizationPage() {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement | null>(null);
  const { setError, setNotice } = useFeedback();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  useAutoFocusFirstField(formRef, !loading, wizardStep);

  // Stage 1: Organization Details
  const logoFileRef = useRef<HTMLInputElement | null>(null);
  const [orgName, setOrgName] = useState("");
  const [orgSlug, setOrgSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [orgAddress, setOrgAddress] = useState("");
  const [orgLogoDraft, setOrgLogoDraft] = useState<{
    previewUrl: string;
    payload: UploadImageAssetDto;
  } | null>(null);

  // Stage 2: Organization Owner
  const [ownerFullName, setOwnerFullName] = useState("");
  const [ownerUsername, setOwnerUsername] = useState("");
  const [ownerUsernameValid, setOwnerUsernameValid] = useState(true);
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("");
  const [ownerTempPassword, setOwnerTempPassword] = useState("");

  // Stage 3: Initial Configuration
  const [initialStatus, setInitialStatus] = useState<"ACTIVE" | "SETUP">("ACTIVE");

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then((res) => {
        if (!active) return;
        if (res.account.scopeType !== "PLATFORM") {
          router.replace(routePathForAccount(res.account));
          return;
        }
        setAccount(res.account);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof ApiClientError && err.status === 401) {
          router.replace("/login");
          return;
        }
        setError(err instanceof ApiClientError ? err.message : "Failed to verify session");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [router, setError]);

  const handleNextStep = () => {
    setError(null);
    if (wizardStep === 1) {
      if (orgName.trim().length < 2 || orgSlug.trim().length < 2) {
        setError("Organization name and lowercase portal slug are required.");
        return;
      }
      setWizardStep(2);
      return;
    }
    if (wizardStep === 2) {
      if (ownerFullName.trim().length < 2 || ownerTempPassword.length < 8) {
        setError("Initial Organization Owner full name and password (min 8 chars) are required.");
        return;
      }
      setWizardStep(3);
      return;
    }
    if (wizardStep === 3) {
      setWizardStep(4);
    }
  };

  const handleOnboardOrg = async (e: FormEvent) => {
    e.preventDefault();
    if (wizardStep !== 4) {
      handleNextStep();
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);

    try {
      const res = await apiFetch<{
        organization: { id: string; name: string; slug: string };
        ownerAccount: { username: string } | null;
      }>("/api/v1/organizations", {
        method: "POST",
        body: JSON.stringify({
          name: orgName,
          slug: orgSlug,
          country: "NG",
          timezone: "Africa/Lagos",
          status: initialStatus,
          ...(contactEmail ? { billingContactEmail: contactEmail } : {}),
          ...(contactPhone ? { billingContactPhone: contactPhone } : {}),
          ...(orgAddress ? { billingAddress: orgAddress } : {}),
          ownerAccount: {
            fullName: ownerFullName,
            ...(ownerUsername.trim() ? { username: ownerUsername.trim() } : {}),
            ...(ownerEmail ? { email: ownerEmail } : {}),
            ...(ownerPhone ? { phoneNumber: ownerPhone } : {}),
            password: ownerTempPassword,
          },
        }),
      });

      if (orgLogoDraft) {
        await apiFetch(`/api/v1/organizations/${res.organization.id}/logo`, {
          method: "POST",
          body: JSON.stringify(orgLogoDraft.payload),
        });
      }

      const params = new URLSearchParams({
        createdName: res.organization.name,
        createdSlug: res.organization.slug,
        ...(res.ownerAccount?.username ? { ownerUsername: res.ownerAccount.username } : {}),
      });
      setNotice(`Created ${res.organization.name}.`);
      router.push(`/platform/organizations?${params.toString()}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to create organization");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell activeNav="platform-orgs" account={account}>
      <PageHeader
        breadcrumbs={["Platform", "Organizations", "Create Organization"]}
        title="Create School Organization"
        subtitle={`Step ${wizardStep} of 4 — Set up the school organization and its owner account.`}
        actions={
          <Link href="/platform/organizations">
            <SecondaryButton type="button">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Organizations</span>
            </SecondaryButton>
          </Link>
        }
      />

      {loading ? (
        <InlineLoadingState label="Preparing organization onboarding..." />
      ) : (
        <div className="max-w-3xl">
          <SectionCard
            title="Organization Onboarding"
            description="Provision the school group, upload its logo, assign the initial Organization Owner, and choose launch readiness."
          >
            <form ref={formRef} onSubmit={handleOnboardOrg} className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-semibold">
                {[
                  { step: 1 as const, label: "1. Organization" },
                  { step: 2 as const, label: "2. Owner" },
                  { step: 3 as const, label: "3. Config" },
                  { step: 4 as const, label: "4. Review" },
                ].map((s) => (
                  <button
                    key={s.step}
                    type="button"
                    disabled={s.step > wizardStep}
                    onClick={() => {
                      if (s.step < wizardStep) setWizardStep(s.step);
                    }}
                    className={`px-3 py-2 rounded-[var(--radius-md)] text-center border transition-colors ${
                      wizardStep === s.step
                        ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] border-transparent"
                        : wizardStep > s.step
                          ? "bg-[var(--status-success-bg)] text-[var(--status-success)] border-transparent cursor-pointer"
                          : "bg-[var(--bg-surface-container)] text-[var(--text-muted)] border-[var(--border-subtle)] cursor-default"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {wizardStep === 1 && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold">
                        Organization / School Name
                      </label>
                      <input
                        type="text"
                        required
                        value={orgName}
                        onChange={(e) => {
                          const val = e.target.value;
                          setOrgName(val);
                          if (!slugTouched) setOrgSlug(toSlugSuggestion(val));
                        }}
                        placeholder="Greenfield Schools Group"
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold">Unique Organization Slug</label>
                      <input
                        type="text"
                        required
                        value={orgSlug}
                        onChange={(e) => {
                          setSlugTouched(true);
                          setOrgSlug(e.target.value.toLowerCase());
                        }}
                        placeholder="greenfield"
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold">Contact Email (Optional)</label>
                      <input
                        type="email"
                        value={contactEmail}
                        onChange={(e) => setContactEmail(e.target.value)}
                        placeholder="admin@school.edu.ng"
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold">Contact Phone (Optional)</label>
                      <input
                        type="text"
                        value={contactPhone}
                        onChange={(e) => setContactPhone(e.target.value)}
                        placeholder="+234 800 000 0000"
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-semibold">Address (Optional)</label>
                    <input
                      type="text"
                      value={orgAddress}
                      onChange={(e) => setOrgAddress(e.target.value)}
                      placeholder="Main campus / administrative address"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>

                  <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/40 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-14 h-14 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] flex items-center justify-center overflow-hidden shrink-0">
                        {orgLogoDraft ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={orgLogoDraft.previewUrl}
                            alt="School logo preview"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Building2 className="w-5 h-5 text-[var(--text-muted)]" />
                        )}
                      </div>
                      <div className="text-xs">
                        <p className="font-semibold">School Logo (Optional)</p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          PNG, JPEG, or WebP (max 1.5 MB)
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        ref={logoFileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e: ChangeEvent<HTMLInputElement>) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          void readImageFileForUpload(file)
                            .then((payload) =>
                              setOrgLogoDraft({
                                previewUrl: `data:${payload.mimeType};base64,${payload.base64Data}`,
                                payload,
                              }),
                            )
                            .catch((err) =>
                              setError(err instanceof Error ? err.message : "Invalid logo file"),
                            );
                        }}
                        className="hidden"
                      />
                      <SecondaryButton
                        type="button"
                        onClick={() => logoFileRef.current?.click()}
                        className="py-1.5 px-3 text-xs"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{orgLogoDraft ? "Change" : "Upload Logo"}</span>
                      </SecondaryButton>
                      {orgLogoDraft && (
                        <SecondaryButton
                          type="button"
                          onClick={() => setOrgLogoDraft(null)}
                          className="py-1.5 px-2.5 text-xs"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </SecondaryButton>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {wizardStep === 2 && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold">Owner Full Name</label>
                    <input
                      type="text"
                      required
                      value={ownerFullName}
                      onChange={(e) => setOwnerFullName(e.target.value)}
                      placeholder="Owner Full Name"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </div>
                  <UsernameInput
                    label="Owner Username (Optional)"
                    value={ownerUsername}
                    onChange={setOwnerUsername}
                    onAvailabilityChange={setOwnerUsernameValid}
                  />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold">
                        Owner Email (Optional — for sign-in)
                      </label>
                      <input
                        type="email"
                        autoComplete="off"
                        value={ownerEmail}
                        onChange={(e) => setOwnerEmail(e.target.value)}
                        placeholder="owner@school.edu.ng"
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold">Owner Phone (Optional)</label>
                      <input
                        type="text"
                        value={ownerPhone}
                        onChange={(e) => setOwnerPhone(e.target.value)}
                        placeholder="+234 800 000 0000"
                        className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold">
                      Owner Password (min 8 chars)
                    </label>
                    <PasswordInput
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={ownerTempPassword}
                      onChange={(e) => setOwnerTempPassword(e.target.value)}
                      placeholder="Password (min 8 chars)"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                    <p className="text-[11px] text-[var(--text-muted)]">
                      The owner can update this password anytime in Profile &amp; Security.
                    </p>
                  </div>
                </div>
              )}

              {wizardStep === 3 && (
                <div className="space-y-4">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold">Initial Lifecycle Status</label>
                    <select
                      value={initialStatus}
                      onChange={(e) => setInitialStatus(e.target.value as "ACTIVE" | "SETUP")}
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    >
                      <option value="ACTIVE">
                        ACTIVE — Ready for immediate branch &amp; school operations
                      </option>
                      <option value="SETUP">SETUP — Pre-launch owner preparation stage</option>
                    </select>
                  </div>
                  <div className="p-3.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 text-xs text-[var(--text-muted)] leading-relaxed">
                    Branches, classes, subjects, and academic terms remain independent per branch.
                    The Organization Owner creates branches after signing in, or Super Admin can
                    add branches later from the Organization workspace.
                  </div>
                </div>
              )}

              {wizardStep === 4 && (
                <div className="space-y-4 text-xs">
                  <div className="p-4 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 space-y-2.5">
                    <div className="flex justify-between gap-4">
                      <span className="text-[var(--text-muted)]">Organization Name</span>
                      <span className="font-semibold text-right">{orgName}</span>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-[var(--text-muted)]">Portal Slug</span>
                      <span className="font-mono-tabular font-semibold">{orgSlug}</span>
                    </div>
                    <div className="flex justify-between gap-4 items-center">
                      <span className="text-[var(--text-muted)]">Initial Lifecycle</span>
                      <StatusBadge status={initialStatus}>{initialStatus}</StatusBadge>
                    </div>
                    <div className="flex justify-between gap-4">
                      <span className="text-[var(--text-muted)]">Initial Organization Owner</span>
                      <span className="font-semibold text-right">{ownerFullName}</span>
                    </div>
                    {(contactEmail || contactPhone) && (
                      <div className="flex justify-between gap-4">
                        <span className="text-[var(--text-muted)]">Billing / Contact Info</span>
                        <span className="text-right">
                          {[contactEmail, contactPhone].filter(Boolean).join(" · ")}
                        </span>
                      </div>
                    )}
                    {orgAddress && (
                      <div className="flex justify-between gap-4">
                        <span className="text-[var(--text-muted)]">Address</span>
                        <span className="text-right">{orgAddress}</span>
                      </div>
                    )}
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Both the organization and the owner account will be created together in one
                    step.
                  </p>
                </div>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-[var(--border-subtle)]">
                {wizardStep > 1 ? (
                  <SecondaryButton
                    type="button"
                    onClick={() => setWizardStep((s) => (s - 1) as 1 | 2 | 3 | 4)}
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back</span>
                  </SecondaryButton>
                ) : (
                  <Link href="/platform/organizations">
                    <SecondaryButton type="button">Cancel</SecondaryButton>
                  </Link>
                )}

                {wizardStep < 4 ? (
                  <PrimaryButton
                    key="wizard-continue"
                    type="button"
                    onClick={handleNextStep}
                    disabled={
                      (wizardStep === 1 &&
                        (orgName.trim().length < 2 || orgSlug.trim().length < 2)) ||
                      (wizardStep === 2 &&
                        (ownerFullName.trim().length < 2 || ownerTempPassword.length < 8))
                    }
                  >
                    <span>Continue</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </PrimaryButton>
                ) : (
                  <PrimaryButton
                    key="wizard-submit"
                    type="submit"
                    disabled={
                      submitting ||
                      orgName.trim().length < 2 ||
                      orgSlug.trim().length < 2 ||
                      ownerFullName.trim().length < 2 ||
                      ownerTempPassword.length < 8
                    }
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{submitting ? "Creating..." : "Confirm & Create Organization"}</span>
                  </PrimaryButton>
                )}
              </div>
            </form>
          </SectionCard>
        </div>
      )}
    </AppShell>
  );
}
