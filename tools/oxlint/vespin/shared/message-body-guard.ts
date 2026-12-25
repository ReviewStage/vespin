import { Schema } from "effect";
import { readPluginFile } from "./repository-path.ts";

const NonEmpty = Schema.NonEmptyString;

const MessageBodyFileSchema = Schema.Struct({
  parts: Schema.Record(NonEmpty, NonEmpty),
  rows: Schema.Record(NonEmpty, NonEmpty),
  words: Schema.Record(NonEmpty, NonEmpty),
  drawers: Schema.Record(NonEmpty, NonEmpty),
});

const MESSAGE_BODY_FILE = Schema.decodeUnknownSync(Schema.fromJsonString(MessageBodyFileSchema), {
  onExcessProperty: "error",
})(readPluginFile("message-body.json"));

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
