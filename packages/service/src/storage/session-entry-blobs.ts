import { randomUUID } from "node:crypto";
import {
  holdSessionBlobKeys,
  type SessionEntry,
  type SessionEntryWrite,
  type StoredSessionEntry,
} from "@repo/database/models/claude-session-entries";
import { Clock, Duration, Effect, Option, Predicate, Schema } from "effect";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
  logBlobStoreFailure,
} from "./blob-store.js";

const SESSION_ENTRY_BLOB = {
  PATH_PREFIX: "session-entries/",
  MARKER_PREFIX: "vespin-blob:",
  READS_AT_ONCE: 8,
  WRITES_AT_ONCE: 8,
  MIN_CHARS: 8 * 1024,
  CONTENT_TYPE: "text/plain",
  WRITE_DEADLINE: Duration.seconds(20),
} as const;

const MOVABLE_FIELD = {
  DATA: "data",
  BASE64: "base64",
  IMAGE_URL: "image_url",
} as const;

const BASE64_SOURCE_TYPE = "base64";

const DATA_URL_PREFIX = "data:";

const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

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

function movable(holder: Schema.JsonObject, field: string, value: Schema.Json): value is string {
  if (!Predicate.isString(value) || value.length < SESSION_ENTRY_BLOB.MIN_CHARS) return false;

  switch (field) {
    case MOVABLE_FIELD.DATA:
      return holder.type === BASE64_SOURCE_TYPE;
    case MOVABLE_FIELD.BASE64:
      return true;
    case MOVABLE_FIELD.IMAGE_URL:
      return value.startsWith(DATA_URL_PREFIX);
    default:
      return false;
  }
}

function strippedValue(value: Schema.Json, keep: (text: string) => string): Schema.Json {
  if (isJsonArray(value)) return value.map((item) => strippedValue(item, keep));

  return isJsonObject(value) ? strippedObject(value, keep) : value;
}

function strippedObject(
  value: Schema.JsonObject,
  keep: (text: string) => string,
): Schema.JsonObject {
  return Object.fromEntries(
    Object.entries(value).map(([field, item]) => [
      field,
      movable(value, field, item) ? keep(item) : strippedValue(item, keep),
    ]),
  );
}

const utf8Bytes = (text: string) => Buffer.byteLength(text, "utf8");

interface StoredOut {
  readonly writes: readonly SessionEntryWrite[];
  readonly objects: ReadonlyMap<string, string>;
}

export function storedOutEntries(entries: readonly SessionEntry[]): StoredOut {
  const keyOfText = new Map<string, string>();

  const writes = entries.map((entry): SessionEntryWrite => {
    const json = decodeJsonObject(entry);

    if (Option.isNone(json)) return { entry, blobKeys: [], blobBytes: 0 };
    const named = new Set<string>();
    let blobBytes = 0;

    const stripped = strippedObject(json.value, (text) => {
      const key = keyOfText.get(text) ?? `${SESSION_ENTRY_BLOB.PATH_PREFIX}${randomUUID()}`;
      const marker = sessionEntryBlobMarker(key);

      keyOfText.set(text, key);
      named.add(key);
      blobBytes += utf8Bytes(text) - utf8Bytes(marker);

      return marker;
    });

    return named.size === 0
      ? { entry, blobKeys: [], blobBytes: 0 }
      : { entry: stripped, blobKeys: [...named], blobBytes };
  });

  return {
    writes,
    objects: new Map([...keyOfText].map(([text, key]) => [key, text])),
  };
}

const encoder = new TextEncoder();

export const keptSessionBlobs = (objects: ReadonlyMap<string, string>) =>
  Effect.gen(function* () {
    const store = yield* BlobStore;
    yield* holdSessionBlobKeys([...objects.keys()], new Date(yield* Clock.currentTimeMillis));
    yield* Effect.forEach(
      objects,
      ([key, text]) => store.put(key, encoder.encode(text), SESSION_ENTRY_BLOB.CONTENT_TYPE),
      { concurrency: SESSION_ENTRY_BLOB.WRITES_AT_ONCE, discard: true },
    );
  });

export const writtenSessionEntries = /* @__PURE__ */ Effect.fn("storage/writtenSessionEntries")(
  function* (entries: readonly SessionEntry[]) {
    const { writes, objects } = storedOutEntries(entries);

    if (objects.size === 0) return writes;

    const written = yield* keptSessionBlobs(objects).pipe(
      Effect.timeout(SESSION_ENTRY_BLOB.WRITE_DEADLINE),
      Effect.as(true),
      Effect.catchTag("BlobStoreFailure", (failure) =>
        Effect.as(logBlobStoreFailure(failure), false),
      ),
      Effect.catchTag("TimeoutError", () =>
        Effect.as(Effect.logWarning("Blob store too slow: session entries kept inline"), false),
      ),
    );

    return written
      ? writes
      : entries.map((entry): SessionEntryWrite => ({ entry, blobKeys: [], blobBytes: 0 }));
  },
);
