import { headers } from "next/headers";
import type { TenantHostContextDto } from "@bolxolve/contracts";

export async function fetchServerHostContext(): Promise<TenantHostContextDto | null> {
  try {
    const hdrs = await headers();
    const rawHeader =
      process.env.TRUST_PROXY === "true"
        ? (hdrs.get("x-forwarded-host") || hdrs.get("host") || "localhost")
        : (hdrs.get("host") || hdrs.get("x-forwarded-host") || "localhost");
    const rawHost = rawHeader.split(",")[0]?.trim() || "localhost";
    const apiBase = (process.env.API_INTERNAL_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
    const response = await fetch(`${apiBase}/api/v1/tenant-context`, {
      headers: { "x-forwarded-host": rawHost },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as TenantHostContextDto;
  } catch {
    return null;
  }
}
