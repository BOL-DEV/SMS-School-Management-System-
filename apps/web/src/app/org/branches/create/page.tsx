"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { ArrowLeft, Info, Plus } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  PageHeader,
  PageLoadingState,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
} from "@/components/ui/stitch-primitives";
import { useToast } from "@/components/ui/toast";
import { ApiClientError, apiFetch, routePathForAccount } from "@/lib/api-client";

function deriveSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function deriveCode(name: string): string {
  const words = name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "";
  if (words.length === 1) return words[0].slice(0, 6);
  return words
    .map((w) => w[0])
    .join("")
    .slice(0, 6);
}

export default function CreateOrganizationBranchPage() {
  const router = useRouter();
  const feedback = useToast();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [codeTouched, setCodeTouched] = useState(false);
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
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

  const [leadershipMode, setLeadershipMode] = useState<"skip" | "create">("skip");
  const [headFullName, setHeadFullName] = useState("");
  const [headEmail, setHeadEmail] = useState("");
  const [headPassword, setHeadPassword] = useState("");

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then((res) => {
        if (!active) return;
        setAccount(res.account);
        setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router]);

  const handleNameChange = (val: string) => {
    setName(val);
    if (!codeTouched) setCode(deriveCode(val));
    if (!slugTouched) setSlug(deriveSlug(val));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{ branch: { slug: string; name: string } }>("/api/v1/branches", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          code: code.trim().toUpperCase(),
          slug: slug.trim().toLowerCase(),
          ...(address.trim() ? { address: address.trim() } : {}),
          ...(phoneNumber.trim() ? { phoneNumber: phoneNumber.trim() } : {}),
          resultEntryMode: entryMode,
          approvalMode,
          cumulativeVisibilityMode: cumulativeMode,
          annualResultMode: annualMode,
          ...(leadershipMode === "create"
            ? {
                initialHead: {
                  fullName: headFullName.trim(),
                  ...(headEmail.trim() ? { email: headEmail.trim() } : {}),
                  password: headPassword,
                },
              }
            : {}),
        }),
      });
      feedback.success(`Created branch "${res.branch.name}".`);
      router.push(`/org/branches/${res.branch.slug}`);
    } catch (err) {
      feedback.error(err instanceof ApiClientError ? err.message : "Failed to create branch");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <AppShell activeNav="org-branches" account={account}>
        <PageLoadingState label="Loading Branch Setup..." cards={0} />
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

  return (
    <AppShell activeNav="org-branches" account={account}>
      <div className="max-w-4xl space-y-6">
        <Link
          href="/org/branches"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Branches</span>
        </Link>

        <PageHeader
          breadcrumbs={[account?.organizationName ?? "Organization", "Branches", "Create Branch"]}
          title="Create Branch"
          subtitle="Set up a new independent school branch under your organization."
        />

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* SECTION 1 — BASIC INFORMATION */}
          <SectionCard
            title="Basic Information"
            description="Core identity and campus location for this branch."
          >
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="sm:col-span-2 flex flex-col gap-1.5">
                  <span className="text-xs font-semibold">
                    Branch Name <span className="text-[var(--status-danger)]">*</span>
                  </span>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="e.g. Victoria Island Campus"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold">
                    Branch Code <span className="text-[var(--status-danger)]">*</span>
                  </span>
                  <input
                    type="text"
                    required
                    value={code}
                    onChange={(e) => {
                      setCodeTouched(true);
                      setCode(e.target.value.toUpperCase());
                    }}
                    placeholder="e.g. VIC"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold">
                    URL Slug <span className="text-[var(--status-danger)]">*</span>
                  </span>
                  <input
                    type="text"
                    required
                    value={slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setSlug(e.target.value.toLowerCase());
                    }}
                    placeholder="e.g. victoria-island-campus"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-semibold">Branch Phone (Optional)</span>
                  <input
                    type="text"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="+234 800 000 0000"
                    className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm font-mono-tabular"
                  />
                </label>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold">Location / Address</span>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="e.g. 24 Adeola Odeku Street, Victoria Island, Lagos"
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
              </label>
            </div>
          </SectionCard>

          {/* SECTION 2 — RESULT CONFIGURATION */}
          <SectionCard
            title="Result Configuration"
            description="Define how results are entered and approved specifically for this branch."
            actions={
              <span className="px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-muted)]">
                Branch-Specific
              </span>
            }
          >
            <div className="space-y-5">
              <fieldset className="space-y-2.5">
                <legend className="text-xs font-semibold">Result Entry Model</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      {
                        value: "CLASS_TEACHER",
                        title: "Class Teacher",
                        desc: "Class Teachers enter results for all subjects in their assigned classes.",
                      },
                      {
                        value: "SUBJECT_TEACHER",
                        title: "Subject Teacher",
                        desc: "Subject Teachers enter scores for assigned subjects; Class Teachers review submissions.",
                      },
                    ] as const
                  ).map((opt) => {
                    const selected = entryMode === opt.value;
                    return (
                      <label
                        key={opt.value}
                        className={`flex items-start gap-3 p-4 rounded-[var(--radius-md)] border cursor-pointer transition-colors ${
                          selected
                            ? "border-[var(--brand-primary)] bg-[var(--bg-surface-container)]"
                            : "border-[var(--border-subtle)] hover:bg-[var(--bg-surface-container)]/50"
                        }`}
                      >
                        <input
                          type="radio"
                          name="entryMode"
                          checked={selected}
                          onChange={() => setEntryMode(opt.value)}
                          className="mt-0.5"
                        />
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold">{opt.title}</span>
                            {selected && (
                              <span className="px-1.5 py-0.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] text-[10px] font-bold">
                                Selected
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-muted)]">{opt.desc}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <fieldset className="space-y-2.5">
                <legend className="text-xs font-semibold">Result Approval</legend>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      {
                        value: "REQUIRES_APPROVAL",
                        title: "Requires Branch Head Approval",
                        desc: "Results require Branch Head approval before publication.",
                      },
                      {
                        value: "DIRECT_PUBLISH",
                        title: "Direct Publication",
                        desc: "Results can be published without a separate Branch Head approval step.",
                      },
                    ] as const
                  ).map((opt) => {
                    const selected = approvalMode === opt.value;
                    return (
                      <label
                        key={opt.value}
                        className={`flex items-start gap-3 p-4 rounded-[var(--radius-md)] border cursor-pointer transition-colors ${
                          selected
                            ? "border-[var(--brand-primary)] bg-[var(--bg-surface-container)]"
                            : "border-[var(--border-subtle)] hover:bg-[var(--bg-surface-container)]/50"
                        }`}
                      >
                        <input
                          type="radio"
                          name="approvalMode"
                          checked={selected}
                          onChange={() => setApprovalMode(opt.value)}
                          className="mt-0.5"
                        />
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold">{opt.title}</span>
                            {selected && (
                              <span className="px-1.5 py-0.5 rounded-[var(--radius-sm)] bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] text-[10px] font-bold">
                                Selected
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[var(--text-muted)]">{opt.desc}</p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

              <div className="p-3 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-start gap-2 text-xs text-[var(--text-muted)]">
                <Info className="w-4 h-4 shrink-0 mt-0.5" />
                <p>
                  Each branch operates independently. Creating this branch will not copy academic
                  sessions, terms, classes, subjects, grading scales, students, or staff from any
                  existing branch.
                </p>
              </div>
            </div>
          </SectionCard>

          {/* SECTION 3 — BRANCH LEADERSHIP */}
          <SectionCard
            title="Branch Leadership"
            description="Optionally create and assign a Branch Head now, or assign one later."
            actions={
              <span className="px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-muted)]">
                Optional
              </span>
            }
          >
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label
                  className={`flex items-start gap-3 p-4 rounded-[var(--radius-md)] border cursor-pointer ${
                    leadershipMode === "skip"
                      ? "border-[var(--brand-primary)] bg-[var(--bg-surface-container)]"
                      : "border-[var(--border-subtle)]"
                  }`}
                >
                  <input
                    type="radio"
                    name="leadershipMode"
                    checked={leadershipMode === "skip"}
                    onChange={() => setLeadershipMode("skip")}
                    className="mt-0.5"
                  />
                  <div className="space-y-1">
                    <span className="text-sm font-semibold block">Skip and assign later</span>
                    <span className="text-xs text-[var(--text-muted)]">
                      Create the branch first and assign a Branch Head in Organization Staff or Edit
                      Branch later.
                    </span>
                  </div>
                </label>

                <label
                  className={`flex items-start gap-3 p-4 rounded-[var(--radius-md)] border cursor-pointer ${
                    leadershipMode === "create"
                      ? "border-[var(--brand-primary)] bg-[var(--bg-surface-container)]"
                      : "border-[var(--border-subtle)]"
                  }`}
                >
                  <input
                    type="radio"
                    name="leadershipMode"
                    checked={leadershipMode === "create"}
                    onChange={() => setLeadershipMode("create")}
                    className="mt-0.5"
                  />
                  <div className="space-y-1">
                    <span className="text-sm font-semibold block">Create Branch Head now</span>
                    <span className="text-xs text-[var(--text-muted)]">
                      Atomically provision an active Branch Head account for this branch.
                    </span>
                  </div>
                </label>
              </div>

              {leadershipMode === "create" && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">
                      Full Name <span className="text-[var(--status-danger)]">*</span>
                    </span>
                    <input
                      type="text"
                      required={leadershipMode === "create"}
                      value={headFullName}
                      onChange={(e) => setHeadFullName(e.target.value)}
                      placeholder="e.g. Mrs. Amina Yusuf"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">Email (Optional)</span>
                    <input
                      type="email"
                      autoComplete="off"
                      value={headEmail}
                      onChange={(e) => setHeadEmail(e.target.value)}
                      placeholder="head@school.edu.ng"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-semibold">
                      Password (min 8 chars) <span className="text-[var(--status-danger)]">*</span>
                    </span>
                    <input
                      type="password"
                      required={leadershipMode === "create"}
                      minLength={8}
                      autoComplete="new-password"
                      value={headPassword}
                      onChange={(e) => setHeadPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                    />
                  </label>
                </div>
              )}
            </div>
          </SectionCard>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[var(--border-subtle)]">
            <p className="text-xs text-[var(--text-muted)]">
              No students, teachers, or academic records are auto-generated on creation.
            </p>
            <div className="flex items-center gap-2.5">
              <Link href="/org/branches">
                <SecondaryButton type="button">Cancel</SecondaryButton>
              </Link>
              <PrimaryButton
                type="submit"
                disabled={
                  submitting ||
                  name.trim().length < 2 ||
                  code.trim().length < 2 ||
                  slug.trim().length < 2 ||
                  (leadershipMode === "create" &&
                    (headFullName.trim().length < 2 || headPassword.length < 8))
                }
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{submitting ? "Creating..." : "Create Branch"}</span>
              </PrimaryButton>
            </div>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
