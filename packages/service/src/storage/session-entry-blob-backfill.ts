import {
  lastSessionEntryId,
  leaseSessionBlobBackfill,
  readInlineSessionEntry,
  readSessionBlobCandidates,
  readSessionBlobCandidatesAmong,
  rewriteSessionEntryBlobs,
  SESSION_BLOB_BACKFILL_PASS,
  type SessionBlobBackfillLease,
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

const HOLDING_MOVES: ReadonlySet<EntryMove> = new Set([ENTRY_MOVE.FAILED, ENTRY_MOVE.UNCONFIGURED]);

interface SweptBatch {
  readonly taken: readonly SessionBlobCandidate[];
  readonly outcomes: readonly EntryMove[];
}

function nextCursor(
  after: number,
  upTo: number,
  candidates: readonly SessionBlobCandidate[],
  { taken, outcomes }: SweptBatch,
): number {
  const heldAt = taken.findIndex((_, index) => {
    const outcome = outcomes[index];

    return outcome !== undefined && HOLDING_MOVES.has(outcome);
  });

  if (heldAt >= 0) return (taken[heldAt]?.id ?? after + 1) - 1;

  if (taken.length < candidates.length) return taken.at(-1)?.id ?? after;

  return upTo;
}

const idsWhere = ({ taken, outcomes }: SweptBatch, kept: (move: EntryMove) => boolean) =>
  taken.flatMap((candidate, index) => {
    const outcome = outcomes[index];

    return outcome !== undefined && kept(outcome) ? [candidate.id] : [];
  });

const countOf = (outcomes: readonly EntryMove[], move: EntryMove) =>
  outcomes.filter((outcome) => outcome === move).length;

const sweptBatch = /* @__PURE__ */ Effect.fn("storage/sweepSessionEntryBatch")(function* (
  candidates: readonly SessionBlobCandidate[],
) {
  const taken = withinBudget(candidates);
  const [first, ...rest] = taken;
  const head = first === undefined ? undefined : yield* moveEntry(first.id);

  if (head === ENTRY_MOVE.UNCONFIGURED) return Option.none<SweptBatch>();

  const outcomes = [
    ...(head === undefined ? [] : [head]),
    ...(yield* Effect.forEach(rest, (candidate) => moveEntry(candidate.id), {
      concurrency: SESSION_BLOB_BACKFILL.ENTRIES_AT_ONCE,
    })),
  ];

  return Option.some<SweptBatch>({ taken, outcomes });
});

const loggedBatch = (pass: number, batch: SweptBatch, at: string) =>
  Effect.gen(function* () {
    const moved = countOf(batch.outcomes, ENTRY_MOVE.MOVED);
    const changed = countOf(batch.outcomes, ENTRY_MOVE.CHANGED);
    const failed = countOf(batch.outcomes, ENTRY_MOVE.FAILED);

    yield* Effect.logInfo(
      `session entry backfill: pass ${pass}, ${moved} moved, ${changed} changed and passed, ${failed} failed, ${at}`,
    );

    if (failed > 0) return yield* Effect.fail(new SessionBlobBackfillFailed({ failed }));

    return moved;
  });

const walkRange = /* @__PURE__ */ Effect.fn("storage/walkSessionEntryRange")(function* (
  lease: SessionBlobBackfillLease,
  last: number,
) {
  const upTo = Math.min(lease.after + SESSION_BLOB_BACKFILL.IDS_PER_SWEEP, last);
  const candidates = yield* readSessionBlobCandidates(lease.after, upTo);
  const batch = yield* sweptBatch(candidates);

  if (Option.isNone(batch)) {
    yield* settleSessionBlobBackfill(lease, lease);

    return 0;
  }

  const next = nextCursor(lease.after, upTo, candidates, batch.value);

  yield* settleSessionBlobBackfill(lease, {
    after: next,
    pass: lease.pass,
    passed: [...lease.passed, ...idsWhere(batch.value, (move) => move === ENTRY_MOVE.CHANGED)],
  });

  return yield* loggedBatch(lease.pass, batch.value, `at ${next} of ${last}`);
});

const recheckPassed = /* @__PURE__ */ Effect.fn("storage/recheckPassedSessionEntries")(function* (
  lease: SessionBlobBackfillLease,
) {
  const candidates = yield* readSessionBlobCandidatesAmong(lease.passed);
  const batch = yield* sweptBatch(candidates);

  if (Option.isNone(batch)) {
    yield* settleSessionBlobBackfill(lease, lease);

    return 0;
  }

  const takenIds = new Set(batch.value.taken.map((candidate) => candidate.id));

  const passed = [
    ...idsWhere(batch.value, (move) => HOLDING_MOVES.has(move)),
    ...candidates.flatMap((candidate) => (takenIds.has(candidate.id) ? [] : [candidate.id])),
  ];

  const leftInline = idsWhere(batch.value, (move) => move === ENTRY_MOVE.CHANGED);

  yield* settleSessionBlobBackfill(lease, {
    after: lease.after,
    pass: passed.length === 0 ? SESSION_BLOB_BACKFILL_PASS.DONE : lease.pass,
    passed,
  });

  if (leftInline.length > 0) {
    yield* Effect.logWarning(
      `session entry backfill: changed again on the recheck, left inline: ${leftInline.join(", ")}`,
    );
  }

  return yield* loggedBatch(lease.pass, batch.value, `${passed.length} left to recheck`);
});

export const moveSessionEntriesToBlob = /* @__PURE__ */ Effect.fn(
  "storage/moveSessionEntriesToBlob",
)(function* () {
  const lease = yield* leaseSessionBlobBackfill(SESSION_BLOB_BACKFILL.LEASE_MS);

  if (Option.isNone(lease)) return 0;

  if (lease.value.pass === SESSION_BLOB_BACKFILL_PASS.DONE) {
    yield* settleSessionBlobBackfill(lease.value, lease.value);

    return 0;
  }

  if (lease.value.pass === SESSION_BLOB_BACKFILL_PASS.RECHECK)
    return yield* recheckPassed(lease.value);
  const last = yield* lastSessionEntryId();

  if (lease.value.after < last) return yield* walkRange(lease.value, last);

  yield* settleSessionBlobBackfill(lease.value, {
    after: lease.value.after,
    pass: SESSION_BLOB_BACKFILL_PASS.RECHECK,
    passed: lease.value.passed,
  });

  yield* Effect.logInfo(
    `session entry backfill: walk reached ${last}, ${lease.value.passed.length} passed to recheck`,
  );

  return 0;
});
