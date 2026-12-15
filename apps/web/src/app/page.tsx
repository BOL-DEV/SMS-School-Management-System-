"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { apiFetch, routePathForAccount } from "@/lib/api-client";

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    let active = true;
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then((res) => {
        if (active) {
          router.replace(routePathForAccount(res.account));
        }
      })
      .catch(() => {
        if (active) {
          router.replace("/login");
        }
      });

    return () => {
      active = false;
    };
  }, [router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <div className="flex items-center gap-2.5 text-sm font-medium text-[var(--text-muted)]">
        <span className="w-2.5 h-2.5 rounded-sm bg-[var(--brand-primary)] inline-block" />
        <span>Redirecting to your BOLXOLVE workspace...</span>
      </div>
    </div>
  );
}
