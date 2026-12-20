import { defineConfig } from "@playwright/test";

const PORT = 4174;
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  reporter: process.env.CI ? "dot" : "list",
  use: {
    baseURL: BASE_URL,
    browserName: "chromium",
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },
  webServer: {
    command: `pnpm exec vite --configLoader runner --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `${BASE_URL}/app`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
