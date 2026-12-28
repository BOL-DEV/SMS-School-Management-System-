"use client";

import { useEffect, useState } from "react";
import { Building2, Check, Copy, Globe, ShieldCheck } from "lucide-react";
import {
  EmptyState,
  InlineLoadingState,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import type { OrganizationDomainDto } from "@/lib/platform-types";

interface BranchSubdomainInfo {
  branchId: string;
  branchName: string;
  branchCode: string;
  branchSlug: string;
  branchStatus: string;
  hostname: string;
}

interface OrgDomainsResponse {
  defaultSubdomain: string;
  platformBaseDomain: string;
  allowCustomDomains: boolean;
  branchSubdomains: BranchSubdomainInfo[];
  domains: OrganizationDomainDto[];
}

export function OrgDomainsReadonlySection({
  organizationId,
  organizationName,
  organizationStatus,
}: {
  organizationId: string;
  organizationName: string;
  organizationStatus: string;
}) {
  const [data, setData] = useState<OrgDomainsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedHost, setCopiedHost] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch<OrgDomainsResponse>(`/api/v1/organizations/${encodeURIComponent(organizationId)}/domains`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof ApiClientError ? err.message : "Unable to load organization domains.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [organizationId]);

  const handleCopyHost = (hostname: string) => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(`https://${hostname}`).then(() => {
      setCopiedHost(hostname);
      window.setTimeout(() => {
        setCopiedHost((prev) => (prev === hostname ? null : prev));
      }, 2000);
    });
  };

  const routingActive = organizationStatus === "ACTIVE" || organizationStatus === "SETUP";

  return (
    <SectionCard
      title="Domains & Portal URLs"
      description="View your school's dynamic platform subdomains and custom domain mappings configured by Platform Support."
      actions={
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--text-muted)]">
          <ShieldCheck className="w-3 h-3" />
          <span>View-Only · Managed by Platform Admin</span>
        </span>
      }
    >
      {loading ? (
        <InlineLoadingState label="Loading portal domains..." />
      ) : error ? (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-error)]/40 bg-[var(--status-error-bg)] px-3.5 py-2.5 text-xs text-[var(--status-error)]">
          {error}
        </div>
      ) : data ? (
        <div className="space-y-5">
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] uppercase font-semibold tracking-wider text-[var(--text-muted)]">
                  Default Organization Subdomain
                </p>
                <p className="font-mono-tabular text-sm font-semibold mt-0.5">
                  {data.defaultSubdomain}
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  Automatically routes all staff, teachers, and students of {organizationName}.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <StatusBadge status={organizationStatus} dot>
                  {routingActive ? "ROUTING ACTIVE" : "LOCKED"}
                </StatusBadge>
                <SecondaryButton
                  type="button"
                  onClick={() => handleCopyHost(data.defaultSubdomain)}
                  className="py-1 px-2.5 text-[11px]"
                >
                  {copiedHost === data.defaultSubdomain ? (
                    <Check className="w-3 h-3" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedHost === data.defaultSubdomain ? "Copied" : "Copy URL"}</span>
                </SecondaryButton>
              </div>
            </div>

            {data.branchSubdomains.length > 0 && (
              <div className="pt-3 border-t border-[var(--border-subtle)] space-y-2">
                <p className="text-[11px] uppercase font-semibold tracking-wider text-[var(--text-muted)]">
                  Dynamic Branch Subdomains ({data.branchSubdomains.length})
                </p>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {data.branchSubdomains.map((b) => (
                    <div
                      key={b.branchId}
                      className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium truncate">
                          <Building2 className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                          <span className="truncate">{b.branchName}</span>
                          <span className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                            ({b.branchCode})
                          </span>
                        </div>
                        <p className="font-mono-tabular text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                          {b.hostname}
                        </p>
                      </div>
                      <SecondaryButton
                        type="button"
                        onClick={() => handleCopyHost(b.hostname)}
                        className="py-1 px-2 text-[11px] shrink-0"
                      >
                        {copiedHost === b.hostname ? (
                          <Check className="w-3 h-3" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </SecondaryButton>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold">
                Configured Custom Domains &amp; Branch Aliases ({data.domains.length})
              </p>
            </div>

            {data.domains.length === 0 ? (
              <EmptyState
                icon={<Globe className="w-5 h-5" />}
                title="Using default platform subdomains"
                description="Your school operates seamlessly on the platform subdomains above. Contact Platform Support if you want to connect your own school domain or branch-specific domain."
              />
            ) : (
              <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                    <tr>
                      <th className="px-4 py-2.5">Hostname</th>
                      <th className="px-4 py-2.5">Target</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5">SSL</th>
                      <th className="px-4 py-2.5 text-right">URL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {data.domains.map((dom) => (
                      <tr key={dom.id}>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono-tabular font-semibold">{dom.hostname}</span>
                            {dom.isPrimary && <StatusBadge tone="info">PRIMARY</StatusBadge>}
                          </div>
                          <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                            {dom.hostname.endsWith(`.${data.platformBaseDomain}`)
                              ? "Platform Subdomain"
                              : "Custom Domain"}
                            {dom.verifiedAt ? ` · Verified ${dom.verifiedAt.slice(0, 10)}` : ""}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          {dom.branch ? (
                            <span className="font-medium">
                              {dom.branch.name}{" "}
                              <span className="text-[var(--text-muted)] font-mono-tabular">
                                ({dom.branch.code})
                              </span>
                            </span>
                          ) : (
                            <span className="text-[var(--text-muted)]">Organization-wide</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={dom.status} dot>
                            {dom.status}
                          </StatusBadge>
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={dom.sslStatus}>{dom.sslStatus}</StatusBadge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <SecondaryButton
                            type="button"
                            onClick={() => handleCopyHost(dom.hostname)}
                            className="py-1 px-2 text-[11px]"
                          >
                            {copiedHost === dom.hostname ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                          </SecondaryButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </SectionCard>
  );
}
