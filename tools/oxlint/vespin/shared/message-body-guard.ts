import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Schema } from "effect";

export const MESSAGE_BODY_GUARD_RULE = "vespin/one-message-body";

const PLUGIN_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const NonEmpty = Schema.NonEmptyString;

const MessageBodyFileSchema = Schema.Struct({
  parts: Schema.Record(NonEmpty, NonEmpty),
  rows: Schema.Record(NonEmpty, NonEmpty),
  words: Schema.Record(NonEmpty, NonEmpty),
  drawers: Schema.Record(NonEmpty, NonEmpty),
});

const MESSAGE_BODY_FILE = Schema.decodeUnknownSync(Schema.fromJsonString(MessageBodyFileSchema), {
  onExcessProperty: "error",
})(readFileSync(path.join(PLUGIN_DIRECTORY, "message-body.json"), "utf8"));

export const BODY_PARTS: ReadonlyMap<string, string> = new Map(
  Object.entries(MESSAGE_BODY_FILE.parts),
);

export const BODY_ROWS: ReadonlyMap<string, string> = new Map(
  Object.entries(MESSAGE_BODY_FILE.rows),
);

export const BODY_WORDS: ReadonlyMap<string, string> = new Map(
  Object.entries(MESSAGE_BODY_FILE.words),
);

export const BODY_DRAWERS: Readonly<Record<string, string>> = MESSAGE_BODY_FILE.drawers;

export function isBodyModule(source: string, from: string): boolean {
  return source === from || source.endsWith(`/${from}`);
}

export function isBodyExemptFile(file: string): boolean {
  return /\.test\.[cm]?[jt]sx?$/u.test(file) || /(?:^|\/)(?:tests|testing)\//u.test(file);
}

export function namesBodyPart(text: string): boolean {
  return [...BODY_PARTS.keys(), ...BODY_ROWS.keys()].some((part) => text.includes(part));
}
