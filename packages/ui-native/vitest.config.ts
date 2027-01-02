import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vitest/config";

const FLASH_LIST_DIRECTORY = "/@shopify/flash-list/";

const TEST_FILE = ".test.ts";

const WINDOW_DIMENSIONS_FILE = "/window-dimensions.tsx";

const FLASH_LIST_DEVICE = fileURLToPath(
  new URL("src/testing/flash-list-device.ts", import.meta.url),
);

const EXPO_UI_MODULES = ["@expo/ui/swift-ui", "@expo/ui/swift-ui/modifiers"];

const EXPO_UI_DEVICE = fileURLToPath(new URL("src/testing/expo-ui-device.ts", import.meta.url));

function expoUiDevice(): Plugin {
  return {
    name: "expo-ui-device",
    enforce: "pre",
    resolveId: (source) => (EXPO_UI_MODULES.includes(source) ? EXPO_UI_DEVICE : null),
  };
}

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
  plugins: [flashListDevice(), expoUiDevice()],
  test: {
    name: "ui-native",
    include: ["src/**/*.test.ts"],
    setupFiles: ["../wire/src/testing/file-time-cap.ts"],
  },
});
