"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { ArrowLeft, Info, Save } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  PageHeader,
  PageLoadingState,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  useAutoFocusFirstField,
} from "@/components/ui/stitch-primitives";
import { useToast } from "@/components/ui/toast";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";
import type { OrgBranchControlDetailDto } from "@/lib/org-types";

export default function EditOrganizationBranchPage() {
  const params = useParams<{ branchSlug: string }>();
  const branchSlug = params.branchSlug;
  const router = useRouter();
  const formRef = useRef<HTMLFormElement | null>(null);
  const feedback = useToast();

  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [detail, setDetail] = useState<OrgBranchControlDetailDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  useAutoFocusFirstField(formRef, !loading && Boolean(detail));

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");

  const [entryMode, setEntryMode] = useState<"CLASS_TEACHER" | "SUBJECT_TEACHER">(
    "SUBJECT_TEACHER",
  );
  const [approvalMode, setApprovalMode] = useState<"DIRECT_PUBLISH" | "REQUIRES_APPROVAL">(
    "REQUIRES_APPROVAL",
  );
  const [cumulativeMode, setCumulativeMode] = useState<
    "AFTER_EACH_TERM_PUBLICATION" | "MANUAL_RELEASE" | "ANNUAL_ONLY"
  >("AFTER_EACH_TERM_PUBLICATION");
  const [annualMode, setAnnualMode] = useState<"REQUIRED" | "OPTIONAL">("REQUIRED");

  const [selectedHeadId, setSelectedHeadId] = useState<string>("");
  const [initialHeadId, setInitialHeadId] = useState<string>("");

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        if (res.account.scopeType === "ORGANIZATION" && res.account.organizationId) {
          const d = await apiFetch<OrgBranchControlDetailDto>(
            `/api/v1/organizations/${res.account.organizationId}/branches/${branchSlug}/detail`,
          ).catch(() => null);
          if (!active) return;
          if (d) {
            setDetail(d);
            setName(d.branch.name);
            setCode(d.branch.code);
            setAddress(d.branch.address ?? "");
            setPhoneNumber(d.branch.phoneNumber ?? "");
            if (d.branch.branchSettings) {
              setEntryMode(
                d.branch.branchSettings.resultEntryMode as "CLASS_TEACHER" | "SUBJECT_TEACHER",
              );
              setApprovalMode(
                d.branch.branchSettings.approvalMode as "DIRECT_PUBLISH" | "REQUIRES_APPROVAL",
              );
              setCumulativeMode(
                d.branch.branchSettings.cumulativeVisibilityMode as
                  | "AFTER_EACH_TERM_PUBLICATION"
                  | "MANUAL_RELEASE"
                  | "ANNUAL_ONLY",
              );
              setAnnualMode(d.branch.branchSettings.annualResultMode as "REQUIRED" | "OPTIONAL");
            }
            const designatedId = d.branch.branchSettings?.principalSignatoryAccountId ?? null;
            const currentHead =
              (designatedId
                ? d.branchAccounts.find(
                    (a) => !a.studentPortalAccount && !a.teacherProfile && a.id === designatedId,
                  )
                : undefined) ??
              d.branchAccounts.find((a) => !a.studentPortalAccount && !a.teacherProfile);
            setSelectedHeadId(currentHead?.id ?? "");
            setInitialHeadId(currentHead?.id ?? "");
          }
        }
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, branchSlug]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setSubmitting(true);
    try {
      await apiFetch(`/api/v1/branches/${detail.branch.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: name.trim(),
          code: code.trim().toUpperCase(),
          address: address.trim() || null,
          phoneNumber: phoneNumber.trim() || null,
        }),
      });

      await apiFetch(`/api/v1/branches/${detail.branch.id}/settings`, {
        method: "PUT",
        body: JSON.stringify({
          resultEntryMode: entryMode,
          approvalMode,
          cumulativeVisibilityMode: cumulativeMode,
          annualResultMode: annualMode,
        }),
      });

      await apiFetch(`/api/v1/branches/${detail.branch.id}/head`, {
        method: "PUT",
        body: JSON.stringify({
          accountId: selectedHeadId || null,
        }),
      });

      feedback.success(`Updated ${name.trim()} details, settings, and leadership.`);
      router.push(`/org/branches/${detail.branch.slug}`);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to save branch updates");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AppShell activeNav="org-branches" account={account}>
        <PageLoadingState label="Loading Branch Editor..." cards={0} />
      </AppShell>
    );
  }

  if (account && account.scopeType !== "ORGANIZATION") {
    return (
      <AppShell activeNav="org-branches" account={account}>
        <SectionCard title="Organization Scope Required">
          <Link href={routePathForAccount(account)}>
            <PrimaryButton type="button">Go to Your Workspace</PrimaryButton>
          </Link>
        </SectionCard>
      </AppShell>
    );
  }

  if (!detail) {
    return (
      <AppShell activeNav="org-branches" account={account}>
        <SectionCard title="Branch Not Found">
          <Link href="/org/branches">
            <SecondaryButton type="button">Back to Branches</SecondaryButton>
          </Link>
        </SectionCard>
      </AppShell>
    );
  }

  const eligibleStaff = detail.branchAccounts.filter(
    (a) => !a.studentPortalAccount && !a.teacherProfile,
  );
  const currentSettings = detail.branch.branchSettings;
  const isDirty =
    name.trim() !== detail.branch.name ||
    code.trim().toUpperCase() !== detail.branch.code ||
    address.trim() !== (detail.branch.address ?? "") ||
    phoneNumber.trim() !== (detail.branch.phoneNumber ?? "") ||
    entryMode !== (currentSettings?.resultEntryMode ?? "SUBJECT_TEACHER") ||
    approvalMode !== (currentSettings?.approvalMode ?? "REQUIRES_APPROVAL") ||
    cumulativeMode !== (currentSettings?.cumulativeVisibilityMode ?? "AFTER_EACH_TERM_PUBLICATION") ||
    annualMode !== (currentSettings?.annualResultMode ?? "REQUIRED") ||
    selectedHeadId !== initialHeadId;

  return (
    <AppShell activeNav="org-branches" account={account}>
      <div className="max-w-4xl space-y-6">
        <Link
          href={`/org/branches/${detail.branch.slug}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Branch Details</span>
        </Link>

        <PageHeader
          breadcrumbs={[
            account?.organizationName ?? "Organization",
            "Branches",
            detail.branch.name,
            "Edit",
          ]}
          title={`Edit ${detail.branch.name}`}
          subtitle="Update branch identity, leadership assignment, and result workflow configuration."
          meta={<StatusBadge status={detail.branch.status}>{detail.branch.code}</StatusBadge>}
        />

        <form ref={formRef} onSubmit={handleSave} className="space-y-6">
          <SectionCard
            title="Branch Information"
            description="Identity, unique branch code, and physical campus location."
          >
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="sm:col-span-2 flex flex-col gap-1.5">
                  <span className="text-xs font-semibold">Branch Name</span>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold">Branch Code</span>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold">Address</span>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Street address"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold">Phone Number</span>
                  <input
                    type="text"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="+234 800 000 0000"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                  />
                </label>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="Result & Academic Policies"
            description="Configure result entry and approval mode specifically for this branch."
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">Result Entry Model</span>
                <select
                  value={entryMode}
                  onChange={(e) =>
                    setEntryMode(e.target.value as "CLASS_TEACHER" | "SUBJECT_TEACHER")
                  }
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="CLASS_TEACHER">CLASS_TEACHER — Class Teacher enters all scores</option>
                  <option value="SUBJECT_TEACHER">
                    SUBJECT_TEACHER — Subject Teachers enter, Class Teacher reviews
                  </option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">Result Approval Mode</span>
                <select
                  value={approvalMode}
                  onChange={(e) =>
                    setApprovalMode(e.target.value as "DIRECT_PUBLISH" | "REQUIRES_APPROVAL")
                  }
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="REQUIRES_APPROVAL">
                    REQUIRES_APPROVAL — Branch Head approval required
                  </option>
                  <option value="DIRECT_PUBLISH">
                    DIRECT_PUBLISH — No separate Branch Head sign-off
                  </option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">Cumulative Visibility</span>
                <select
                  value={cumulativeMode}
                  onChange={(e) =>
                    setCumulativeMode(
                      e.target.value as
                        | "AFTER_EACH_TERM_PUBLICATION"
                        | "MANUAL_RELEASE"
                        | "ANNUAL_ONLY",
                    )
                  }
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="AFTER_EACH_TERM_PUBLICATION">After Each Term Publication</option>
                  <option value="MANUAL_RELEASE">Manual Release</option>
                  <option value="ANNUAL_ONLY">Annual Only</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">Annual Result Mode</span>
                <select
                  value={annualMode}
                  onChange={(e) => setAnnualMode(e.target.value as "REQUIRED" | "OPTIONAL")}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="REQUIRED">Required</option>
                  <option value="OPTIONAL">Optional</option>
                </select>
              </label>
            </div>
          </SectionCard>

          <SectionCard
            title="Branch Leadership"
            description={`Assign or reassign the Branch Head for ${detail.branch.name}.`}
          >
            <div className="space-y-4">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">Assigned Branch Head</span>
                <select
                  value={selectedHeadId}
                  onChange={(e) => setSelectedHeadId(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                >
                  <option value="">Unassigned (No Branch Head assigned)</option>
                  {eligibleStaff.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.fullName} (@{staff.username})
                      {staff.email ? ` · ${staff.email}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-start gap-2 text-xs text-[var(--text-muted)]">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <p>
                  Only administrator accounts already assigned to {detail.branch.name} appear here
                  (teacher and student accounts are excluded). Need a new Branch Head?{" "}
                  <Link href="/org/staff?create=1" className="underline">
                    Create a Branch Administrator in Organization Staff
                  </Link>
                  .
                </p>
              </div>
            </div>
          </SectionCard>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[var(--border-subtle)]">
            <p className="text-xs text-[var(--text-muted)]">
              Saving changes never deletes students, teachers, classes, or historical results.
            </p>
            <div className="flex items-center gap-2.5">
              <Link href={`/org/branches/${detail.branch.slug}`}>
                <SecondaryButton type="button">Cancel</SecondaryButton>
              </Link>
              <PrimaryButton type="submit" disabled={!isDirty || submitting}>
                <Save className="w-3.5 h-3.5" />
                <span>{submitting ? "Saving..." : "Save Changes"}</span>
              </PrimaryButton>
            </div>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
