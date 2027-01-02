import type { DatabaseServices } from "@repo/database/core/query";
import type { MemberDatabase } from "@repo/database/core/scoped-db";
import type { HandedFile } from "@repo/database/models/attached-file-parts";
import type { StoredAttachment } from "@repo/database/models/attachment-body";
import {
  keepConversationPictures,
  type PictureToKeep,
  readConversationStoredFiles,
} from "@repo/database/models/conversation-pictures";
import {
  type DescriptionAttachmentKeep,
  keepDescriptionAttachment,
} from "@repo/database/models/description-attachments";
import type { TaskStoreFailure } from "@repo/database/models/task-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BOUNDS,
  agentAttachmentTypeOf,
} from "@repo/features/agent-wire";
import {
  CONVERSATION_PICTURE_BOUNDS,
  type ConversationMediaType,
  isPlayedType,
  type KeptPicture,
  PICTURE_OMISSION,
  type PictureOmission,
} from "@repo/features/conversation-picture-wire";
import type { DescriptionFile } from "@repo/features/description-attachment-wire";
import { isStillGif } from "@repo/features/gif-frames";
import {
  imageDimensions,
  PICTURE_TYPE,
  sniffImageType,
  sniffPictureType,
} from "@repo/features/image-signature";
import { type MeasuredMedia, measuredMedia, sniffMediaType } from "@repo/features/media-signature";
import type { RecordingMark } from "@repo/features/recording-wire";
import { sha256Hex } from "@repo/wire";
import { Effect, Option } from "effect";
import { FAN_OUT } from "../fan-out.js";
import {
  type AttachmentUploads,
  type LandedUpload,
  phoneCopyType,
  putAttachment,
  type ReservedUpload,
  withAttachmentUploads,
} from "./attachment-uploads.js";
import type { BlobStoreFailure } from "./blob-store.js";

export interface PictureBytes {
  readonly bytes: Uint8Array;
  readonly contentType: ConversationMediaType;
  readonly width: number;
  readonly height: number;
  readonly mp4Bytes?: Uint8Array | undefined;
  readonly marks?: readonly RecordingMark[] | undefined;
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

export function pictureToKeep(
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
      ...(picture.marks !== undefined && picture.marks.length > 0
        ? { marks: picture.marks }
        : undefined),
    }),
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
    Effect.flatMap(
      Effect.forEach(pictures, pictureToKeep, { concurrency: FAN_OUT.STORAGE }),
      (toKeep) => keepConversationPictures(target, toKeep),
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

interface OmittedPicture {
  readonly omitted: PictureOmission;
  readonly byteCount: number;
}

export type KeptPictureNote =
  | { readonly picture: { readonly [Key in keyof KeptPicture]: KeptPicture[Key] } }
  | OmittedPicture;

function measuredPicture(bytes: Uint8Array): PictureBytes | OmittedPicture {
  const byteCount = bytes.byteLength;

  if (byteCount > CONVERSATION_PICTURE_BOUNDS.MAX_IMAGE_BYTES) {
    return { omitted: PICTURE_OMISSION.TOO_LARGE, byteCount };
  }

  const contentType = sniffImageType(bytes);
  const dimensions = contentType === undefined ? undefined : imageDimensions(bytes, contentType);

  return contentType === undefined || dimensions === undefined
    ? { omitted: PICTURE_OMISSION.UNSUPPORTED, byteCount }
    : { bytes, contentType, ...dimensions };
}

export function keepPictureNotes(
  target: ConversationTarget,
  files: readonly Uint8Array[],
): Effect.Effect<
  readonly KeptPictureNote[],
  TaskStoreFailure | BlobStoreFailure,
  DatabaseServices
> {
  const measured = files.map(measuredPicture);
  const pictures = measured.filter((picture) => "bytes" in picture);

  const kept =
    pictures.length === 0
      ? Effect.succeed(Option.some<readonly KeptPicture[]>([]))
      : keepPictureBytes(target, pictures);

  return Effect.map(kept, (answered) => {
    const rows = Option.getOrElse(answered, (): readonly KeptPicture[] => []).values();

    return measured.map((picture): KeptPictureNote => {
      if ("omitted" in picture) return picture;
      const row = rows.next().value;

      return row === undefined
        ? { omitted: PICTURE_OMISSION.LIMIT, byteCount: picture.bytes.byteLength }
        : { picture: { ...row } };
    });
  });
}

export function keepPictureNote(
  target: ConversationTarget,
  bytes: Uint8Array,
): Effect.Effect<KeptPictureNote, TaskStoreFailure | BlobStoreFailure, DatabaseServices> {
  return Effect.map(
    keepPictureNotes(target, [bytes]),
    ([note]) => note ?? { omitted: PICTURE_OMISSION.LIMIT, byteCount: bytes.byteLength },
  );
}

export function keepDescriptionFileBytes(
  db: MemberDatabase,
  taskId: string,
  file: DescriptionFileBytes,
): Effect.Effect<DescriptionAttachmentKeep, TaskStoreFailure | BlobStoreFailure, DatabaseServices> {
  return withAttachmentUploads(
    Effect.flatMap(
      putAttachment(file.bytes, file.contentType, phoneOf(file.contentType, file.mp4Bytes)),
      (stored) => keepDescriptionAttachment(db, taskId, { contentType: file.contentType, stored }),
    ),
  );
}

export interface LandedFile {
  readonly name: string;
  readonly reserved: ReservedUpload;
  readonly landed: LandedUpload;
}

function landedMedia(sample: Uint8Array, byteCount: number): MeasuredMedia | undefined {
  const sniffed = sniffMediaType(sample);

  if (sniffed === undefined) return undefined;

  if (isPlayedType(sniffed)) {
    return measuredMedia(sample, sniffed) ?? { contentType: sniffed, width: 0, height: 0 };
  }

  if (byteCount > AGENT_BOUNDS.MAX_IMAGE_BYTES) return undefined;

  return measuredMedia(sample, sniffed);
}

function landedStillGif(name: string, landed: LandedUpload): HandedFile | undefined {
  if (
    landed.byteCount > AGENT_BOUNDS.MAX_IMAGE_BYTES ||
    landed.sample.byteLength !== landed.byteCount ||
    sniffPictureType(landed.sample) !== PICTURE_TYPE.GIF ||
    !isStillGif(landed.sample)
  ) {
    return undefined;
  }

  return {
    name,
    mediaType: AGENT_ATTACHMENT_TYPE.GIF,
    data: Buffer.from(landed.sample).toString("base64"),
  };
}

export function keepLandedMediaMany(
  target: ConversationTarget,
  files: readonly LandedFile[],
): Effect.Effect<readonly Option.Option<HandedFile>[], TaskStoreFailure, DatabaseServices> {
  const measured = files.map((file) => ({
    file,
    media: landedMedia(file.landed.sample, file.landed.byteCount),
  }));

  const toKeep = measured.flatMap(({ file: { reserved, landed }, media }): PictureToKeep[] =>
    media === undefined
      ? []
      : [
          {
            stored: { id: reserved.id, blobKey: reserved.blobKey, byteCount: landed.byteCount },
            sha256: landed.sha256,
            ...media,
          },
        ],
  );

  return Effect.gen(function* () {
    const kept =
      toKeep.length === 0
        ? []
        : Option.getOrElse(
            yield* keepConversationPictures(target, toKeep),
            (): readonly KeptPicture[] => [],
          );

    const stored =
      kept.length === 0
        ? new Map<string, StoredAttachment>()
        : yield* readConversationStoredFiles(
            target.conversationId,
            kept.map(({ id }) => id),
          );

    const rows = kept.values();

    return measured.map(({ file, media }): Option.Option<HandedFile> => {
      if (media === undefined) return Option.fromNullishOr(landedStillGif(file.name, file.landed));
      const row = rows.next().value;
      const body = row === undefined ? undefined : stored.get(row.id);

      if (row === undefined || body === undefined) return Option.none();
      const { id, width, height, mediaType } = row;

      return Option.some({
        name: file.name,
        mediaType: agentAttachmentTypeOf(mediaType),
        data: "",
        kept: { id, width, height },
        stored: body,
      });
    });
  });
}

export function keepLandedMedia(
  target: ConversationTarget,
  file: LandedFile,
): Effect.Effect<Option.Option<HandedFile>, TaskStoreFailure, DatabaseServices> {
  return Effect.map(keepLandedMediaMany(target, [file]), ([kept]) =>
    Option.flatten(Option.fromNullishOr(kept)),
  );
}
