import { defineConfig, devices } from "@playwright/test";
import { DATABASE_URL_FILE, RUN_SECRETS } from "./support/run-secrets.js";

const PORT = 4317;

const ORIGIN = `http://127.0.0.1:${PORT}`;

const DESKTOP_EXECUTABLE = process.env.APP_E2E_DESKTOP_EXECUTABLE;

const DESKTOP_SPECS = "desktop/**";

const LOCAL_SERVER_ENV = {
  LOCAL_SERVER_BUILT_PAGES: "true",
  ...RUN_SECRETS,
  BETTER_AUTH_URL: ORIGIN,
  APP_DEPLOYMENT_ORIGIN: ORIGIN,
};

export default defineConfig({
  testDir: "specs",
  testMatch: "**/*.e2e.ts",
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: ORIGIN,
    trace: "retain-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    { name: "chromium", testIgnore: DESKTOP_SPECS, use: { ...devices["Desktop Chrome"] } },
    ...(DESKTOP_EXECUTABLE === undefined
      ? []
      : [
          {
            name: "desktop",
            testMatch: `${DESKTOP_SPECS}/*.e2e.ts`,
            fullyParallel: false,
            use: { ...devices["Desktop Chrome"] },
          },
        ]),
  ],
  webServer: [
    {
      name: "postgres",
      command: `mkdir -p .build && node ../../tools/demo-postgres/demo-postgres.ts --url-file ${DATABASE_URL_FILE}`,
      wait: { stdout: /^Postgres 18 on port \d+/m },
      gracefulShutdown: { signal: "SIGTERM", timeout: 60_000 },
      timeout: 180_000,
    },
    {
      name: "local-server",
      command: `DATABASE_URL="$(cat ${DATABASE_URL_FILE})" DATABASE_URL_UNPOOLED="$(cat ${DATABASE_URL_FILE})" pnpm e2e-server --port ${PORT}`,
      env: LOCAL_SERVER_ENV,
      url: `${ORIGIN}/app`,
      gracefulShutdown: { signal: "SIGTERM", timeout: 10_000 },
      timeout: 300_000,
    },
  ],
});
