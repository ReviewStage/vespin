import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vitest/config";

const FLASH_LIST_DIRECTORY = "/@shopify/flash-list/";

const TEST_FILE = ".test.ts";

const WINDOW_DIMENSIONS_FILE = "/window-dimensions.tsx";

const FLASH_LIST_DEVICE = fileURLToPath(
  new URL("src/testing/flash-list-device.ts", import.meta.url),
);

function flashListDevice(): Plugin {
  return {
    name: "flash-list-device",
    enforce: "pre",
    resolveId(source, importer) {
      const asked =
        importer?.includes(FLASH_LIST_DIRECTORY) ||
        importer?.endsWith(TEST_FILE) ||
        importer?.endsWith(WINDOW_DIMENSIONS_FILE);

      if (source !== "react-native" || !asked) return null;

      return FLASH_LIST_DEVICE;
    },
  };
}

export default defineConfig({
  plugins: [flashListDevice()],
  test: {
    name: "ui-native",
    include: ["src/**/*.test.ts"],
    setupFiles: ["../wire/src/testing/file-time-cap.ts"],
  },
});
