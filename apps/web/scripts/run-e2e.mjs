import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const webRoot = process.cwd();
const repoRoot = path.resolve(webRoot, "../..");
const apiRoot = path.resolve(repoRoot, "apps/api");

const databaseUrl = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("TEST_DATABASE_URL or DATABASE_URL is required to run Playwright E2E tests.");
  process.exit(1);
}

if (!fs.existsSync(path.join(apiRoot, "dist/server.js"))) {
  console.error("apps/api/dist/server.js not found. Run `npm run build` before `test:e2e`.");
  process.exit(1);
}

if (!fs.existsSync(path.join(webRoot, ".next"))) {
  console.error("apps/web/.next not found. Run `npm run build` before `test:e2e`.");
  process.exit(1);
}

const apiPort = Number(process.env.E2E_API_PORT ?? 4010);
const webPort = Number(process.env.E2E_WEB_PORT ?? 3010);
const apiUrl = `http://127.0.0.1:${apiPort}`;
const webUrl = `http://127.0.0.1:${webPort}`;

async function waitForHttpOk(url, label, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        return;
      }
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Timed out waiting for ${label} at ${url}`);
}

function stopChild(child) {
  if (!child || child.killed) return;
  try {
    child.kill("SIGTERM");
  } catch {
    // ignore
  }
}

const apiProc = spawn(process.execPath, ["dist/server.js"], {
  cwd: apiRoot,
  env: {
    ...process.env,
    NODE_ENV: "test",
    API_HOST: "127.0.0.1",
    API_PORT: String(apiPort),
    DATABASE_URL: databaseUrl,
    WEB_APP_ORIGIN: webUrl,
    SUPPRESS_HTTP_LOGS: "true",
    COOKIE_SECURE: "false",
    REPORT_SIGNING_SECRET: process.env.REPORT_SIGNING_SECRET ?? "e2e-report-signing-secret-32chars",
  },
  stdio: "inherit",
});

const nextCli = path.resolve(repoRoot, "node_modules/next/dist/bin/next");
const webProc = spawn(
  process.execPath,
  [nextCli, "start", "-p", String(webPort), "-H", "127.0.0.1"],
  {
    cwd: webRoot,
    env: {
      ...process.env,
      NODE_ENV: "production",
      API_INTERNAL_URL: apiUrl,
      NEXT_PUBLIC_API_ORIGIN: apiUrl,
    },
    stdio: "inherit",
  },
);

let exitCode = 1;

try {
  await waitForHttpOk(`${apiUrl}/api/v1/health`, "BOLXOLVE API");
  await waitForHttpOk(`${webUrl}/login`, "BOLXOLVE Web");

  const pwCli = path.resolve(repoRoot, "node_modules/@playwright/test/cli.js");
  exitCode = await new Promise((resolve) => {
    const pw = spawn(process.execPath, [pwCli, "test"], {
      cwd: webRoot,
      env: {
        ...process.env,
        E2E_BASE_URL: webUrl,
        E2E_API_URL: apiUrl,
        TEST_DATABASE_URL: databaseUrl,
        DATABASE_URL: databaseUrl,
      },
      stdio: "inherit",
    });
    pw.on("exit", (code) => resolve(code ?? 1));
  });
} finally {
  stopChild(webProc);
  stopChild(apiProc);
}

process.exit(exitCode);
