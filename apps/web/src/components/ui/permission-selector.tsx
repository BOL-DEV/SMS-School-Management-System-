"use client";

import {
  BRANCH_ADMIN_PERMISSION_DEFINITIONS,
  PERMISSIONS,
  type ScopedPermissionDefinition,
} from "@bolxolve/contracts";

export interface PermissionPreset {
  label: string;
  keys: string[];
}

export const PLATFORM_PERMISSION_PRESETS: PermissionPreset[] = [
  {
    label: "Operations & Support",
    keys: [
      PERMISSIONS.PLATFORM_OVERVIEW_VIEW,
      PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
      PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
      PERMISSIONS.PLATFORM_DOMAINS_MANAGE,
      PERMISSIONS.PLATFORM_AUDIT_VIEW,
    ],
  },
  {
    label: "Organization Manager",
    keys: [
      PERMISSIONS.PLATFORM_OVERVIEW_VIEW,
      PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
      PERMISSIONS.PLATFORM_ORGANIZATIONS_MANAGE,
    ],
  },
  {
    label: "Billing Operations",
    keys: [
      PERMISSIONS.PLATFORM_OVERVIEW_VIEW,
      PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
      PERMISSIONS.PLATFORM_BILLING_VIEW,
      PERMISSIONS.PLATFORM_BILLING_MANAGE,
    ],
  },
  {
    label: "Security & Audit",
    keys: [PERMISSIONS.PLATFORM_OVERVIEW_VIEW, PERMISSIONS.PLATFORM_AUDIT_VIEW],
  },
  {
    label: "Config & Admins",
    keys: [
      PERMISSIONS.PLATFORM_OVERVIEW_VIEW,
      PERMISSIONS.PLATFORM_CONFIG_MANAGE,
      PERMISSIONS.PLATFORM_ADMINS_MANAGE,
    ],
  },
  {
    label: "Read-Only Analyst",
    keys: [
      PERMISSIONS.PLATFORM_OVERVIEW_VIEW,
      PERMISSIONS.PLATFORM_ORGANIZATIONS_VIEW,
      PERMISSIONS.PLATFORM_BILLING_VIEW,
      PERMISSIONS.PLATFORM_AUDIT_VIEW,
    ],
  },
];

export const ORGANIZATION_PERMISSION_PRESETS: PermissionPreset[] = [
  {
    label: "Branch Manager (No Billing)",
    keys: [
      PERMISSIONS.ORGANIZATION_VIEW,
      PERMISSIONS.BRANCHES_VIEW,
      PERMISSIONS.BRANCHES_CREATE,
      PERMISSIONS.BRANCHES_UPDATE,
      PERMISSIONS.BRANCHES_ARCHIVE,
      PERMISSIONS.STUDENTS_VIEW,
      PERMISSIONS.TEACHERS_VIEW,
      PERMISSIONS.RESULTS_VIEW,
      PERMISSIONS.REPORTS_VIEW,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.NOTIFICATIONS_MANAGE,
    ],
  },
  {
    label: "Billing & Invoices",
    keys: [
      PERMISSIONS.ORGANIZATION_VIEW,
      PERMISSIONS.BRANCHES_VIEW,
      PERMISSIONS.SUBSCRIPTION_VIEW,
      PERMISSIONS.SUBSCRIPTION_MANAGE,
      PERMISSIONS.BILLING_PROFILE_VIEW,
      PERMISSIONS.BILLING_PROFILE_UPDATE,
      PERMISSIONS.INVOICES_VIEW,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.NOTIFICATIONS_MANAGE,
    ],
  },
  {
    label: "People & Access",
    keys: [
      PERMISSIONS.ORGANIZATION_VIEW,
      PERMISSIONS.BRANCHES_VIEW,
      PERMISSIONS.ACCOUNTS_VIEW,
      PERMISSIONS.ACCOUNTS_CREATE,
      PERMISSIONS.ACCOUNTS_UPDATE,
      PERMISSIONS.ACCOUNTS_SUSPEND,
      PERMISSIONS.ROLES_MANAGE,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.NOTIFICATIONS_MANAGE,
    ],
  },
  {
    label: "Academic Oversight (View Only)",
    keys: [
      PERMISSIONS.ORGANIZATION_VIEW,
      PERMISSIONS.BRANCHES_VIEW,
      PERMISSIONS.STUDENTS_VIEW,
      PERMISSIONS.TEACHERS_VIEW,
      PERMISSIONS.RESULTS_VIEW,
      PERMISSIONS.REPORTS_VIEW,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.NOTIFICATIONS_MANAGE,
    ],
  },
  {
    label: "Branch Operations & Academics",
    keys: [
      PERMISSIONS.ORGANIZATION_VIEW,
      PERMISSIONS.BRANCHES_VIEW,
      PERMISSIONS.BRANCHES_UPDATE,
      PERMISSIONS.BRANCH_SETTINGS_MANAGE,
      PERMISSIONS.STUDENTS_VIEW,
      PERMISSIONS.STUDENTS_CREATE,
      PERMISSIONS.STUDENTS_UPDATE,
      PERMISSIONS.STUDENTS_ENROLL,
      PERMISSIONS.TEACHERS_VIEW,
      PERMISSIONS.TEACHERS_CREATE,
      PERMISSIONS.TEACHERS_ASSIGN,
      PERMISSIONS.ACADEMICS_MANAGE,
      PERMISSIONS.SUBJECTS_MANAGE,
      PERMISSIONS.PORTAL_MANAGE,
      PERMISSIONS.RESULTS_VIEW,
      PERMISSIONS.REPORTS_VIEW,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.NOTIFICATIONS_MANAGE,
    ],
  },
  {
    label: "Domains & Settings",
    keys: [
      PERMISSIONS.ORGANIZATION_VIEW,
      PERMISSIONS.ORGANIZATION_UPDATE,
      PERMISSIONS.DOMAINS_VIEW,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.NOTIFICATIONS_MANAGE,
    ],
  },
];

export const BRANCH_PERMISSION_PRESETS: PermissionPreset[] = [
  {
    label: "Branch Manager (Full)",
    keys: BRANCH_ADMIN_PERMISSION_DEFINITIONS.map((p) => p.key),
  },
  {
    label: "Exam Officer",
    keys: [
      PERMISSIONS.BRANCHES_VIEW,
      PERMISSIONS.STUDENTS_VIEW,
      PERMISSIONS.TEACHERS_VIEW,
      PERMISSIONS.ACADEMICS_MANAGE,
      PERMISSIONS.SUBJECTS_MANAGE,
      PERMISSIONS.GRADING_SCALE_MANAGE,
      PERMISSIONS.ASSESSMENT_CONFIGURE,
      PERMISSIONS.RESULTS_VIEW,
      PERMISSIONS.RESULTS_APPROVE,
      PERMISSIONS.RESULTS_PUBLISH,
      PERMISSIONS.RESULTS_CORRECT,
      PERMISSIONS.RESULTS_RESOLVE_EXCEPTION,
      PERMISSIONS.RESULTS_ANNUAL_FINALIZE,
      PERMISSIONS.REPORTS_VIEW,
      PERMISSIONS.REPORTS_MANAGE_TEMPLATES,
      PERMISSIONS.REPORTS_ACTIVATE_TEMPLATES,
      PERMISSIONS.REPORTS_COMMENTS_MANAGE,
      PERMISSIONS.REPORTS_GENERATE,
      PERMISSIONS.REPORTS_PUBLISH,
      PERMISSIONS.REPORTS_REVOKE,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.NOTIFICATIONS_MANAGE,
    ],
  },
  {
    label: "Admissions Registrar",
    keys: [
      PERMISSIONS.BRANCHES_VIEW,
      PERMISSIONS.STUDENTS_VIEW,
      PERMISSIONS.STUDENTS_CREATE,
      PERMISSIONS.STUDENTS_UPDATE,
      PERMISSIONS.STUDENTS_ENROLL,
      PERMISSIONS.PORTAL_MANAGE,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.NOTIFICATIONS_MANAGE,
    ],
  },
  {
    label: "Academic Coordinator",
    keys: [
      PERMISSIONS.BRANCHES_VIEW,
      PERMISSIONS.ACADEMICS_MANAGE,
      PERMISSIONS.SUBJECTS_MANAGE,
      PERMISSIONS.TEACHERS_VIEW,
      PERMISSIONS.TEACHERS_CREATE,
      PERMISSIONS.TEACHERS_ASSIGN,
      PERMISSIONS.STUDENTS_VIEW,
      PERMISSIONS.STUDENTS_ENROLL,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.NOTIFICATIONS_MANAGE,
    ],
  },
  {
    label: "Results & Reports",
    keys: [
      PERMISSIONS.BRANCHES_VIEW,
      PERMISSIONS.STUDENTS_VIEW,
      PERMISSIONS.RESULTS_VIEW,
      PERMISSIONS.RESULTS_APPROVE,
      PERMISSIONS.RESULTS_PUBLISH,
      PERMISSIONS.RESULTS_ANNUAL_FINALIZE,
      PERMISSIONS.REPORTS_VIEW,
      PERMISSIONS.REPORTS_GENERATE,
      PERMISSIONS.REPORTS_PUBLISH,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.NOTIFICATIONS_MANAGE,
    ],
  },
  {
    label: "Staff & Access Admin",
    keys: [
      PERMISSIONS.BRANCHES_VIEW,
      PERMISSIONS.ACCOUNTS_VIEW,
      PERMISSIONS.ACCOUNTS_CREATE,
      PERMISSIONS.ACCOUNTS_UPDATE,
      PERMISSIONS.ACCOUNTS_SUSPEND,
      PERMISSIONS.ROLES_MANAGE,
      PERMISSIONS.TEACHERS_VIEW,
      PERMISSIONS.TEACHERS_CREATE,
      PERMISSIONS.NOTIFICATIONS_VIEW,
      PERMISSIONS.NOTIFICATIONS_MANAGE,
    ],
  },
  {
    label: "Viewer (Read-Only)",
    keys: [
      PERMISSIONS.BRANCHES_VIEW,
      PERMISSIONS.STUDENTS_VIEW,
      PERMISSIONS.TEACHERS_VIEW,
      PERMISSIONS.RESULTS_VIEW,
      PERMISSIONS.REPORTS_VIEW,
      PERMISSIONS.NOTIFICATIONS_VIEW,
    ],
  },
];

export function filterPresetsByAllowedKeys(
  presets: PermissionPreset[],
  allowedKeys: string[],
): PermissionPreset[] {
  const allowedSet = new Set(allowedKeys);
  return presets
    .map((p) => ({
      label: p.label,
      keys: p.keys.filter((k) => allowedSet.has(k)),
    }))
    .filter((p) => p.keys.length > 0);
}

export function PermissionSelector({
  definitions,
  selectedKeys,
  onChange,
  presets,
  disabled = false,
}: {
  definitions: ScopedPermissionDefinition[];
  selectedKeys: string[];
  onChange: (nextKeys: string[]) => void;
  presets?: PermissionPreset[];
  disabled?: boolean;
}) {
  const toggleKey = (key: string) => {
    if (disabled) return;
    if (selectedKeys.includes(key)) {
      onChange(selectedKeys.filter((k) => k !== key));
    } else {
      onChange([...selectedKeys, key]);
    }
  };

  const selectedSet = new Set(selectedKeys);

  const isPresetActive = (preset: PermissionPreset) =>
    preset.keys.length > 0 && preset.keys.every((k) => selectedSet.has(k));

  const togglePreset = (target: PermissionPreset) => {
    if (disabled) return;
    if (!isPresetActive(target)) {
      onChange([...new Set([...selectedKeys, ...target.keys])]);
      return;
    }

    const targetSet = new Set(target.keys);
    const protectedKeys = new Set<string>();
    for (const other of presets ?? []) {
      if (other.label === target.label) continue;
      if (!isPresetActive(other)) continue;
      // Ignore smaller presets whose permissions are strictly covered by the preset being removed.
      if (other.keys.every((k) => targetSet.has(k))) continue;
      for (const key of other.keys) {
        protectedKeys.add(key);
      }
    }

    onChange(
      selectedKeys.filter((key) => !targetSet.has(key) || protectedKeys.has(key)),
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold">
            Permissions ({selectedKeys.length} of {definitions.length} selected)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange(definitions.map((d) => d.key))}
              className="px-2 py-0.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)] hover:border-[var(--brand-primary)] text-[11px] font-medium disabled:opacity-50"
            >
              Select All
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange([])}
              className="px-2 py-0.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)] hover:border-[var(--border-strong)] text-[11px] font-medium text-[var(--text-muted)] disabled:opacity-50"
            >
              Clear
            </button>
          </div>
        </div>

        {presets && presets.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[var(--text-muted)] mr-0.5">
              Quick Presets (select 1 or more):
            </span>
            {presets.map((preset) => {
              const active = isPresetActive(preset);
              return (
                <button
                  key={preset.label}
                  type="button"
                  aria-pressed={active}
                  disabled={disabled}
                  onClick={() => togglePreset(preset)}
                  className={`px-2 py-0.5 rounded-[var(--radius-md)] border text-[11px] font-medium transition-colors disabled:opacity-50 ${
                    active
                      ? "border-[var(--brand-primary)] bg-[var(--brand-primary)]/15 text-[var(--text-primary)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-surface-container)] hover:border-[var(--brand-primary)]"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
        {definitions.map((perm) => {
          const checked = selectedKeys.includes(perm.key);
          return (
            <label
              key={perm.key}
              className={`flex items-start gap-2.5 p-2.5 rounded-[var(--radius-md)] border cursor-pointer transition-colors ${
                checked
                  ? "border-[var(--brand-primary)]/60 bg-[var(--brand-primary)]/5"
                  : "border-[var(--border-subtle)] bg-[var(--bg-canvas)] hover:bg-[var(--bg-surface-container)]/50"
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={() => toggleKey(perm.key)}
                className="mt-0.5 accent-[var(--brand-primary)]"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-xs text-[var(--text-primary)]">
                    {perm.label}
                  </span>
                  <span className="font-mono-tabular text-[10px] text-[var(--text-muted)] shrink-0">
                    {perm.key}
                  </span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5">{perm.description}</p>
              </div>
            </label>
          );
        })}
      </div>
    </div>
  );
}
