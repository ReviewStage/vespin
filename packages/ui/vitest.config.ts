import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "ui",
          include: ["src/**/*.test.ts"],
          exclude: ["src/**/*.browser.test.ts"],
          setupFiles: [
            "../wire/src/testing/file-time-cap.ts",
            "../wire/src/testing/duplicate-keys.ts",
            "src/testing/resize-observer.ts",
          ],
        },
      },
      {
        test: {
          name: "ui-browser",
          include: ["src/**/*.browser.test.ts"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({ launchOptions: { executablePath: process.env.CHROME_BIN } }),
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
