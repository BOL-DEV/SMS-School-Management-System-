"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Menu } from "lucide-react";

export interface RowActionItem {
  label: string;
  icon?: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: "default" | "danger" | "warning" | "success";
}

interface RowActionMenuProps {
  items: RowActionItem[];
  label?: string;
  disabled?: boolean;
}

/**
 * Compact hamburger action menu for dense table rows and mobile cards.
 * Uses fixed positioning computed from trigger bounds so menus never clip inside scroll tables.
 */
export function RowActionMenu({
  items,
  label = "Open actions",
  disabled = false,
}: RowActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; openUp: boolean }>({
    top: 0,
    left: 0,
    openUp: false,
  });
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const visibleItems = items.filter(Boolean);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (
        triggerRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const handleScrollOrResize = () => setOpen(false);

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("scroll", handleScrollOrResize, true);
    window.addEventListener("resize", handleScrollOrResize);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("scroll", handleScrollOrResize, true);
      window.removeEventListener("resize", handleScrollOrResize);
    };
  }, [open]);

  if (visibleItems.length === 0) return null;

  const toggleMenu = () => {
    if (disabled) return;
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      const estimatedHeight = visibleItems.length * 36 + 16;
      const openUp = rect.bottom + estimatedHeight > window.innerHeight - 12 && rect.top > estimatedHeight;
      const menuWidth = 188;
      const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
      const top = openUp ? rect.top - 6 : rect.bottom + 6;
      setCoords({ top, left, openUp });
    }
    setOpen((prev) => !prev);
  };

  return (
    <div className="relative inline-block text-left">
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={toggleMenu}
        className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)] disabled:opacity-50 transition-colors cursor-pointer"
      >
        <Menu className="w-4 h-4" />
      </button>

      {open && (
        <div
          ref={menuRef}
          role="menu"
          style={{
            position: "fixed",
            top: coords.top,
            left: coords.left,
            width: 188,
            transform: coords.openUp ? "translateY(-100%)" : undefined,
          }}
          className="z-50 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl py-1 text-xs"
        >
          {visibleItems.map((item, idx) => {
            const toneClass =
              item.tone === "danger"
                ? "text-rose-400 hover:bg-rose-500/10"
                : item.tone === "warning"
                  ? "text-amber-300 hover:bg-amber-500/10"
                  : item.tone === "success"
                    ? "text-emerald-400 hover:bg-emerald-500/10"
                    : "text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)]";
            return (
              <button
                key={`${item.label}-${idx}`}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
                className={`w-full px-3 py-2 flex items-center gap-2 text-left font-medium transition-colors disabled:opacity-45 cursor-pointer ${toneClass}`}
              >
                {item.icon && <span className="shrink-0 opacity-85">{item.icon}</span>}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
