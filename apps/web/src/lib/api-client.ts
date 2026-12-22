import type { ApiErrorEnvelope, AuthAccountDto } from "@bolxolve/contracts";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getCsrfTokenFromDocument(): string | null {
  if (typeof document === "undefined") {
    return null;
  }
  const cookies = document.cookie.split(";");
  for (const pair of cookies) {
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const key = pair.slice(0, eq).trim();
    if (key === "bolxolve_csrf") {
      return decodeURIComponent(pair.slice(eq + 1).trim());
    }
  }
  return null;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);

  if (init.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    const csrf = getCsrfTokenFromDocument();
    if (csrf && !headers.has("x-csrf-token")) {
      headers.set("x-csrf-token", csrf);
    }
  }

  const response = await fetch(path, {
    ...init,
    credentials: "include",
    headers,
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const errBody = payload as ApiErrorEnvelope | null;
    throw new ApiClientError(
      response.status,
      errBody?.error?.code ?? "REQUEST_FAILED",
      errBody?.error?.message ?? `Request failed with status ${response.status}`,
      errBody?.error?.details,
    );
  }

  return payload as T;
}

export function routePathForAccount(account: AuthAccountDto): string {
  if (account.scopeType === "PLATFORM") {
    const perms = new Set(account.permissions);
    if (perms.has("platform.overview.view")) return "/platform";
    if (perms.has("platform.organizations.view") || perms.has("platform.organizations.manage")) {
      return "/platform/organizations";
    }
    if (perms.has("platform.billing.view") || perms.has("platform.billing.manage")) {
      return "/platform/billing";
    }
    if (perms.has("platform.config.manage")) return "/platform/config";
    if (perms.has("platform.audit.view")) return "/platform/audit";
    if (perms.has("platform.admins.manage")) return "/platform/admins";
    return "/change-password";
  }
  if (account.scopeType === "ORGANIZATION") {
    return "/org";
  }
  if (
    account.permissions.includes("portal.self_access") &&
    !account.permissions.includes("results.approve") &&
    !account.permissions.includes("results.enter")
  ) {
    return "/student";
  }
  if (
    (account.permissions.includes("results.enter") ||
      account.permissions.includes("results.review") ||
      account.permissions.includes("students.promote")) &&
    !account.permissions.includes("academics.manage") &&
    !account.permissions.includes("results.approve") &&
    !account.permissions.includes("branch_settings.manage")
  ) {
    return "/teacher";
  }
  return "/branch";
}

export function resolveFilenameFromContentDisposition(
  contentDisposition: string | null,
  fallbackFileName: string,
): string {
  const cd = contentDisposition ?? "";
  const match = cd.match(/filename\*?=(?:UTF-8'')?"?([^";\n]+)"?/i);
  return match?.[1] ? decodeURIComponent(match[1]) : fallbackFileName;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const blobUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(blobUrl);
}

export async function downloadFileFromUrl(
  url: string,
  fallbackFileName: string,
): Promise<void> {
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) {
    const errPayload = await response.json().catch(() => null);
    throw new Error(errPayload?.error?.message ?? "Failed to download file");
  }
  const resolvedName = resolveFilenameFromContentDisposition(
    response.headers.get("content-disposition"),
    fallbackFileName,
  );
  const blob = await response.blob();
  triggerBlobDownload(blob, resolvedName);
}
