import type { DatabaseServices } from "@repo/database/core/query";
import {
  keepConversationPictures,
  type PictureToKeep,
} from "@repo/database/models/conversation-pictures";
import {
  type DescriptionAttachmentKeep,
  keepDescriptionAttachment,
} from "@repo/database/models/description-attachments";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import {
  CONVERSATION_PICTURE_BOUNDS,
  type ConversationMediaType,
  type KeptPicture,
  PICTURE_OMISSION,
  type PictureOmission,
} from "@repo/features/conversation-picture-wire";
import type { DescriptionFile } from "@repo/features/description-attachment-wire";
import { imageDimensions, sniffImageType } from "@repo/features/image-signature";
import { sha256Hex } from "@repo/wire";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import {
  type AttachmentUploads,
  phoneCopyType,
  putAttachment,
  withAttachmentUploads,
} from "./attachment-uploads.js";
import type { BlobStoreFailure } from "./blob-store.js";

export interface PictureBytes {
  readonly bytes: Uint8Array;
  readonly contentType: ConversationMediaType;
  readonly width: number;
  readonly height: number;
  readonly mp4Bytes?: Uint8Array | undefined;
}

export type DescriptionFileBytes = DescriptionFile & {
  readonly mp4Bytes?: Uint8Array | undefined;
};

function phoneOf(contentType: string, mp4Bytes: Uint8Array | undefined) {
  const copyType = phoneCopyType(contentType);

  return mp4Bytes === undefined || copyType === undefined
    ? undefined
    : { bytes: mp4Bytes, contentType: copyType };
}

function pictureToKeep(
  picture: PictureBytes,
): Effect.Effect<PictureToKeep, BlobStoreFailure, AttachmentUploads> {
  return Effect.map(
    putAttachment(
      picture.bytes,
      picture.contentType,
      phoneOf(picture.contentType, picture.mp4Bytes),
    ),
    (stored) => ({
      stored,
      sha256: sha256Hex(picture.bytes),
      contentType: picture.contentType,
      width: picture.width,
      height: picture.height,
    }),
  );
}

export function keepStoredPictures(
  target: ConversationTarget,
  pictures: readonly PictureToKeep[],
): Effect.Effect<Option.Option<readonly KeptPicture[]>, TaskStoreFailure, DatabaseServices> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(keepConversationPictures(target, pictures)),
  );
}

export function keepPictureBytes(
  target: ConversationTarget,
  pictures: readonly PictureBytes[],
): Effect.Effect<
  Option.Option<readonly KeptPicture[]>,
  TaskStoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  return withAttachmentUploads(
    Effect.flatMap(Effect.forEach(pictures, pictureToKeep), (toKeep) =>
      keepStoredPictures(target, toKeep),
    ),
  );
}

export function keepPictureBytesOne(
  target: ConversationTarget,
  picture: PictureBytes,
): Effect.Effect<
  Option.Option<KeptPicture>,
  TaskStoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  return Effect.map(
    keepPictureBytes(target, [picture]),
    Option.flatMap(([one]) => Option.fromNullishOr(one)),
  );
}

export type KeptPictureNote =
  | { readonly picture: { readonly [Key in keyof KeptPicture]: KeptPicture[Key] } }
  | { readonly omitted: PictureOmission; readonly byteCount: number };

export function keepPictureNote(
  target: ConversationTarget,
  bytes: Uint8Array,
): Effect.Effect<KeptPictureNote, TaskStoreFailure | BlobStoreFailure, DatabaseServices> {
  const byteCount = bytes.byteLength;

  if (byteCount > CONVERSATION_PICTURE_BOUNDS.MAX_BYTES) {
    return Effect.succeed({ omitted: PICTURE_OMISSION.TOO_LARGE, byteCount });
  }

  const contentType = sniffImageType(bytes);
  const dimensions = contentType === undefined ? undefined : imageDimensions(bytes, contentType);

  if (contentType === undefined || dimensions === undefined) {
    return Effect.succeed({ omitted: PICTURE_OMISSION.UNSUPPORTED, byteCount });
  }

  return Effect.map(
    keepPictureBytesOne(target, { bytes, contentType, ...dimensions }),
    Option.match({
      onNone: (): KeptPictureNote => ({ omitted: PICTURE_OMISSION.LIMIT, byteCount }),
      onSome: (picture): KeptPictureNote => ({ picture: { ...picture } }),
    }),
  );
}

export function keepDescriptionFileBytes(
  userId: string,
  taskId: string,
  file: DescriptionFileBytes,
): Effect.Effect<DescriptionAttachmentKeep, TaskStoreFailure | BlobStoreFailure, DatabaseServices> {
  return withAttachmentUploads(
    Effect.flatMap(
      putAttachment(file.bytes, file.contentType, phoneOf(file.contentType, file.mp4Bytes)),
      (stored) =>
        keepDescriptionAttachment(userId, taskId, { contentType: file.contentType, stored }),
    ),
  );
}
