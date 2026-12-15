import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "packages/wire",
      "packages/settings",
      "packages/features",
      "packages/credentials",
      "packages/database",
      "packages/service",
      "packages/sandbox",
      "packages/github",
      "apps/desktop",
      "apps/web",
      "apps/cli",
      "apps/mobile",
      "packages/ui-native",
      "packages/device",
      "packages/host",
      "packages/sync",
      "packages/ui",
      "packages/panel",
      "packages/agent-runner",
      "tools/busy-account",
      "packages/durable-agent",
      "tools/oxlint/vespin",
      "tools/polish",
    ],
  },
});
