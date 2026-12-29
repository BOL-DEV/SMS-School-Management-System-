"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Globe, ShieldCheck } from "lucide-react";
import {
  EmptyState,
  InlineLoadingState,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import type { OrganizationDomainDto } from "@/lib/platform-types";

interface OrgDomainsResponse {
  defaultSubdomain: string | null;
  platformBaseDomain: string | null;
  allowCustomDomains: boolean;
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
      description="View your school's platform subdomain and any custom school or branch domains configured by Platform Support."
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
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-2">
            {data.defaultSubdomain ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase font-semibold tracking-wider text-[var(--text-muted)]">
                    Default School Subdomain
                  </p>
                  <p className="font-mono-tabular text-sm font-semibold mt-0.5">
                    {data.defaultSubdomain}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Shared entry URL for all staff, teachers, and students of {organizationName}.
                    Branch-dedicated domains/subdomains are supported when you bring your own custom
                    domain.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={organizationStatus} dot>
                    {routingActive ? "ROUTING ACTIVE" : "LOCKED"}
                  </StatusBadge>
                  <SecondaryButton
                    type="button"
                    onClick={() => handleCopyHost(data.defaultSubdomain!)}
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
            ) : (
              <div>
                <p className="text-[11px] uppercase font-semibold tracking-wider text-[var(--text-muted)]">
                  Default Platform Subdomain
                </p>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  Platform base domain is not configured yet by Platform Support. Custom school or
                  branch domains registered for {organizationName} appear below.
                </p>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold">
              Configured Custom Domains &amp; Branch Hostnames ({data.domains.length})
            </p>

            {data.domains.length === 0 ? (
              <EmptyState
                icon={<Globe className="w-5 h-5" />}
                title="Using default platform subdomain"
                description="Your school operates on the single platform subdomain above. Contact Platform Support if you want to connect your own school domain or set up custom branch subdomains."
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
                            {Boolean(data.platformBaseDomain) &&
                            dom.hostname.endsWith(`.${data.platformBaseDomain}`)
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
