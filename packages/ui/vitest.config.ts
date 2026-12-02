import { defineConfig } from "vitest/config";
import { DurationSharding } from "../../scripts/lib/test-shards.mjs";

export default defineConfig({
  test: {
    name: "ui",
    include: ["src/**/*.test.ts"],
    setupFiles: ["../wire/src/testing/file-time-cap.ts", "../wire/src/testing/duplicate-keys.ts"],
    // CI's shards split the files by their recorded time (`scripts/lib/test-shards.mjs`).
    sequence: { sequencer: DurationSharding },
  },
});
