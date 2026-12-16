import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "mobile",
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    setupFiles: ["../../packages/wire/src/testing/file-time-cap.ts"],
  },
});
