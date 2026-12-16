import {
  ATTACHMENT_BLOB_PURGE_NUDGE,
  dropAttachmentBlobTombstones,
  oldestPurgeableTombstoneAt,
  readAttachmentBlobTombstones,
} from "@repo/database/models/attachment-blob-tombstones";
import {
  oldestUnnamedSessionBlobAt,
  releaseUnnamedSessionBlobs,
} from "@repo/database/models/claude-session-entries";
import { Array as Arr, Clock, Effect, Option } from "effect";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
  dueCheckMoved,
} from "../due-checks/due-check-handler.js";
import { type LateCatches, lateAmong } from "../maintenance/late-catch.js";
import { ATTACHMENT_BLOB_PURGE } from "../maintenance/maintenance-bounds.js";
import { BLOB_STORE_FAILURE, BlobStore, type BlobStoreFailure } from "./blob-store.js";

const isUnconfigured = (failure: BlobStoreFailure) =>
  failure.reason === BLOB_STORE_FAILURE.UNCONFIGURED;

export const purgeAttachmentBlobs = /* @__PURE__ */ Effect.fn("storage/purgeAttachmentBlobs")(
  function* (late?: LateCatches) {
    const store = yield* BlobStore;
    const now = yield* Clock.currentTimeMillis;
    yield* releaseUnnamedSessionBlobs(
      new Date(now - ATTACHMENT_BLOB_PURGE.UNNAMED_SESSION_BLOB_MS),
    );

    const tombstones = yield* readAttachmentBlobTombstones(
      ATTACHMENT_BLOB_PURGE.TOMBSTONES_PER_SWEEP,
    );

    let purged = 0;

    for (const batch of Arr.chunksOf(tombstones, ATTACHMENT_BLOB_PURGE.PATHNAMES_PER_DELETE)) {
      const deleted = yield* store.delete(batch.map((tombstone) => tombstone.key)).pipe(
        Effect.as(true),
        Effect.catchIf(isUnconfigured, () => Effect.succeed(false)),
      );

      if (!deleted) break;
      yield* dropAttachmentBlobTombstones(batch);
      late?.add(
        lateAmong(
          batch.map((tombstone) => Number(tombstone.version) / 1000),
          now,
        ),
      );
      purged += batch.length;
    }

    return purged;
  },
);

const purgedOnNudge = (dueAt: number) =>
  Effect.gen(function* () {
    const purged = yield* purgeAttachmentBlobs();

    if (purged >= ATTACHMENT_BLOB_PURGE.TOMBSTONES_PER_SWEEP) {
      return dueCheckMoved(Math.max(yield* Clock.currentTimeMillis, dueAt + 1));
    }

    return purged === 0 ? DUE_CHECK_SETTLED : DUE_CHECK_ACTED;
  });

export const attachmentBlobPurgeDueCheck: DueCheckHandler = {
  handle: (_id, dueAt) => purgedOnNudge(dueAt),
  overdue: (now, graceMs) =>
    Effect.zipWith(
      oldestPurgeableTombstoneAt(new Date(now - graceMs)),
      Effect.map(
        oldestUnnamedSessionBlobAt(
          new Date(now - graceMs - ATTACHMENT_BLOB_PURGE.UNNAMED_SESSION_BLOB_MS),
        ),
        Option.map(
          (heldAt) => new Date(heldAt.getTime() + ATTACHMENT_BLOB_PURGE.UNNAMED_SESSION_BLOB_MS),
        ),
      ),
      (tombstoned, held) =>
        Option.match(
          Option.orElse(tombstoned, () => held),
          {
            onNone: () => [],
            onSome: (at) => [{ id: ATTACHMENT_BLOB_PURGE_NUDGE.ID, dueAt: at.getTime() }],
          },
        ),
    ),
};
