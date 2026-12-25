"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { apiFetch } from "@/lib/api-client";

export interface UsernameInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  label?: string;
  placeholder?: string;
  hint?: string;
  disabled?: boolean;
  required?: boolean;
  excludeAccountId?: string;
  onAvailabilityChange?: (isAvailableOrEmpty: boolean) => void;
  className?: string;
}

interface AvailabilityResponse {
  username: string;
  valid: boolean;
  available: boolean;
  reason?: string;
}

/**
 * Editable username field with debounced live uniqueness checks (social-media style).
 * Leaves the value optional when blank (auto-generated server-side) unless `required` is set.
 */
export function UsernameInput({
  value,
  onChange,
  label = "Username (Optional)",
  placeholder = "e.g. adaezeokafor (leave blank to auto-generate)",
  hint,
  disabled = false,
  required = false,
  excludeAccountId,
  onAvailabilityChange,
  className = "",
}: UsernameInputProps) {
  const trimmed = value.trim().toLowerCase();
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState<AvailabilityResponse | null>(null);

  useEffect(() => {
    if (!trimmed) {
      setChecking(false);
      setStatus(null);
      onAvailabilityChange?.(!required);
      return;
    }

    let cancelled = false;
    setChecking(true);
    const timer = setTimeout(() => {
      const qs = new URLSearchParams({ username: trimmed });
      if (excludeAccountId) {
        qs.set("excludeAccountId", excludeAccountId);
      }
      apiFetch<AvailabilityResponse>(`/api/v1/auth/username-available?${qs.toString()}`)
        .then((res) => {
          if (cancelled) return;
          setStatus(res);
          onAvailabilityChange?.(res.valid && res.available);
        })
        .catch(() => {
          if (cancelled) return;
          setStatus(null);
          onAvailabilityChange?.(true);
        })
        .finally(() => {
          if (!cancelled) setChecking(false);
        });
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, required, excludeAccountId, onAvailabilityChange]);

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-semibold block">{label}</label>
        {trimmed && checking && (
          <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>Checking...</span>
          </span>
        )}
        {trimmed && !checking && status && status.valid && status.available && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-500">
            <CheckCircle2 className="w-3 h-3" />
            <span>Available</span>
          </span>
        )}
        {trimmed && !checking && status && (!status.valid || !status.available) && (
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--status-error)]">
            <XCircle className="w-3 h-3" />
            <span>{status.reason ?? "Username unavailable"}</span>
          </span>
        )}
      </div>
      <input
        type="text"
        autoComplete="off"
        required={required}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value.toLowerCase().replace(/\s+/g, ""))}
        placeholder={placeholder}
        className={`w-full px-3 py-2 rounded-[var(--radius-md)] border bg-[var(--bg-canvas)] text-sm font-mono-tabular focus:outline-none ${
          trimmed && !checking && status && (!status.valid || !status.available)
            ? "border-[var(--status-error)]"
            : trimmed && !checking && status && status.valid && status.available
              ? "border-emerald-500/60"
              : "border-[var(--border-subtle)]"
        } ${className}`}
      />
      {hint && <p className="text-[11px] text-[var(--text-muted)]">{hint}</p>}
    </div>
  );
}
