import { defineConfig } from "vitest/config";
import { DurationSharding } from "../../scripts/lib/test-shards.mjs";

export default defineConfig({
  test: {
    name: "service",
    isolate: false,
    env: { BETTER_AUTH_SECRET: "fixture-auth-secret-of-thirty-two-characters" },
    unstubEnvs: true,
    unstubGlobals: true,
    include: ["src/**/*.test.ts"],
    setupFiles: ["../wire/src/testing/file-time-cap.ts"],
    globalSetup: ["../database/src/testing/migrated-pglite-setup.ts"],
    sequence: { sequencer: DurationSharding },
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
