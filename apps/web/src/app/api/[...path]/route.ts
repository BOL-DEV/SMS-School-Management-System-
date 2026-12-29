import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

async function proxyToApi(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;
  const apiBase = (process.env.API_INTERNAL_URL ?? "http://127.0.0.1:4000").replace(/\/+$/, "");
  const targetUrl = `${apiBase}/api/${path.join("/")}${request.nextUrl.search}`;

  const forwardHeaders = new Headers();
  for (const [key, value] of request.headers.entries()) {
    const lower = key.toLowerCase();
    if (lower === "host" || lower === "connection" || lower === "content-length") {
      continue;
    }
    forwardHeaders.set(key, value);
  }

  const rawHost =
    process.env.TRUST_PROXY === "true"
      ? (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))
      : (request.headers.get("host") ?? request.headers.get("x-forwarded-host"));
  const incomingHost = rawHost?.split(",")[0]?.trim();
  if (incomingHost) {
    forwardHeaders.set("x-forwarded-host", incomingHost);
  } else {
    forwardHeaders.delete("x-forwarded-host");
  }

  const method = request.method.toUpperCase();
  const body =
    method === "GET" || method === "HEAD" ? undefined : await request.arrayBuffer();

  const upstream = await fetch(targetUrl, {
    method,
    headers: forwardHeaders,
    ...(body !== undefined ? { body } : {}),
    redirect: "manual",
  });

  const responseHeaders = new Headers();
  for (const [key, value] of upstream.headers.entries()) {
    const lower = key.toLowerCase();
    if (lower === "set-cookie" || lower === "transfer-encoding" || lower === "content-encoding") {
      continue;
    }
    responseHeaders.set(key, value);
  }

  const setCookies = upstream.headers.getSetCookie?.() ?? [];
  for (const cookie of setCookies) {
    responseHeaders.append("set-cookie", cookie);
  }

  const responseBody = method === "HEAD" ? null : await upstream.arrayBuffer();
  return new Response(responseBody, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export const GET = proxyToApi;
export const POST = proxyToApi;
export const PUT = proxyToApi;
export const PATCH = proxyToApi;
export const DELETE = proxyToApi;
export const OPTIONS = proxyToApi;
