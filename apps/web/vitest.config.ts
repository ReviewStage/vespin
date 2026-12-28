import tailwindcss from "@tailwindcss/vite";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";
import { panelResolve } from "./scripts/panel-build";
import { siteMarkdown } from "./scripts/site-markdown";

const INLINE_STYLESHEETS =
  /\/ui\/src\/tokens\/tokens\.css\?inline$|\/web\/src\/styles\.css\?inline$/;

export default defineConfig({
  plugins: [panelResolve(), siteMarkdown(), tailwindcss()],
  test: {
    testTimeout: 30_000,
    hookTimeout: 30_000,
    projects: [
      {
        extends: true,
        test: {
          name: "web",
          include: ["tests/**/*.test.ts"],
          exclude: ["tests/**/*.browser.test.ts"],
          setupFiles: [
            "../../packages/wire/src/testing/file-time-cap.ts",
            "../../packages/wire/src/testing/duplicate-keys.ts",
            "./tests/support/refused-socket.ts",
          ],
          globalSetup: ["../../packages/database/src/testing/migrated-pglite-setup.ts"],
          css: { include: [INLINE_STYLESHEETS] },
          server: { deps: { inline: ["streamdown"] } },
        },
      },
      {
        extends: true,
        optimizeDeps: { include: ["@tanstack/react-router"] },
        test: {
          name: "web-browser",
          include: ["tests/**/*.browser.test.ts"],
          exclude: ["tests/**/*.touch.browser.test.ts"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({ launchOptions: { executablePath: process.env.CHROME_BIN } }),
            instances: [{ browser: "chromium" }],
          },
        },
      },
      {
        extends: true,
        optimizeDeps: { include: ["@tanstack/react-router"] },
        test: {
          name: "web-touch-browser",
          include: ["tests/**/*.touch.browser.test.ts"],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({
              launchOptions: { executablePath: process.env.CHROME_BIN },
              contextOptions: { hasTouch: true },
            }),
            instances: [{ browser: "chromium" }],
          },
        },
      },
    ],
  },
});
