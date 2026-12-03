import {
  dropAttachmentBlobTombstones,
  readAttachmentBlobTombstones,
} from "@repo/database/models/attachment-blob-tombstones";
import { Array as Arr, Effect } from "effect";
import { ATTACHMENT_BLOB_PURGE } from "../maintenance/maintenance-bounds.js";
import { BLOB_STORE_FAILURE, BlobStore, type BlobStoreFailure } from "./blob-store.js";

const isUnconfigured = (failure: BlobStoreFailure) =>
  failure.reason === BLOB_STORE_FAILURE.UNCONFIGURED;

export const purgeAttachmentBlobs = /* @__PURE__ */ Effect.fn("storage/purgeAttachmentBlobs")(
  function* () {
    const store = yield* BlobStore;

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
      purged += batch.length;
    }

    return purged;
  },
);
