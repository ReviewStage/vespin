import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "host",
    include: ["src/**/*.test.ts"],
    isolate: false,
    unstubGlobals: true,
    unstubEnvs: true,
    setupFiles: ["../wire/src/testing/fresh-modules.ts", "../wire/src/testing/file-time-cap.ts"],
  },
});
