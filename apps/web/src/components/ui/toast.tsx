"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

export type ToastVariant = "success" | "error" | "warning" | "info";

export interface ToastOptions {
  title?: string;
  durationMs?: number;
}

interface ToastItem {
  id: string;
  variant: ToastVariant;
  title?: string;
  message: string;
  durationMs: number;
}

interface ToastApi {
  show: (variant: ToastVariant, message: string, options?: ToastOptions) => string;
  success: (message: string, options?: ToastOptions) => string;
  error: (message: string, options?: ToastOptions) => string;
  warning: (message: string, options?: ToastOptions) => string;
  info: (message: string, options?: ToastOptions) => string;
  dismiss: (id: string) => void;
  clearAll: () => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const DEFAULT_DURATION_MS: Record<ToastVariant, number> = {
  success: 2500,
  info: 2500,
  warning: 5000,
  error: 6500,
};

const VARIANT_STYLES: Record<
  ToastVariant,
  {
    borderClass: string;
    accentBarClass: string;
    iconClass: string;
    badgeBgClass: string;
    defaultTitle: string;
  }
> = {
  success: {
    borderClass: "border-[var(--status-success)]/45",
    accentBarClass: "bg-[var(--status-success)]",
    iconClass: "text-[var(--status-success)]",
    badgeBgClass: "bg-[var(--status-success-bg)]",
    defaultTitle: "Success",
  },
  error: {
    borderClass: "border-[var(--status-error)]/45",
    accentBarClass: "bg-[var(--status-error)]",
    iconClass: "text-[var(--status-error)]",
    badgeBgClass: "bg-[var(--status-error-bg)]",
    defaultTitle: "Action Blocked",
  },
  warning: {
    borderClass: "border-[var(--status-warning)]/45",
    accentBarClass: "bg-[var(--status-warning)]",
    iconClass: "text-[var(--status-warning)]",
    badgeBgClass: "bg-[var(--status-warning-bg)]",
    defaultTitle: "Attention",
  },
  info: {
    borderClass: "border-[var(--status-info)]/45",
    accentBarClass: "bg-[var(--status-info)]",
    iconClass: "text-[var(--status-info)]",
    badgeBgClass: "bg-[var(--status-info-bg)]",
    defaultTitle: "Notice",
  },
};

function ToastIcon({ variant, className }: { variant: ToastVariant; className: string }) {
  if (variant === "success") return <CheckCircle2 className={className} />;
  if (variant === "error") return <XCircle className={className} />;
  if (variant === "warning") return <AlertTriangle className={className} />;
  return <Info className={className} />;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const dismiss = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearAll = useCallback(() => {
    for (const timer of timersRef.current.values()) {
      clearTimeout(timer);
    }
    timersRef.current.clear();
    setToasts([]);
  }, []);

  const scheduleTimer = useCallback(
    (id: string, durationMs: number) => {
      if (durationMs <= 0) return;
      const existing = timersRef.current.get(id);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        timersRef.current.delete(id);
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    [],
  );

  const pauseTimer = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const show = useCallback(
    (variant: ToastVariant, message: string, options?: ToastOptions) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const durationMs = options?.durationMs ?? DEFAULT_DURATION_MS[variant];
      const item: ToastItem = {
        id,
        variant,
        title: options?.title,
        message,
        durationMs,
      };
      setToasts((prev) => [...prev.slice(-4), item]);
      scheduleTimer(id, durationMs);
      return id;
    },
    [scheduleTimer],
  );

  const api = useMemo<ToastApi>(
    () => ({
      show,
      success: (message, options) => show("success", message, options),
      error: (message, options) => show("error", message, options),
      warning: (message, options) => show("warning", message, options),
      info: (message, options) => show("info", message, options),
      dismiss,
      clearAll,
    }),
    [show, dismiss, clearAll],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        role="region"
        aria-label="Notifications"
        aria-live="polite"
        className="pointer-events-none fixed top-3 inset-x-3 sm:inset-x-auto sm:top-4 sm:right-4 z-[100] flex flex-col gap-2.5 sm:w-[380px] max-w-full"
      >
        {toasts.map((item) => {
          const style = VARIANT_STYLES[item.variant];
          return (
            <div
              key={item.id}
              role={item.variant === "error" ? "alert" : "status"}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") pauseTimer(item.id);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType === "mouse") scheduleTimer(item.id, item.durationMs);
              }}
              className={`pointer-events-auto relative overflow-hidden rounded-[var(--radius-lg)] border ${style.borderClass} bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xl transition-all`}
            >
              <span className={`absolute inset-y-0 left-0 w-1 ${style.accentBarClass}`} aria-hidden="true" />
              <div className="flex items-start gap-3 pl-4 pr-3 py-3">
                <div
                  className={`mt-0.5 w-6 h-6 rounded-[var(--radius-sm)] ${style.badgeBgClass} flex items-center justify-center shrink-0`}
                >
                  <ToastIcon variant={item.variant} className={`w-3.5 h-3.5 ${style.iconClass}`} />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    {item.title ?? style.defaultTitle}
                  </p>
                  <p className="text-xs font-medium leading-relaxed text-[var(--text-primary)] break-words">
                    {item.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => dismiss(item.id)}
                  aria-label="Dismiss notification"
                  className="p-1 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)] shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

const NOOP_TOAST_API: ToastApi = {
  show: () => "",
  success: () => "",
  error: () => "",
  warning: () => "",
  info: () => "",
  dismiss: () => {},
  clearAll: () => {},
};

export function useToast(): ToastApi {
  return useContext(ToastContext) ?? NOOP_TOAST_API;
}

export function useFeedback() {
  const [error, setErrorState] = useState<string | null>(null);
  const [notice, setNoticeState] = useState<string | null>(null);
  const toast = useToast();

  const setError = useCallback(
    (next: string | null) => {
      setErrorState(next);
      if (next) {
        toast.error(next);
      }
    },
    [toast],
  );

  const setNotice = useCallback(
    (next: string | null) => {
      setNoticeState(next);
      if (next) {
        toast.success(next);
      }
    },
    [toast],
  );

  return { error, setError, notice, setNotice, toast };
}
