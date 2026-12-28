import { Schema } from "effect";

import { readPluginFile, TYPESCRIPT_SOURCE } from "./repository-path.ts";
import { isTestOrSupportFile } from "./test-guard.ts";

const NonEmpty = Schema.NonEmptyString;

const SitesSchema = Schema.Record(NonEmpty, Schema.Record(NonEmpty, NonEmpty));

const LIST_HOSTS_FILE = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ kept: SitesSchema, notListRows: SitesSchema })),
  { onExcessProperty: "error" },
)(readPluginFile("list-hosts.json"));

export const SWIFT_UI_MODULE = "@expo/ui/swift-ui";

export const SWIFT_UI_HOST = "Host";

export const ROW_HOSTS: ReadonlySet<string> = new Set(["RowHost", "Island"]);

export const HOST_WRAPPERS: ReadonlySet<string> = new Set(["InlineHost", ...ROW_HOSTS]);

export const LIST_SLOTS: ReadonlySet<string> = new Set([
  "CellRendererComponent",
  "ItemSeparatorComponent",
  "ListEmptyComponent",
  "ListFooterComponent",
  "ListHeaderComponent",
  "renderItem",
]);

const NATIVE_ROOTS = ["apps/mobile/", "packages/ui-native/"];

const ROW_COMPONENT = /^[A-Z]\w*(?:Ask|Card|Cell|Item|Row)$/u;

export function drawsNativeLists(file: string): boolean {
  return (
    NATIVE_ROOTS.some((root) => file.startsWith(root)) &&
    TYPESCRIPT_SOURCE.test(file) &&
    !isTestOrSupportFile(file)
  );
}

export function isKeptHost(file: string, places: readonly string[]): boolean {
  const kept = LIST_HOSTS_FILE.kept[file];

  return kept !== undefined && places.some((place) => Object.hasOwn(kept, place));
}

export function isListRow(file: string, place: string): boolean {
  return (
    ROW_COMPONENT.test(place) && !Object.hasOwn(LIST_HOSTS_FILE.notListRows[file] ?? {}, place)
  );
}
