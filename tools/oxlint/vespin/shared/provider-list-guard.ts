import { Schema } from "effect";
import { readPluginFile } from "./repository-path.ts";

export const PROVIDER_LIST_GUARD_RULE = "vespin/providers-from-one-list";

export const PROVIDER_SETS: ReadonlySet<string> = new Set([
  "MODEL_PROVIDER",
  "PROVIDER_KEY_PROVIDER",
]);

const ProviderListsFileSchema = Schema.Record(Schema.NonEmptyString, Schema.NonEmptyString);

const PROVIDER_LISTERS = Schema.decodeUnknownSync(Schema.fromJsonString(ProviderListsFileSchema))(
  readPluginFile("provider-lists.json"),
);

export function listsProvidersByHand(file: string): boolean {
  return (
    PROVIDER_LISTERS[file] === undefined &&
    !/\.test\.[cm]?[jt]sx?$/u.test(file) &&
    !/(?:^|\/)(?:tests|testing)\//u.test(file)
  );
}

export function namesProviderSet(text: string): boolean {
  return [...PROVIDER_SETS].some((set) => new RegExp(`\\b${set}\\s*\\.`, "u").test(text));
}
