import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Schema } from "effect";

export const ARCHIVE_WRITE_GUARD_RULE = "vespin/archive-through-agent-change";

export const ARCHIVE_COLUMNS: ReadonlySet<string> = new Set(["archivedAt", "archivedBy"]);

export const WRITE_METHODS: ReadonlySet<string> = new Set(["set", "values"]);

const COLUMN_WRITE = /\.(?:set|values)\(\s*\{[^}]*\barchived(?:At|By)\b/u;

const PLUGIN_DIRECTORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const NonEmpty = Schema.NonEmptyString;

const ArchiveWritesFileSchema = Schema.Struct({
  writers: Schema.Record(NonEmpty, NonEmpty),
  allowed: Schema.Record(NonEmpty, NonEmpty),
});

const ARCHIVE_WRITES_FILE = Schema.decodeUnknownSync(
  Schema.fromJsonString(ArchiveWritesFileSchema),
  { onExcessProperty: "error" },
)(readFileSync(path.join(PLUGIN_DIRECTORY, "archive-writes.json"), "utf8"));

export const ARCHIVE_WRITERS: ReadonlyMap<string, string> = new Map(
  Object.entries(ARCHIVE_WRITES_FILE.writers),
);

export const ARCHIVE_ALLOWED: Readonly<Record<string, string>> = ARCHIVE_WRITES_FILE.allowed;

export function isStoreModule(source: string, store: string): boolean {
  const bare = source.replace(/\.[cm]?[jt]s$/u, "");
  return bare === store || bare.endsWith(`/${store}`);
}

export function namesArchiveWrite(text: string): boolean {
  return (
    COLUMN_WRITE.test(text) ||
    [...ARCHIVE_WRITERS.keys()].some((writer) => new RegExp(`\\b${writer}\\b`, "u").test(text))
  );
}

export function isTestFile(file: string): boolean {
  return /\.test\.[cm]?[jt]sx?$/u.test(file) || /(?:^|\/)(?:tests|testing)\//u.test(file);
}
