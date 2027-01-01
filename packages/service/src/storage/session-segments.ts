import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import { mcpToolPrefixesIn } from "@repo/agent-runner/protocol";
import {
  appendSessionSegment,
  holdSessionBlob,
  isAsideEntry,
  listSessionSegments,
  readSessionSegmentPage,
  type SessionEntry,
  type SessionEntryKey,
  SessionEntrySchema,
  type SessionSegment,
  sessionSegmentOfUuid,
} from "@repo/database/models/claude-session-segments";
import type { ConversationTarget } from "@repo/database/models/writer";
import { Clock, Duration, Effect, Option, Schema } from "effect";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
  type BlobStoreOperation,
} from "./blob-store.js";

const SESSION_SEGMENT = {
  PATH_PREFIX: "session-segments/",
  CONTENT_TYPE: "application/gzip",
  READS_AT_ONCE: 16,
  WRITE_DEADLINE: Duration.seconds(20),
} as const;

const zipped = promisify(gzip);
const unzipped = promisify(gunzip);

const decodeEntries = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Schema.Array(SessionEntrySchema)),
);

const failed = (operation: BlobStoreOperation, key: string, cause?: unknown) =>
  new BlobStoreFailure({
    operation,
    reason: BLOB_STORE_FAILURE.REQUEST,
    pathnames: [key],
    cause,
  });

export const appendSessionEntries = /* @__PURE__ */ Effect.fn("storage/appendSessionEntries")(
  function* (target: ConversationTarget, key: SessionEntryKey, entries: readonly SessionEntry[]) {
    if (entries.length === 0) return;
    const store = yield* BlobStore;
    const blobKey = `${SESSION_SEGMENT.PATH_PREFIX}${randomUUID()}`;
    const text = JSON.stringify(entries);
    const aside = entries.filter((entry) => isAsideEntry(key, entry));
    const body = yield* Effect.promise(() => zipped(text));

    yield* holdSessionBlob(blobKey, new Date(yield* Clock.currentTimeMillis));
    yield* store.put(blobKey, body, SESSION_SEGMENT.CONTENT_TYPE).pipe(
      Effect.timeout(SESSION_SEGMENT.WRITE_DEADLINE),
      Effect.catchTag("TimeoutError", (cause) =>
        Effect.fail(failed(BLOB_STORE_OPERATION.PUT, blobKey, cause)),
      ),
    );
    yield* appendSessionSegment(target, key, {
      blobKey,
      byteCount: Buffer.byteLength(text),
      asideByteCount: aside.length === 0 ? 0 : Buffer.byteLength(JSON.stringify(aside)),
      mcpPrefixes: [...mcpToolPrefixesIn(text)],
      entries,
    });
  },
);

const segmentEntries = ({ blobKey }: SessionSegment) =>
  Effect.gen(function* () {
    const found = yield* (yield* BlobStore).get(blobKey);

    if (Option.isNone(found)) {
      return yield* Effect.fail(failed(BLOB_STORE_OPERATION.GET, blobKey));
    }

    const unreadable = (cause: unknown) => failed(BLOB_STORE_OPERATION.GET, blobKey, cause);

    const text = yield* Effect.tryPromise({
      try: () => unzipped(found.value),
      catch: unreadable,
    });

    return yield* Effect.mapError(decodeEntries(text.toString("utf8")), unreadable);
  });

const entriesOf = (key: SessionEntryKey, segments: readonly SessionSegment[]) =>
  Effect.map(
    Effect.forEach(
      segments,
      (segment) =>
        Effect.map(segmentEntries(segment), (entries) => {
          const from = segment.whole
            ? entries.findIndex((entry) => entry.uuid === segment.startsAt)
            : entries.length;

          return entries.filter((entry, at) => at >= from || isAsideEntry(key, entry));
        }),
      { concurrency: SESSION_SEGMENT.READS_AT_ONCE },
    ),
    (read) => read.flat(),
  );

export const loadSessionEntries = /* @__PURE__ */ Effect.fn("storage/loadSessionEntries")(
  function* (target: ConversationTarget, key: SessionEntryKey) {
    const segments = yield* listSessionSegments(target, key);

    return segments.length === 0
      ? Option.none<readonly SessionEntry[]>()
      : Option.some<readonly SessionEntry[]>(yield* entriesOf(key, segments));
  },
);

export const loadSessionEntryPage = /* @__PURE__ */ Effect.fn("storage/loadSessionEntryPage")(
  function* (
    target: ConversationTarget,
    key: SessionEntryKey,
    after: number | null,
    options: { readonly fromLatestCompaction?: boolean } = {},
  ) {
    const { segments, next } = yield* readSessionSegmentPage(target, key, after, options);

    return { entries: yield* entriesOf(key, segments), next };
  },
);

export const readSessionEntryOfUuid = /* @__PURE__ */ Effect.fn("storage/readSessionEntryOfUuid")(
  function* (target: ConversationTarget, uuid: string) {
    const segment = yield* sessionSegmentOfUuid(target, uuid);

    if (Option.isNone(segment)) return Option.none<SessionEntry>();
    const entries = yield* segmentEntries(segment.value);

    return Option.fromNullishOr(entries.findLast((entry) => entry.uuid === uuid));
  },
);
