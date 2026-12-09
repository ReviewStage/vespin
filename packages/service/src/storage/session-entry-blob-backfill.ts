import {
  lastSessionEntryId,
  leaseSessionBlobBackfill,
  readInlineSessionEntry,
  readSessionBlobCandidates,
  rewriteSessionEntryBlobs,
  type SessionBlobCandidate,
  settleSessionBlobBackfill,
} from "@repo/database/models/claude-session-blob-backfill";
import { Data, Effect, Option } from "effect";
import { SESSION_BLOB_BACKFILL } from "../maintenance/maintenance-bounds.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
} from "./blob-store.js";
import { keptSessionBlobs, storedOutEntries } from "./session-entry-blobs.js";

const ENTRY_MOVE = {
  MOVED: "moved",
  SKIPPED: "skipped",
  FAILED: "failed",
  CHANGED: "changed",
  UNCONFIGURED: "unconfigured",
} as const;

type EntryMove = (typeof ENTRY_MOVE)[keyof typeof ENTRY_MOVE];

class SessionBlobBackfillFailed extends Data.TaggedError("SessionBlobBackfillFailed")<{
  readonly failed: number;
}> {}

function withinBudget(
  candidates: readonly SessionBlobCandidate[],
): readonly SessionBlobCandidate[] {
  const taken: SessionBlobCandidate[] = [];
  let bytes = 0;

  for (const candidate of candidates) {
    if (taken.length > 0 && bytes + candidate.storedBytes > SESSION_BLOB_BACKFILL.BYTES_PER_SWEEP) {
      break;
    }

    taken.push(candidate);
    bytes += candidate.storedBytes;
  }

  return taken;
}

const failedMove = (failure: BlobStoreFailure): EntryMove =>
  failure.reason === BLOB_STORE_FAILURE.UNCONFIGURED ? ENTRY_MOVE.UNCONFIGURED : ENTRY_MOVE.FAILED;

const readBack = (objects: ReadonlyMap<string, string>) =>
  Effect.forEach(
    objects,
    ([key, text]) =>
      Effect.flatMap(
        Effect.flatMap(BlobStore, (store) => store.head(key)),
        (found) =>
          Option.isSome(found) && found.value.size === Buffer.byteLength(text, "utf8")
            ? Effect.void
            : Effect.fail(
                new BlobStoreFailure({
                  operation: BLOB_STORE_OPERATION.HEAD,
                  reason: BLOB_STORE_FAILURE.REQUEST,
                  pathnames: [key],
                }),
              ),
      ),
    { discard: true },
  );

const moveEntry = /* @__PURE__ */ Effect.fn("storage/moveSessionEntryBlobs")(function* (
  id: number,
) {
  const read = yield* readInlineSessionEntry(id);

  if (Option.isNone(read)) return ENTRY_MOVE.SKIPPED;
  const { writes, objects } = storedOutEntries([read.value.entry]);
  const [write] = writes;

  if (objects.size === 0 || write === undefined) return ENTRY_MOVE.SKIPPED;

  const written = yield* Effect.andThen(keptSessionBlobs(objects), readBack(objects)).pipe(
    Effect.as(true as const),
    Effect.catchTag("BlobStoreFailure", (failure) => Effect.succeed(failedMove(failure))),
  );

  if (written !== true) return written;

  return (yield* rewriteSessionEntryBlobs(id, read.value.version, write))
    ? ENTRY_MOVE.MOVED
    : ENTRY_MOVE.CHANGED;
});

function nextCursor(
  after: number,
  candidates: readonly SessionBlobCandidate[],
  taken: readonly SessionBlobCandidate[],
  outcomes: readonly EntryMove[],
): number {
  const failedAt = taken.findIndex(
    (_, index) => outcomes[index] === ENTRY_MOVE.FAILED || outcomes[index] === ENTRY_MOVE.CHANGED,
  );

  if (failedAt >= 0) return (taken[failedAt]?.id ?? after + 1) - 1;

  if (taken.length < candidates.length) return taken.at(-1)?.id ?? after;

  return after + SESSION_BLOB_BACKFILL.IDS_PER_SWEEP;
}

export const moveSessionEntriesToBlob = /* @__PURE__ */ Effect.fn(
  "storage/moveSessionEntriesToBlob",
)(function* () {
  const lease = yield* leaseSessionBlobBackfill(SESSION_BLOB_BACKFILL.LEASE_MS);

  if (Option.isNone(lease)) return 0;
  const after = lease.value;
  const last = yield* lastSessionEntryId();

  if (after >= last) {
    yield* settleSessionBlobBackfill(after);

    return 0;
  }

  const candidates = yield* readSessionBlobCandidates(
    after,
    after + SESSION_BLOB_BACKFILL.IDS_PER_SWEEP,
  );

  const taken = withinBudget(candidates);
  const [first, ...rest] = taken;
  const head = first === undefined ? undefined : yield* moveEntry(first.id);

  if (head === ENTRY_MOVE.UNCONFIGURED) {
    yield* settleSessionBlobBackfill(after);

    return 0;
  }

  const outcomes = [
    ...(head === undefined ? [] : [head]),
    ...(yield* Effect.forEach(rest, (candidate) => moveEntry(candidate.id), {
      concurrency: SESSION_BLOB_BACKFILL.ENTRIES_AT_ONCE,
    })),
  ];

  const next = nextCursor(after, candidates, taken, outcomes);
  yield* settleSessionBlobBackfill(next);
  const moved = outcomes.filter((outcome) => outcome === ENTRY_MOVE.MOVED).length;
  const failed = outcomes.filter((outcome) => outcome === ENTRY_MOVE.FAILED).length;

  yield* Effect.logInfo(
    `session entry backfill: ${moved} moved, ${failed} failed, at ${Math.min(next, last)} of ${last}`,
  );

  if (failed > 0) return yield* Effect.fail(new SessionBlobBackfillFailed({ failed }));

  return moved;
});
