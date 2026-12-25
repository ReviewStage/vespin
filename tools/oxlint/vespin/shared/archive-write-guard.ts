import { Schema } from "effect";
import { readPluginFile } from "./repository-path.ts";

export const ARCHIVE_COLUMNS: ReadonlySet<string> = new Set(["archivedAt", "archivedBy"]);

export const WRITE_METHODS: ReadonlySet<string> = new Set(["set", "values"]);

const NonEmpty = Schema.NonEmptyString;

const ArchiveWritesFileSchema = Schema.Struct({
  writers: Schema.Record(NonEmpty, NonEmpty),
  allowed: Schema.Record(NonEmpty, NonEmpty),
});

const ARCHIVE_WRITES_FILE = Schema.decodeUnknownSync(
  Schema.fromJsonString(ArchiveWritesFileSchema),
  { onExcessProperty: "error" },
)(readPluginFile("archive-writes.json"));

export const ARCHIVE_WRITERS: ReadonlyMap<string, string> = new Map(
  Object.entries(ARCHIVE_WRITES_FILE.writers),
);

export const ARCHIVE_ALLOWED: Readonly<Record<string, string>> = ARCHIVE_WRITES_FILE.allowed;

export function isStoreModule(source: string, store: string): boolean {
  const bare = source.replace(/\.[cm]?[jt]s$/u, "");
  return bare === store || bare.endsWith(`/${store}`);
}
