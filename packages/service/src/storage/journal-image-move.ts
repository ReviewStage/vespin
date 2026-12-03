import { randomUUID } from "node:crypto";
import {
  claimJournalImageMoves,
  dropJournalImageMove,
  failJournalImageMove,
  type HeldJournalPicture,
  type JournalImagePart,
  type JournalImageRewrite,
  type JournalImageRow,
  readJournalImageRow,
  readKeptJournalPictures,
  recordJournalImageUpload,
  releaseJournalImageMove,
  type StoredJournalPicture,
  settleJournalImageRow,
  tombstoneJournalImageUploads,
} from "@repo/database/models/journal-image-moves";
import {
  JOURNAL_IMAGE_MOVE_FAILURE,
  type JournalImageMoveFailure,
} from "@repo/database/schemas/journal-image-move";
import { CONVERSATION_PICTURE_BOUNDS } from "@repo/features/conversation-picture-wire";
import { imageDimensions, sniffImageType } from "@repo/features/image-signature";
import type { InboxImageType } from "@repo/features/inbox-wire";
import { sha256Hex } from "@repo/wire";
import { Data, Effect, Option } from "effect";
import { logStoreFailure } from "../http/store-failure.js";
import { JOURNAL_IMAGE_MOVE } from "../maintenance/maintenance-bounds.js";
import { attachmentBlobPath } from "./attachment-blob-paths.js";
import { BLOB_STORE_FAILURE, BlobStore, BlobStoreFailure } from "./blob-store.js";

interface DecodedImage {
  readonly bytes: Uint8Array;
  readonly sha256: string;
  readonly contentType: InboxImageType;
  readonly width: number;
  readonly height: number;
}

export class JournalImageReadBackMismatch extends Data.TaggedError("JournalImageReadBackMismatch")<{
  readonly messageId: string;
}> {}

const isUnconfigured = (failure: unknown): failure is BlobStoreFailure =>
  failure instanceof BlobStoreFailure && failure.reason === BLOB_STORE_FAILURE.UNCONFIGURED;

interface RefusedImage {
  readonly refused: JournalImageMoveFailure;
}

const isRefused = (decoded: DecodedImage | RefusedImage): decoded is RefusedImage =>
  "refused" in decoded;

function decodedImageOf(image: JournalImagePart): DecodedImage | RefusedImage {
  const { url } = image.part;
  const comma = url.indexOf(",");

  if (!url.startsWith("data:") || !url.slice(0, comma).endsWith(";base64")) {
    return { refused: JOURNAL_IMAGE_MOVE_FAILURE.UNSUPPORTED };
  }

  const bytes = new Uint8Array(Buffer.from(url.slice(comma + 1), "base64"));

  if (bytes.byteLength > CONVERSATION_PICTURE_BOUNDS.MAX_BYTES) {
    return { refused: JOURNAL_IMAGE_MOVE_FAILURE.TOO_LARGE };
  }

  const contentType = sniffImageType(bytes);
  const dimensions = contentType === undefined ? undefined : imageDimensions(bytes, contentType);

  if (contentType === undefined || dimensions === undefined) {
    return { refused: JOURNAL_IMAGE_MOVE_FAILURE.UNSUPPORTED };
  }

  return { bytes, sha256: sha256Hex(bytes), contentType, ...dimensions };
}

const storeImages = (row: JournalImageRow, decoded: readonly DecodedImage[]) =>
  Effect.gen(function* () {
    const store = yield* BlobStore;
    const distinct = new Map(decoded.map((image) => [image.sha256, image]));
    const held = yield* readKeptJournalPictures(row.conversationId, [...distinct.keys()]);
    const pictures = new Map<string, HeldJournalPicture | StoredJournalPicture>();

    for (const [sha256, image] of distinct) {
      const heldId = held.get(sha256);

      if (heldId !== undefined) {
        pictures.set(sha256, { id: heldId });
        continue;
      }

      const id = randomUUID();
      const blobKey = attachmentBlobPath(id);

      yield* recordJournalImageUpload(row.messageId, { id, keys: [blobKey] });
      yield* store.put(blobKey, image.bytes, image.contentType);
      const readBack = yield* store.get(blobKey);

      if (Option.isNone(readBack) || sha256Hex(readBack.value) !== sha256) {
        return yield* new JournalImageReadBackMismatch({ messageId: row.messageId });
      }

      pictures.set(sha256, {
        id,
        blobKey,
        sha256,
        contentType: image.contentType,
        width: image.width,
        height: image.height,
        byteCount: image.bytes.byteLength,
      });
    }

    return pictures;
  });

const moveRow = (messageId: string) =>
  Effect.gen(function* () {
    yield* tombstoneJournalImageUploads(messageId);
    const found = yield* readJournalImageRow(messageId);

    if (Option.isNone(found) || found.value.images.length === 0) {
      yield* dropJournalImageMove(messageId);

      return 0;
    }

    const row = found.value;
    const images: { image: JournalImagePart; decoded: DecodedImage }[] = [];

    for (const image of row.images) {
      const decoded = decodedImageOf(image);

      if (isRefused(decoded)) {
        yield* failJournalImageMove(messageId, decoded.refused);
        yield* Effect.logWarning(`a journal row's image cannot be kept: ${decoded.refused}`);

        return 0;
      }

      images.push({ image, decoded });
    }

    const pictures = yield* storeImages(
      row,
      images.map((one) => one.decoded),
    );

    const rewrites = images.flatMap(({ image, decoded: one }): JournalImageRewrite[] => {
      const picture = pictures.get(one.sha256);

      return picture === undefined ? [] : [{ ...image, picture }];
    });

    const settlement = yield* settleJournalImageRow(row, rewrites);

    return settlement.rewritten;
  }).pipe(
    Effect.ensuring(
      releaseJournalImageMove(messageId).pipe(Effect.tapError(logStoreFailure), Effect.ignore),
    ),
  );

export const moveJournalImages = /* @__PURE__ */ Effect.fn("storage/moveJournalImages")(
  function* () {
    const queued = yield* claimJournalImageMoves(
      JOURNAL_IMAGE_MOVE.ROWS_PER_SWEEP,
      JOURNAL_IMAGE_MOVE.CLAIM_MILLIS,
    );

    let rewritten = 0;

    for (const messageId of queued) {
      const moved = yield* moveRow(messageId).pipe(
        Effect.map(Option.some),
        Effect.catchIf(isUnconfigured, () => Effect.succeed(Option.none<number>())),
      );

      if (Option.isNone(moved)) break;
      rewritten += moved.value;
    }

    return rewritten;
  },
);
