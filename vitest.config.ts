import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      "packages/runtime",
      "packages/wire",
      "packages/gateway",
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
      "packages/host",
      "packages/sync",
      "packages/ui",
      "packages/panel",
      "apps/catalog",
      "tools/claude-code-probe",
      "packages/agent-runner",
      "tools/oxlint/vespin",
      "tools/polish",
      "tools/demo-postgres",
      "tools/strip-comments",
    ],
  },
});
