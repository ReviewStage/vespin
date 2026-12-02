// file-type-icons.mjs -- the file tree's type icons (`@pierre/trees`' complete set): which icon a file's name takes, and each icon's art, read from the tree's own build so every app draws what the window's tree draws.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getBuiltInSpriteSheet } from "@pierre/trees";

/** The icon set the window's tree draws (`@repo/panel`'s `file-tree/index.ts`). */
const ICON_SET = "complete";

/** The tree's tables, by the names its build declares them under, which it exports none of. */
const RULE_TABLE = {
  BY_NAME: "BUILT_IN_FILE_NAME_TOKENS",
  BY_EXTENSION: "BUILT_IN_FILE_EXTENSION_TOKENS",
  EXTENSION_OVERRIDES: "COMPLETE_EXTENSION_OVERRIDES",
};

/** A type icon's symbol in the tree's sprite sheet: its type, its view box, and its paths. */
const SYMBOL =
  /<symbol id="file-tree-builtin-([a-z0-9-]+)" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/g;

/** The tree's build of its built-in icons, beside its entry. */
function builtInSource() {
  const entry = fileURLToPath(import.meta.resolve("@pierre/trees"));

  return readFileSync(join(dirname(entry), "builtInIcons.js"), "utf8");
}

/** One of the tree's rule tables, an object literal of names to types, read from its build; fails loudly where the tree no longer declares it. */
function ruleTable(source, name) {
  const declared = source.match(new RegExp(`const ${name} = (\\{[\\s\\S]*?\\n\\});`));

  if (declared === null) throw new Error(`@pierre/trees no longer declares ${name}`);

  return Function(`"use strict"; return (${declared[1]});`)();
}

/**
 * Which type a file takes, as the tree resolves it in its complete set
 * (`resolveBuiltInFileIconToken`): by its whole name, then by each of its
 * extensions, longest first, an override of the complete set before the
 * shared table.
 */
export function fileTypeRules() {
  const source = builtInSource();

  return {
    byName: ruleTable(source, RULE_TABLE.BY_NAME),
    byExtension: ruleTable(source, RULE_TABLE.BY_EXTENSION),
    extensionOverrides: ruleTable(source, RULE_TABLE.EXTENSION_OVERRIDES),
  };
}

/** Each type's icon as a standalone SVG in \`currentColor\`, which its ink is laid in, its faint layer keeping its opacity. */
export function fileTypeIconArt() {
  const sheet = getBuiltInSpriteSheet(ICON_SET);

  return Object.fromEntries(
    [...sheet.matchAll(SYMBOL)].map(([, type, viewBox, body]) => [
      type,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="16" height="16">${body
        .replaceAll(/currentcolor/gi, "currentColor")
        .replaceAll(/\s*\n\s*/g, "")}</svg>`,
    ]),
  );
}
