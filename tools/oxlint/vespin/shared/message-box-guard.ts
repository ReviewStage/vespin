import { Schema } from "effect";
import { isUiFile, readPluginFile } from "./repository-path.ts";
import { isTestOrSupportFile } from "./test-guard.ts";

export const MESSAGE_BOX_GUARD_RULE = "vespin/one-message-box";

const NonEmpty = Schema.NonEmptyString;

const MessageBoxFileSchema = Schema.Struct({
  parts: Schema.Record(NonEmpty, NonEmpty),
  builders: Schema.Record(NonEmpty, NonEmpty),
});

const MESSAGE_BOX_FILE = Schema.decodeUnknownSync(Schema.fromJsonString(MessageBoxFileSchema), {
  onExcessProperty: "error",
})(readPluginFile("message-box.json"));

export const BOX_PARTS: ReadonlyMap<string, string> = new Map(
  Object.entries(MESSAGE_BOX_FILE.parts),
);

export const BOX_BUILDERS: Readonly<Record<string, string>> = MESSAGE_BOX_FILE.builders;

export function isExemptFile(file: string): boolean {
  return isUiFile(file) || isTestOrSupportFile(file);
}

export function namesBoxPart(text: string): boolean {
  return [...BOX_PARTS.keys()].some((part) => text.includes(part));
}
