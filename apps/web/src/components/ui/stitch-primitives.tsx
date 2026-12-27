"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, EyeOff, Loader2, X } from "lucide-react";

export type BadgeTone = "success" | "warning" | "error" | "info" | "lime" | "neutral";

const BADGE_CLASSES: Record<BadgeTone, string> = {
  success:
    "bg-[var(--status-success-bg)] text-[var(--status-success)] border border-transparent",
  warning:
    "bg-[var(--status-warning-bg)] text-[var(--status-warning)] border border-transparent",
  error:
    "bg-[var(--status-error-bg)] text-[var(--status-error)] border border-transparent",
  info:
    "bg-[var(--status-info-bg)] text-[var(--status-info)] border border-transparent",
  lime:
    "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] border border-transparent",
  neutral:
    "bg-[var(--bg-surface-container)] text-[var(--text-muted)] border border-[var(--border-subtle)]",
};

export function toneForStatus(status?: string | null): BadgeTone {
  const s = (status ?? "").toUpperCase();
  if (
    s.includes("PUBLISH") ||
    s.includes("ACTIVE") ||
    s.includes("APPROV") ||
    s === "SCORED" ||
    s === "ENROLLED" ||
    s === "COMPLETED" ||
    s === "GRADUATED" ||
    s === "FINALIZED" ||
    s === "GRANTED" ||
    s === "PROMOTED"
  ) {
    return "success";
  }
  if (
    s.includes("REVIEW") ||
    s.includes("PENDING") ||
    s.includes("SUBMIT") ||
    s.includes("PROVISIONAL") ||
    s === "MISSING" ||
    s === "ABSENT" ||
    s === "REOPENED" ||
    s === "OPEN_CORRECTION" ||
    s === "WITHDRAWN"
  ) {
    return "warning";
  }
  if (
    s.includes("REJECT") ||
    s.includes("SUSPEND") ||
    s.includes("REVOK") ||
    s.includes("ERROR") ||
    s.includes("FAIL") ||
    s.includes("DEACTIV") ||
    s === "REPEAT"
  ) {
    return "error";
  }
  if (s === "DRAFT" || s === "CLASS_TEACHER" || s === "SUBJECT_TEACHER" || s === "EXEMPTED") {
    return "info";
  }
  return "neutral";
}

export function StatusBadge({
  children,
  tone,
  status,
  dot = false,
  className = "",
}: {
  children: React.ReactNode;
  tone?: BadgeTone;
  status?: string | null;
  dot?: boolean;
  className?: string;
}) {
  const resolved = tone ?? (status ? toneForStatus(status) : "neutral");
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-[var(--radius-sm)] text-[11px] font-semibold tracking-tight whitespace-nowrap ${BADGE_CLASSES[resolved]} ${className}`}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

export function KpiCard({
  label,
  value,
  subtext,
  icon,
  tone = "default",
  badge,
  className = "",
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon?: React.ReactNode;
  tone?: "default" | "warning" | "success" | "info";
  badge?: React.ReactNode;
  className?: string;
}) {
  const iconToneClass =
    tone === "warning"
      ? "bg-[var(--status-warning-bg)] text-[var(--status-warning)]"
      : tone === "success"
        ? "bg-[var(--status-success-bg)] text-[var(--status-success)]"
        : tone === "info"
          ? "bg-[var(--status-info-bg)] text-[var(--status-info)]"
          : "bg-[var(--bg-surface-container)] text-[var(--text-primary)]";

  return (
    <div
      className={`bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--radius-lg)] p-3.5 sm:p-5 flex flex-col justify-between gap-2 sm:gap-3 transition-colors hover:border-[var(--border-strong)] min-w-0 ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
          {label}
        </span>
        {icon && (
          <div
            className={`w-7 h-7 sm:w-8 sm:h-8 rounded-[var(--radius-md)] flex items-center justify-center shrink-0 ${iconToneClass}`}
          >
            {icon}
          </div>
        )}
      </div>
      <div className="flex items-baseline justify-between gap-2 min-w-0">
        <span className="text-xl sm:text-3xl font-bold tracking-tight font-mono-tabular text-[var(--text-primary)] leading-tight break-words min-w-0">
          {value}
        </span>
        {badge}
      </div>
      {subtext && <p className="text-[11px] sm:text-xs text-[var(--text-muted)] leading-snug">{subtext}</p>}
    </div>
  );
}

export function PageHeader({
  breadcrumbs: _breadcrumbs,
  title,
  subtitle,
  actions,
  meta,
}: {
  breadcrumbs?: string[];
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4 pb-1 sm:pb-2">
      <div className="space-y-1.5 min-w-0">
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)] leading-tight">
            {title}
          </h1>
          {meta}
        </div>
        {subtitle && <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function SectionCard({
  title,
  description,
  actions,
  children,
  className = "",
  noPadding = false,
}: {
  title?: React.ReactNode;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  noPadding?: boolean;
}) {
  return (
    <section
      className={`bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--radius-lg)] overflow-hidden ${className}`}
    >
      {(title || actions) && (
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3">
          <div className="min-w-0">
            {typeof title === "string" ? (
              <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
            ) : (
              title
            )}
            {description && <p className="text-xs text-[var(--text-muted)] mt-0.5">{description}</p>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      <div className={noPadding ? "" : "p-4 sm:p-5"}>{children}</div>
    </section>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="border border-dashed border-[var(--border-subtle)] rounded-[var(--radius-lg)] bg-[var(--bg-surface-container)]/50 px-6 py-10 text-center flex flex-col items-center justify-center gap-2.5">
      {icon && (
        <div className="w-10 h-10 rounded-[var(--radius-md)] bg-[var(--bg-surface)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-muted)]">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h3>
      <p className="text-xs text-[var(--text-muted)] max-w-md">{description}</p>
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}

function focusFirstFormControl(container: HTMLElement | null) {
  if (!container) return;
  const scope = container.querySelector("form") ?? container;
  const candidate =
    scope.querySelector<HTMLElement>(
      'input:not([type="hidden"]):not([type="file"]):not([type="checkbox"]):not([type="radio"]):not(:disabled), textarea:not(:disabled), select:not(:disabled)',
    ) ??
    scope.querySelector<HTMLElement>(
      'input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)',
    );
  candidate?.focus();
}

export function useAutoFocusFirstField(
  containerRef: React.RefObject<HTMLElement | null>,
  when = true,
  triggerKey?: unknown,
) {
  useEffect(() => {
    if (!when) return;
    const raf = window.requestAnimationFrame(() => {
      focusFirstFormControl(containerRef.current);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [containerRef, when, triggerKey]);
}

let openModalCount = 0;

export function ModalDialog({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  const bodyRef = useRef<HTMLDivElement | null>(null);
  useAutoFocusFirstField(bodyRef, open, open);

  useEffect(() => {
    if (!open) return;
    openModalCount += 1;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      openModalCount = Math.max(0, openModalCount - 1);
      if (openModalCount === 0) {
        document.body.style.overflow = prevBodyOverflow;
        document.documentElement.style.overflow = prevHtmlOverflow;
      }
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4 overscroll-contain"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className={`w-full ${maxWidth} bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-[var(--radius-lg)] shadow-xl overflow-hidden max-h-[90vh] flex flex-col`}
      >
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">{title}</h3>
            {subtitle && <p className="text-xs text-[var(--text-muted)] mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-[var(--radius-md)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-container)] hover:text-[var(--text-primary)]"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div ref={bodyRef} className="p-5 overflow-y-auto overscroll-contain">
          {children}
        </div>
      </div>
    </div>
  );
}

export function InlineLoadingState({
  label = "Loading...",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={label}
      className="p-6 space-y-4"
    >
      <div className="flex items-center gap-2.5 text-xs font-medium text-[var(--text-muted)]">
        <Loader2 className="w-4 h-4 animate-spin text-[var(--text-primary)] shrink-0" />
        <span>{label}</span>
      </div>
      <div className="space-y-2.5 animate-pulse">
        <div className="h-3.5 w-2/3 rounded bg-[var(--bg-surface-container)]" />
        <div className="h-3.5 w-1/2 rounded bg-[var(--bg-surface-container)]" />
        <div className="h-3.5 w-5/6 rounded bg-[var(--bg-surface-container)]" />
      </div>
    </div>
  );
}

export function PageLoadingState({
  label = "Loading workspace...",
  cards = 4,
}: {
  label?: string;
  cards?: number;
}) {
  return (
    <div role="status" aria-live="polite" aria-label={label} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2 animate-pulse">
          <div className="h-7 w-56 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)]" />
          <div className="h-3.5 w-80 max-w-full rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)]" />
        </div>
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-muted)]">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--text-primary)]" />
          <span>{label}</span>
        </div>
      </div>

      {cards > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 animate-pulse">
          {Array.from({ length: cards }).map((_, idx) => (
            <div
              key={idx}
              className="h-28 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 flex flex-col justify-between"
            >
              <div className="h-3 w-24 rounded bg-[var(--bg-surface-container)]" />
              <div className="h-7 w-16 rounded bg-[var(--bg-surface-container)]" />
            </div>
          ))}
        </div>
      )}

      <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 space-y-3 animate-pulse">
        <div className="h-4 w-44 rounded bg-[var(--bg-surface-container)]" />
        <div className="h-10 w-full rounded-[var(--radius-md)] bg-[var(--bg-surface-container)]" />
        <div className="h-10 w-full rounded-[var(--radius-md)] bg-[var(--bg-surface-container)]" />
        <div className="h-10 w-full rounded-[var(--radius-md)] bg-[var(--bg-surface-container)]" />
      </div>
    </div>
  );
}

function DisabledReasonWrapper({
  disabled,
  disabledReason,
  fullWidth,
  button,
}: {
  disabled?: boolean;
  disabledReason?: string;
  fullWidth: boolean;
  button: React.ReactElement;
}) {
  const [coords, setCoords] = useState<{ top: number; left: number; placeBelow: boolean } | null>(
    null,
  );
  const wrapperRef = useRef<HTMLSpanElement | null>(null);

  if (!disabled || !disabledReason) {
    return button;
  }

  const show = () => {
    const rect = wrapperRef.current?.getBoundingClientRect();
    if (!rect) return;
    const placeBelow = rect.top < 64;
    const centerX = Math.min(Math.max(rect.left + rect.width / 2, 120), window.innerWidth - 120);
    setCoords({
      top: placeBelow ? rect.bottom + 8 : rect.top - 8,
      left: centerX,
      placeBelow,
    });
  };

  return (
    <span
      ref={wrapperRef}
      title={disabledReason}
      onMouseEnter={show}
      onMouseLeave={() => setCoords(null)}
      onFocus={show}
      onBlur={() => setCoords(null)}
      className={`${fullWidth ? "flex w-full" : "inline-flex"} cursor-not-allowed`}
    >
      {button}
      {coords && (
        <span
          role="tooltip"
          style={{
            top: coords.top,
            left: coords.left,
            transform: coords.placeBelow ? "translate(-50%, 0)" : "translate(-50%, -100%)",
          }}
          className="fixed z-[100] pointer-events-none max-w-xs px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px] font-medium text-[var(--text-primary)] shadow-xl text-center whitespace-normal"
        >
          {disabledReason}
        </span>
      )}
    </span>
  );
}

export function PrimaryButton({
  children,
  className = "",
  disabledReason,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { disabledReason?: string }) {
  const button = (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[var(--radius-md)] bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-[var(--brand-primary-ink)] text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
    >
      {children}
    </button>
  );
  return (
    <DisabledReasonWrapper
      disabled={props.disabled}
      disabledReason={disabledReason}
      fullWidth={className.includes("w-full")}
      button={button}
    />
  );
}

export function SecondaryButton({
  children,
  className = "",
  disabledReason,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { disabledReason?: string }) {
  const button = (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[var(--radius-md)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
    >
      {children}
    </button>
  );
  return (
    <DisabledReasonWrapper
      disabled={props.disabled}
      disabledReason={disabledReason}
      fullWidth={className.includes("w-full")}
      button={button}
    />
  );
}

export function usePagination<T>(items: T[], defaultPageSize = 10) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(defaultPageSize);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);

  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, currentPage, pageSize]);

  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);

  const handlePageSizeChange = (nextSize: number) => {
    setPageSize(nextSize);
    setPage(1);
  };

  return {
    page: currentPage,
    pageSize,
    totalItems,
    totalPages,
    startItem,
    endItem,
    paginatedItems,
    setPage,
    setPageSize: handlePageSizeChange,
  };
}

export function TablePagination({
  page,
  pageSize,
  totalItems,
  totalPages,
  startItem,
  endItem,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50],
}: {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startItem: number;
  endItem: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
}) {
  if (totalItems === 0) return null;

  return (
    <div className="px-5 py-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/35 flex flex-wrap items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-3 text-[var(--text-muted)]">
        <span className="font-mono-tabular">
          Showing {startItem}–{endItem} of {totalItems}
        </span>
        {onPageSizeChange && (
          <label className="inline-flex items-center gap-1.5">
            <span>Rows</span>
            <select
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="px-2 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-mono-tabular text-xs"
            >
              {pageSizeOptions.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(Math.max(1, page - 1))}
          disabled={page <= 1}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Previous</span>
        </button>
        <span className="font-mono-tabular text-[var(--text-muted)] px-1">
          Page {page} of {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] text-xs font-medium disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <span>Next</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export function PasswordInput({
  className = "",
  ...props
}: Omit<React.ComponentPropsWithoutRef<"input">, "type">) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <input
        {...props}
        type={visible ? "text" : "password"}
        className={`${className} pr-10`.trim()}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? "Hide password" : "Show password"}
        title={visible ? "Hide password" : "Show password"}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-secondary)]"
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}
