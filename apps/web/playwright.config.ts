import fs from "node:fs";
import { defineConfig } from "@playwright/test";

const chromeWinPath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const edgeWinPath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const executablePath =
  process.env.PLAYWRIGHT_CHROME_PATH ??
  (process.platform === "win32" && fs.existsSync(chromeWinPath)
    ? chromeWinPath
    : process.platform === "win32" && fs.existsSync(edgeWinPath)
      ? edgeWinPath
      : undefined);

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 150_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3010",
    headless: true,
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    ...(executablePath ? { launchOptions: { executablePath } } : {}),
  },
});
