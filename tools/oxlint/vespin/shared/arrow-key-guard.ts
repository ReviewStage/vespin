import { Schema } from "effect";

import { type Baseline, BaselineSchema } from "./baseline.ts";
import { readPluginFile } from "./repository-path.ts";

export const ARROW_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Home",
  "End",
]);

export const SHORTCUT_KEY_REGISTRY = "SHORTCUT_KEY";
export const SHORTCUT_ARROW_NAMES: ReadonlySet<string> = new Set([
  "UP",
  "DOWN",
  "LEFT",
  "RIGHT",
  "HOME",
  "END",
]);

export const KEY_PROPERTIES: ReadonlySet<string> = new Set(["key", "code"]);

const NonEmpty = Schema.NonEmptyString;

const ArrowKeysFileSchema = Schema.Struct({
  exempt: Schema.Array(Schema.Struct({ path: NonEmpty, reason: NonEmpty })),
  baseline: BaselineSchema,
});

export const readArrowKeys = Schema.decodeUnknownSync(Schema.fromJsonString(ArrowKeysFileSchema), {
  onExcessProperty: "error",
});

const ARROW_KEYS_FILE = readArrowKeys(readPluginFile("arrow-keys.json"));

export const ARROW_KEY_EXEMPTIONS: readonly string[] = ARROW_KEYS_FILE.exempt.map(
  (entry) => entry.path,
);

export const ARROW_KEY_BASELINE: Baseline = ARROW_KEYS_FILE.baseline;

export function isExempt(file: string): boolean {
  return ARROW_KEY_EXEMPTIONS.some((prefix) => file.startsWith(prefix));
}
