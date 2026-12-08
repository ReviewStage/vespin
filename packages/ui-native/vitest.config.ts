import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vitest/config";

const FLASH_LIST_DIRECTORY = "/@shopify/flash-list/";

const DEVICE_PIXEL_RATIO = fileURLToPath(
  new URL("src/testing/device-pixel-ratio.ts", import.meta.url),
);

function flashListDevice(): Plugin {
  return {
    name: "flash-list-device",
    enforce: "pre",
    resolveId(source, importer) {
      if (source !== "react-native" || !importer?.includes(FLASH_LIST_DIRECTORY)) return null;

      return DEVICE_PIXEL_RATIO;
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
