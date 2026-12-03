import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getBuiltInSpriteSheet } from "@pierre/trees";

const ICON_SET = "complete";

const RULE_TABLE = {
  BY_NAME: "BUILT_IN_FILE_NAME_TOKENS",
  BY_EXTENSION: "BUILT_IN_FILE_EXTENSION_TOKENS",
  EXTENSION_OVERRIDES: "COMPLETE_EXTENSION_OVERRIDES",
};

const SYMBOL =
  /<symbol id="file-tree-builtin-([a-z0-9-]+)" viewBox="([^"]+)">([\s\S]*?)<\/symbol>/g;

function builtInSource() {
  const entry = fileURLToPath(import.meta.resolve("@pierre/trees"));

  return readFileSync(join(dirname(entry), "builtInIcons.js"), "utf8");
}

function ruleTable(source, name) {
  const declared = source.match(new RegExp(`const ${name} = (\\{[\\s\\S]*?\\n\\});`));

  if (declared === null) throw new Error(`@pierre/trees no longer declares ${name}`);

  return Function(`"use strict"; return (${declared[1]});`)();
}

export function fileTypeRules() {
  const source = builtInSource();

  return {
    byName: ruleTable(source, RULE_TABLE.BY_NAME),
    byExtension: ruleTable(source, RULE_TABLE.BY_EXTENSION),
    extensionOverrides: ruleTable(source, RULE_TABLE.EXTENSION_OVERRIDES),
  };
}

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
