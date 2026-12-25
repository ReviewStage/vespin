import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "live",
    root: new URL("..", import.meta.url).pathname,
    include: ["live/*.test.ts"],
    globalSetup: ["../database/src/testing/migrated-pglite-setup.ts"],
    testTimeout: 2_400_000,
    hookTimeout: 120_000,
  },
});
