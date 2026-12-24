import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "database",
    isolate: false,
    include: ["src/**/*.test.ts"],
    setupFiles: ["../wire/src/testing/file-time-cap.ts"],
    globalSetup: ["src/testing/migrated-pglite-setup.ts"],
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
