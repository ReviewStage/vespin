import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Schema } from "effect";

/**
 * message-body-guard.ts -- what the `one-message-body` rule reads: the parts a
 * message's words and files are drawn from (an Inbox message's words, a sent
 * line's, the files kept beside a chat message, and the card an answer
 * heads its reply with), each by the module that exports it, and the files
 * that may draw with them, each with why. Every other surface draws a
 * message through those files' components (`FeedMessage`'s rows,
 * `ChatMessageBody`), so a picture its words name stands where its marker
 * does and an answer heads its own reply, as the Inbox's thread draws them.
 * The rule started clean, so it takes no baseline.
 */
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

/** Each part of a message's body by the name its module exports it under, with that module's file name. */
export const BODY_PARTS: ReadonlyMap<string, string> = new Map(
  Object.entries(MESSAGE_BODY_FILE.parts),
);

/** Each row a thread's message is drawn in, by the name its module exports it under, with that module's file name: a row whose words are handed in. */
export const BODY_ROWS: ReadonlyMap<string, string> = new Map(
  Object.entries(MESSAGE_BODY_FILE.rows),
);

/** Each reader of a message's words that draws no file its words name, by its export, with its module: words handed to a row through one would draw a picture's marker as words. */
export const BODY_WORDS: ReadonlyMap<string, string> = new Map(
  Object.entries(MESSAGE_BODY_FILE.words),
);

/** The files that may draw with the parts, by repository path, each with the one line that says why. */
export const BODY_DRAWERS: Readonly<Record<string, string>> = MESSAGE_BODY_FILE.drawers;

/** Whether an import's source is a part's module: its file name at the end of a relative path. */
export function isBodyModule(source: string, from: string): boolean {
  return source === from || source.endsWith(`/${from}`);
}

/** Whether a file is a test, which draws what it checks. */
export function isBodyExemptFile(file: string): boolean {
  return /\.test\.[cm]?[jt]sx?$/u.test(file) || /(?:^|\/)(?:tests|testing)\//u.test(file);
}

/** Whether a file's text names a part, as far as the text says: the only file that has anything to silence. */
export function namesBodyPart(text: string): boolean {
  return [...BODY_PARTS.keys(), ...BODY_ROWS.keys()].some((part) => text.includes(part));
}
