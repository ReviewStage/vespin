// fingerprint.config.js -- what `@expo/fingerprint` hashes as the app's native inputs, beyond what it finds on its own, so a simulator build is reused only for the native sources it was built from.

const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const { join } = require("node:path");

/**
 * Expo's fingerprint hashes the evaluated app config, each autolinked
 * module's `ios/`, each native package's name and version, and the files
 * the config imports. It cannot see what `app.config.ts`'s own plugins do
 * (a function drops out of the evaluated config) or the files they copy or
 * read at prebuild, and pnpm's patches sit at the repository's root, out of
 * its sight, with a patched package keeping its version; nor does it know
 * how `scripts/simulator-build.sh` builds the app. Each of those is
 * hashed here whole, so a change to any of them builds the app afresh.
 * Note that `app.config.ts` is read as contents, because the fingerprint
 * ignores that file by name wherever it is listed, and that lucide-react's
 * version is named too, because the prebuild outlines every glyph of the
 * copy `@repo/ui` resolves into the app's symbol catalog
 * (`@repo/brand/every-lucide-symbol`), by a path the fingerprint cannot
 * follow.
 */
const NATIVE_INPUTS = [
  {
    type: "contents",
    id: "appConfigSource",
    contents: readFileSync(join(__dirname, "app.config.ts"), "utf8"),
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
  { type: "dir", filePath: "../../packages/ui-native/assets" },
  { type: "dir", filePath: "../../patches" },
];

/** @type {import('@expo/fingerprint').Config} */
module.exports = {
  extraSources: NATIVE_INPUTS.map((source) => ({ ...source, reasons: ["vespinNativeInput"] })),
};
