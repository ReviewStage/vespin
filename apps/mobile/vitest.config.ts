import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { dedupe: ["react", "@tanstack/react-query", "@tanstack/react-db"] },
  test: {
    name: "mobile",
    alias: [
      {
        find: /^react-native$/,
        replacement: fileURLToPath(new URL("./scripts/app-state-stand-in.ts", import.meta.url)),
      },
      {
        find: /^@repo\/ui-native$/,
        replacement: fileURLToPath(new URL("./scripts/ui-native-stand-in.ts", import.meta.url)),
      },
    ],
    include: ["src/**/*.test.ts", "scripts/**/*.test.ts"],
    setupFiles: ["../../packages/wire/src/testing/file-time-cap.ts"],
  },
});
