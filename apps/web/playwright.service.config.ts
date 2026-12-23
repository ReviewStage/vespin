import { randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

const PORT = 4175;
const BASE_URL = `http://localhost:${PORT}`;

process.env.E2E_DATABASE_URL_FILE ??= join(mkdtempSync(join(tmpdir(), "vespin-e2e-")), "url");

process.env.PROVIDER_KEY_ENCRYPTION_KEYS ??= `1:${randomBytes(32).toString("base64")}`;

export default defineConfig({
  testDir: "./e2e-service",
  outputDir: "./test-results/service",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 3,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? "dot" : "list",
  use: {
    baseURL: BASE_URL,
    browserName: "chromium",
    viewport: { width: 1280, height: 1000 },
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `./scripts/e2e-service.sh ${PORT} "$E2E_DATABASE_URL_FILE"`,
    url: `${BASE_URL}/app`,
    reuseExistingServer: false,
    timeout: 180_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
    env: {
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
      CRON_SECRET: randomBytes(32).toString("hex"),
      BETTER_AUTH_URL: BASE_URL,
      APP_DEPLOYMENT_ORIGIN: BASE_URL,
    },
  },
});
