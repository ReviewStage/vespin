const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { join } = require("node:path");
const { SourceSkips } = require("expo/fingerprint");
const { installedPatches } = require("./scripts/installed-patches.ts");

const NATIVE_INPUTS = [
  {
    type: "contents",
    id: "appConfigSource",
    contents: readFileSync(join(__dirname, "app.config.ts"), "utf8"),
  },
  {
    type: "contents",
    id: "appVersion",
    contents: JSON.parse(readFileSync(join(__dirname, "package.json"), "utf8")).version,
  },
  {
    type: "contents",
    id: "lucideReactVersion",
    contents: createRequire(join(__dirname, "../../packages/ui/package.json"))(
      "lucide-react/package.json",
    ).version,
  },
  { type: "file", filePath: "scripts/simulator-build.sh" },
  { type: "dir", filePath: "app-intents" },
  { type: "dir", filePath: "live-activity" },
  { type: "dir", filePath: "notification-content" },
  { type: "dir", filePath: "notification-service" },
  { type: "dir", filePath: "share-extension" },
  { type: "dir", filePath: "../../packages/brand/assets" },
  { type: "dir", filePath: "../../packages/brand/src" },
  { type: "dir", filePath: "../../packages/ui-native/assets" },
  ...installedPatches(join(__dirname, "../.."), "apps/mobile").map((patch) => ({
    type: "file",
    filePath: `../../${patch}`,
  })),
];

/** @type {import('@expo/fingerprint').Config} */
module.exports = {
  sourceSkips: SourceSkips.ExpoConfigAll,
  extraSources: NATIVE_INPUTS.map((source) => ({ ...source, reasons: ["vespinNativeInput"] })),
};
