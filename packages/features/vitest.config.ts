import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "features",
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    isolate: false,
    unstubGlobals: true,
    unstubEnvs: true,
    setupFiles: ["../wire/src/testing/fresh-modules.ts", "../wire/src/testing/file-time-cap.ts"],
  },
});
