import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Schema } from "effect";

export const MESSAGE_BOX_GUARD_RULE = "vespin/one-message-box";

const PLUGIN_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const NonEmpty = Schema.NonEmptyString;

const MessageBoxFileSchema = Schema.Struct({
  parts: Schema.Record(NonEmpty, NonEmpty),
  builders: Schema.Record(NonEmpty, NonEmpty),
});

const MESSAGE_BOX_FILE = Schema.decodeUnknownSync(Schema.fromJsonString(MessageBoxFileSchema), {
  onExcessProperty: "error",
})(readFileSync(path.join(PLUGIN_DIRECTORY, "message-box.json"), "utf8"));

export const BOX_PARTS: ReadonlyMap<string, string> = new Map(
  Object.entries(MESSAGE_BOX_FILE.parts),
);

export const BOX_BUILDERS: Readonly<Record<string, string>> = MESSAGE_BOX_FILE.builders;

export function isPartModule(source: string, from: string): boolean {
  return source === from || source.endsWith(`/${from}`);
}

export function isExemptFile(file: string): boolean {
  return (
    file.startsWith("packages/ui/") ||
    /\.test\.[cm]?[jt]sx?$/u.test(file) ||
    /(?:^|\/)(?:tests|testing)\//u.test(file)
  );
}

export function namesBoxPart(text: string): boolean {
  return [...BOX_PARTS.keys()].some((part) => text.includes(part));
}
