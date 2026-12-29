import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { disconnectPrisma } from "@bolxolve/database";
import {
  formatStructuredHttpLog,
  sanitizeLogPath,
} from "../dist/middleware/request-logger.js";
import {
  createSignedReportDownloadPath,
  MAX_SIGNED_DOWNLOAD_TTL_SECONDS,
  readReportPdfArtifact,
  storeReportPdfArtifact,
  verifySignedReportDownload,
} from "../dist/modules/reports/pdf-storage.js";
import {
  renderReportCardPdf,
  sanitizeAndValidateCustomPdfScript,
} from "../dist/modules/reports/report-pdf-renderer.js";
import { getPaymentProviderAdapter } from "../dist/modules/saas/payment-gateway.adapter.js";
import { loginRateLimiter, SlidingWindowRateLimiter } from "../dist/security/rate-limit.js";
import { HttpSessionClient, startEphemeralTestServer } from "./helpers/http-fixture.mjs";

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
assert.ok(databaseUrl, "TEST_DATABASE_URL or DATABASE_URL must be set for security hardening tests");

let ctx;

test.before(async () => {
  process.env.SUPPRESS_HTTP_LOGS = "true";
  ctx = await startEphemeralTestServer(databaseUrl);
});

test.after(async () => {
  delete process.env.SUPPRESS_HTTP_LOGS;
  if (ctx?.server) {
    await new Promise((resolve) => ctx.server.close(resolve));
  }
  await disconnectPrisma();
});

test("Slice 9: Security headers and request correlation IDs are set cleanly on API responses", async () => {
  const client = new HttpSessionClient(ctx.baseUrl);
  const res = await client.request("GET", "/api/v1/health");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("x-powered-by"), null);
  assert.equal(res.headers.get("x-frame-options"), "DENY");
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.ok(res.headers.get("x-request-id"), "Expected x-request-id response header");
});

test("Slice 9: Structured HTTP logs redact sensitive query tokens and never embed credentials", () => {
  const cleaned = sanitizeLogPath(
    "/api/v1/reports/download/card-123?expires=1799999999&signature=deadbeef&term=1",
  );
  assert.match(cleaned, /signature=%5BREDACTED%5D/);
  assert.match(cleaned, /term=1/);
  assert.doesNotMatch(cleaned, /deadbeef/);

  const line = JSON.parse(
    formatStructuredHttpLog({
      requestId: "req-1",
      method: "GET",
      path: cleaned,
      statusCode: 200,
      durationMs: 12.34,
      accountId: "acc-1",
      scopeType: "BRANCH",
      organizationId: "org-1",
      branchId: "branch-1",
    }),
  );
  assert.equal(line.level, "info");
  assert.equal(line.event, "http_request");
  assert.equal(line.branchId, "branch-1");
  assert.doesNotMatch(JSON.stringify(line), /deadbeef|password|cookie/i);
});

test("Slice 9: Signed report download paths strictly cap TTL at 300s and reject tampered or over-TTL links", () => {
  const cardId = randomUUID();
  const signed = createSignedReportDownloadPath(cardId, 9999);
  const url = new URL(`http://localhost${signed.downloadPath}`);
  const expires = url.searchParams.get("expires");
  const signature = url.searchParams.get("signature");

  const now = Math.floor(Date.now() / 1000);
  assert.ok(Number(expires) - now <= MAX_SIGNED_DOWNLOAD_TTL_SECONDS);
  assert.equal(verifySignedReportDownload(cardId, expires, signature), true);
  assert.equal(verifySignedReportDownload(cardId, expires, `${signature}0`), false);
  assert.equal(
    verifySignedReportDownload(cardId, String(now - 10), signature),
    false,
  );
  assert.equal(
    verifySignedReportDownload(cardId, String(now + 900), signature),
    false,
  );
});

test("Slice 9: SlidingWindowRateLimiter and /auth/login throttle repeated abusive attempts with 429", async () => {
  const limiter = new SlidingWindowRateLimiter();
  limiter.assertAllowed("probe-key", 2, 60_000);
  limiter.assertAllowed("probe-key", 2, 60_000);
  assert.throws(() => limiter.assertAllowed("probe-key", 2, 60_000), {
    status: 429,
    code: "RATE_LIMITED",
  });

  const probeUsername = `ratelimit_${randomUUID().slice(0, 8)}`;
  const client = new HttpSessionClient(ctx.baseUrl);
  for (let i = 0; i < 15; i += 1) {
    const attempt = await client.request("POST", "/api/v1/auth/login", {
      username: probeUsername,
      password: "WrongPassword#1",
    });
    assert.equal(attempt.status, 401);
  }
  const throttled = await client.request("POST", "/api/v1/auth/login", {
    username: probeUsername,
    password: "WrongPassword#1",
  });
  assert.equal(throttled.status, 429);
  assert.equal(throttled.data?.error?.code, "RATE_LIMITED");
  loginRateLimiter.clearAll();
});

test("Pre-release security: SIMULATED_CHECKOUT webhook and adapter are disabled in production", async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevAllowSim = process.env.ALLOW_SIMULATED_BILLING;
  try {
    process.env.NODE_ENV = "production";
    delete process.env.ALLOW_SIMULATED_BILLING;

    assert.throws(() => getPaymentProviderAdapter("SIMULATED_CHECKOUT"), {
      status: 403,
      code: "FORBIDDEN",
    });

    const client = new HttpSessionClient(ctx.baseUrl);
    const webhookRes = await client.request("POST", "/api/v1/saas/webhooks/SIMULATED_CHECKOUT", {
      paymentReference: "PAY-FORGED-001",
      outcome: "SUCCEEDED",
    });
    assert.equal(webhookRes.status, 403);
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    if (prevAllowSim !== undefined) {
      process.env.ALLOW_SIMULATED_BILLING = prevAllowSim;
    } else {
      delete process.env.ALLOW_SIMULATED_BILLING;
    }
  }
});

test("Pre-release security: pdf-storage blocks path traversal and VM sandbox blocks Function constructor escapes", async () => {
  await assert.rejects(
    () => storeReportPdfArtifact("../../outside-secret.pdf", Buffer.from("bad")),
    /outside storage root/i,
  );
  await assert.rejects(
    () => readReportPdfArtifact("../outside-secret.pdf"),
    /outside storage root/i,
  );

  assert.throws(
    () => sanitizeAndValidateCustomPdfScript("const r = Reflect.get({}, 'x');"),
    /prohibited pattern/i,
  );

  await assert.rejects(
    () =>
      renderReportCardPdf(
        {
          scope: "TERM",
          school: { organizationName: "Test", branchName: "Main" },
          sessionName: "2026/2027",
          periodLabel: "First Term",
          student: { admissionNumber: "ADM-1", fullName: "Ada Obi", className: "JSS 1" },
          summary: {
            overallAverage: 80,
            showSubjectPosition: false,
            showClassPosition: false,
            subjectCount: 0,
          },
          subjects: [],
          templateDefinition: {
            mode: "custom",
            customPdfScript: `
              function renderReportCardPDF(doc) {
                const Ctor = doc["con" + "structor"]["con" + "structor"];
                return Ctor("return 1")();
              }
            `,
          },
        },
        { throwOnCustomError: true },
      ),
    /code generation from strings disallowed|Error/i,
  );
});
