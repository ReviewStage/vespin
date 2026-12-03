import {
  ATTACHMENT_CLAIM,
  claimAttachmentBlobs,
  countInlineAttachments,
  type InlineAttachment,
  type InlineBody,
  readInlineAttachmentBytes,
  readInlineAttachments,
  tombstoneAttachmentBlobs,
  tombstoneAttachmentBlobsOfGoneRow,
} from "@repo/database/models/attachment-blob-backfill";
import { Data, Effect, Option } from "effect";
import { ATTACHMENT_BLOB_BACKFILL } from "../maintenance/maintenance-bounds.js";
import { ATTACHMENT_BLOB_VARIANT, attachmentBlobPath } from "./attachment-blob-paths.js";
import {
  BLOB_STORE_FAILURE,
  BlobStore,
  type BlobStoreFailure,
  type BlobStoreValues,
} from "./blob-store.js";

const ROW_MOVE = {
  MOVED: "moved",
  SKIPPED: "skipped",
  FAILED: "failed",
  UNCONFIGURED: "unconfigured",
} as const;

type RowMove = (typeof ROW_MOVE)[keyof typeof ROW_MOVE];

class AttachmentBackfillFailed extends Data.TaggedError("AttachmentBackfillFailed")<{
  readonly failed: number;
}> {}

function withinBudget(rows: readonly InlineAttachment[]): readonly InlineAttachment[] {
  const taken: InlineAttachment[] = [];
  let bytes = 0;

  for (const row of rows) {
    if (taken.length > 0 && bytes + row.byteCount > ATTACHMENT_BLOB_BACKFILL.BYTES_PER_SWEEP) break;
    taken.push(row);
    bytes += row.byteCount;
  }

  return taken;
}

const failedMove = (failure: BlobStoreFailure): RowMove =>
  failure.reason === BLOB_STORE_FAILURE.UNCONFIGURED ? ROW_MOVE.UNCONFIGURED : ROW_MOVE.FAILED;

const writeVerified = (store: BlobStoreValues, key: string, body: InlineBody) =>
  Effect.gen(function* () {
    yield* store.put(key, body.bytes, body.contentType);
    const held = yield* store.head(key);

    return Option.isSome(held) && held.value.size === body.bytes.byteLength;
  });

const moveRow = /* @__PURE__ */ Effect.fn("storage/moveAttachmentRow")(function* (id: string) {
  const store = yield* BlobStore;
  const read = yield* readInlineAttachmentBytes(id);

  if (Option.isNone(read)) return ROW_MOVE.SKIPPED;
  const { original, phone } = read.value;
  const blobKey = attachmentBlobPath(id, ATTACHMENT_BLOB_VARIANT.ORIGINAL);

  const phoneBlobKey =
    phone === null ? null : attachmentBlobPath(id, ATTACHMENT_BLOB_VARIANT.PHONE);

  yield* tombstoneAttachmentBlobs({ blobKey, phoneBlobKey });

  const written = yield* Effect.gen(function* () {
    const held = [yield* writeVerified(store, blobKey, original)];

    if (phone !== null && phoneBlobKey !== null) {
      held.push(yield* writeVerified(store, phoneBlobKey, phone));
    }

    return held.every(Boolean) ? (true as const) : ROW_MOVE.FAILED;
  }).pipe(Effect.catchTag("BlobStoreFailure", (failure) => Effect.succeed(failedMove(failure))));

  if (written !== true) {
    yield* tombstoneAttachmentBlobsOfGoneRow(id, { blobKey, phoneBlobKey });

    return written;
  }

  const claim = yield* claimAttachmentBlobs(id, { blobKey, phoneBlobKey });

  return claim === ATTACHMENT_CLAIM.MOVED ? ROW_MOVE.MOVED : ROW_MOVE.SKIPPED;
});

export const moveAttachmentsToBlob = /* @__PURE__ */ Effect.fn("storage/moveAttachmentsToBlob")(
  function* () {
    const batch = withinBudget(
      yield* readInlineAttachments(ATTACHMENT_BLOB_BACKFILL.ROWS_PER_SWEEP),
    );

    const [first, ...rest] = batch;

    if (first === undefined) return 0;
    const head = yield* moveRow(first.id);

    if (head === ROW_MOVE.UNCONFIGURED) return 0;

    const outcomes = [
      head,
      ...(yield* Effect.forEach(rest, (row) => moveRow(row.id), {
        concurrency: ATTACHMENT_BLOB_BACKFILL.ROWS_AT_ONCE,
      })),
    ];

    const moved = outcomes.filter((outcome) => outcome === ROW_MOVE.MOVED).length;
    const failed = outcomes.filter((outcome) => outcome === ROW_MOVE.FAILED).length;

    if (moved + failed > 0) {
      const left = yield* countInlineAttachments();

      yield* Effect.logInfo(
        `attachment backfill: ${moved} moved, ${failed} failed, ${left} left inline`,
      );
    }

    if (failed > 0) return yield* Effect.fail(new AttachmentBackfillFailed({ failed }));

    return moved;
  },
);
