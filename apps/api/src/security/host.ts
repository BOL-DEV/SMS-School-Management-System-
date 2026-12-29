import type { Request } from "express";

function isLoopbackAddress(addr?: string): boolean {
  if (!addr) return false;
  return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
}

/**
 * Extracts the tenant-facing hostname safely.
 * In production without `TRUST_PROXY=true`, ignores unverified client-supplied `X-Forwarded-Host`
 * headers except from trusted local loopback proxies (such as the Next.js server).
 */
export function extractEffectiveRequestHost(req: Request): string {
  const trustForwarded =
    process.env.NODE_ENV !== "production" ||
    process.env.TRUST_PROXY === "true" ||
    isLoopbackAddress(req.socket?.remoteAddress);

  const raw = trustForwarded
    ? (req.get("x-forwarded-host") || req.get("host") || "")
    : (req.get("host") || "");

  return String(raw).split(",")[0]?.trim() ?? "";
}
