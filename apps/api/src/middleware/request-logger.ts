import type { NextFunction, Request, Response } from "express";
import type { AuthenticatedRequest } from "./auth.js";

const SENSITIVE_QUERY_KEYS = new Set([
  "signature",
  "token",
  "secret",
  "password",
  "csrf",
  "code",
]);

export function sanitizeLogPath(originalUrl: string): string {
  const qIndex = originalUrl.indexOf("?");
  if (qIndex === -1) {
    return originalUrl;
  }
  const pathname = originalUrl.slice(0, qIndex);
  const params = new URLSearchParams(originalUrl.slice(qIndex + 1));
  const cleaned = new URLSearchParams();
  for (const [key, value] of params.entries()) {
    cleaned.set(key, SENSITIVE_QUERY_KEYS.has(key.toLowerCase()) ? "[REDACTED]" : value);
  }
  const qs = cleaned.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

export function formatStructuredHttpLog(entry: {
  requestId: string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  accountId?: string | null;
  scopeType?: string | null;
  organizationId?: string | null;
  branchId?: string | null;
}): string {
  return JSON.stringify({
    timestamp: new Date().toISOString(),
    level: entry.statusCode >= 500 ? "error" : entry.statusCode >= 400 ? "warn" : "info",
    event: "http_request",
    requestId: entry.requestId,
    method: entry.method,
    path: sanitizeLogPath(entry.path),
    statusCode: entry.statusCode,
    durationMs: entry.durationMs,
    accountId: entry.accountId ?? null,
    scopeType: entry.scopeType ?? null,
    organizationId: entry.organizationId ?? null,
    branchId: entry.branchId ?? null,
  });
}

export function structuredRequestLogger(req: Request, res: Response, next: NextFunction): void {
  const startNs = process.hrtime.bigint();

  res.on("finish", () => {
    if (process.env.SUPPRESS_HTTP_LOGS === "true") {
      return;
    }
    const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
    const authReq = req as AuthenticatedRequest;
    const line = formatStructuredHttpLog({
      requestId: authReq.requestId ?? "unknown",
      method: req.method,
      path: req.originalUrl || req.url,
      statusCode: res.statusCode,
      durationMs: Math.round(elapsedMs * 100) / 100,
      accountId: authReq.auth?.account.id ?? null,
      scopeType: authReq.auth?.account.scopeType ?? null,
      organizationId: authReq.auth?.account.organizationId ?? null,
      branchId: authReq.auth?.account.branchId ?? null,
    });
    process.stdout.write(`${line}\n`);
  });

  next();
}
