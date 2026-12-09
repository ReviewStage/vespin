import type {
  SessionEntry,
  StoredSessionEntry,
} from "@repo/database/models/claude-session-entries";
import { Effect, Option, Predicate, Schema } from "effect";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "./blob-store.js";

const SESSION_ENTRY_BLOB = {
  PATH_PREFIX: "session-entries/",
  MARKER_PREFIX: "vespin-blob:",
  READS_AT_ONCE: 8,
} as const;

const utf8 = new TextDecoder("utf-8", { fatal: true });

export function sessionEntryBlobMarker(key: string): string {
  return `${SESSION_ENTRY_BLOB.MARKER_PREFIX}${key}`;
}

function namedKey(value: string, named: ReadonlySet<string>): string | undefined {
  if (!value.startsWith(SESSION_ENTRY_BLOB.MARKER_PREFIX)) return undefined;
  const key = value.slice(SESSION_ENTRY_BLOB.MARKER_PREFIX.length);

  return named.has(key) ? key : undefined;
}

function isJsonArray(value: Schema.Json): value is Schema.JsonArray {
  return Array.isArray(value);
}

function isJsonObject(value: Schema.Json): value is Schema.JsonObject {
  return Predicate.isObject(value) && !Array.isArray(value);
}

function markedKeys(value: Schema.Json, named: ReadonlySet<string>, into: Set<string>): void {
  if (Predicate.isString(value)) {
    const key = namedKey(value, named);

    if (key !== undefined) into.add(key);

    return;
  }

  if (isJsonArray(value)) {
    for (const item of value) markedKeys(item, named, into);

    return;
  }

  if (isJsonObject(value)) {
    for (const item of Object.values(value)) markedKeys(item, named, into);
  }
}

function restoredValue(
  value: Schema.Json,
  named: ReadonlySet<string>,
  restored: ReadonlyMap<string, string>,
): Schema.Json {
  if (Predicate.isString(value)) {
    const key = namedKey(value, named);

    return key === undefined ? value : (restored.get(key) ?? value);
  }

  if (isJsonArray(value)) return value.map((item) => restoredValue(item, named, restored));

  if (isJsonObject(value)) return restoredObject(value, named, restored);

  return value;
}

function restoredObject(
  value: Schema.JsonObject,
  named: ReadonlySet<string>,
  restored: ReadonlyMap<string, string>,
): Schema.JsonObject {
  return Object.fromEntries(
    Object.entries(value).map(([field, item]) => [field, restoredValue(item, named, restored)]),
  );
}

const decodeJsonObject = Schema.decodeUnknownOption(Schema.JsonObject);

const unreadable = (key: string, cause?: unknown) =>
  new BlobStoreFailure({
    operation: BLOB_STORE_OPERATION.GET,
    reason: BLOB_STORE_FAILURE.REQUEST,
    pathnames: [key],
    cause,
  });

const readBlob = (key: string) =>
  Effect.flatMap(
    Effect.flatMap(BlobStore, (store) => store.get(key)),
    (found) =>
      Option.match(found, {
        onNone: () => Effect.fail(unreadable(key)),
        onSome: (bytes) =>
          Effect.try({
            try: () => [key, utf8.decode(bytes)] as const,
            catch: (cause) => unreadable(key, cause),
          }),
      }),
  );

interface MarkedEntry {
  readonly entry: SessionEntry;
  readonly json: Option.Option<Schema.JsonObject>;
  readonly named: ReadonlySet<string>;
}

function markedEntry({ entry, blobKeys }: StoredSessionEntry): MarkedEntry {
  return {
    entry,
    json: blobKeys.length === 0 ? Option.none() : decodeJsonObject(entry),
    named: new Set(blobKeys),
  };
}

export const restoredSessionEntries = /* @__PURE__ */ Effect.fn("storage/restoredSessionEntries")(
  function* (stored: readonly StoredSessionEntry[]) {
    const marked = stored.map(markedEntry);
    const wanted = new Set<string>();

    for (const { json, named } of marked) {
      if (Option.isSome(json)) markedKeys(json.value, named, wanted);
    }

    if (wanted.size === 0) return stored.map(({ entry }) => entry);

    const restored = new Map(
      yield* Effect.forEach(wanted, readBlob, { concurrency: SESSION_ENTRY_BLOB.READS_AT_ONCE }),
    );

    return marked.map(
      ({ entry, json, named }): SessionEntry =>
        Option.match(json, {
          onNone: () => entry,
          onSome: (value) => restoredObject(value, named, restored),
        }),
    );
  },
);
