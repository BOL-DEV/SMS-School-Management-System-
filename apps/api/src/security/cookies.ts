import type { Response } from "express";

export const SESSION_COOKIE_NAME = "bolxolve_sid";
export const CSRF_COOKIE_NAME = "bolxolve_csrf";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function parseCookieHeader(headerValue: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!headerValue) {
    return cookies;
  }

  for (const rawPair of headerValue.split(";")) {
    const idx = rawPair.indexOf("=");
    if (idx <= 0) {
      continue;
    }
    const name = rawPair.slice(0, idx).trim();
    const val = rawPair.slice(idx + 1).trim();
    if (!name) {
      continue;
    }
    try {
      cookies[name] = decodeURIComponent(val);
    } catch {
      cookies[name] = val;
    }
  }
  return cookies;
}

function shouldUseSecureCookies(): boolean {
  if (process.env.COOKIE_SECURE !== undefined) {
    return process.env.COOKIE_SECURE === "true";
  }
  return process.env.NODE_ENV === "production";
}

export function setSessionCookies(
  res: Response,
  sessionToken: string,
  csrfToken: string,
  expiresAt: Date,
): void {
  const isSecure = shouldUseSecureCookies();
  res.cookie(SESSION_COOKIE_NAME, sessionToken, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });

  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export function clearSessionCookies(res: Response): void {
  const isSecure = shouldUseSecureCookies();
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
  });
}
