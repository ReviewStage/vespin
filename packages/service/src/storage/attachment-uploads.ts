import type { DatabaseServices } from "@repo/database/core/query";
import {
  type AttachmentUpload,
  tombstoneUnwrittenUploads,
} from "@repo/database/models/attachment-blob-tombstones";
import type { StoredAttachment, StoredPhoneCopy } from "@repo/database/models/attachment-body";
import { AUDIO_TYPE } from "@repo/features/audio-signature";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import {
  MP4_TYPE,
  mp4IsSoundOnly,
  PHONE_VIDEO_BOUNDS,
  streamableMp4,
} from "@repo/features/video-signature";
import { Context, Effect, Option, Schedule } from "effect";
import { SqlClient } from "effect/sql";
import { ATTACHMENT_BLOB_VARIANT, attachmentBlobPath } from "./attachment-blob-paths.js";
import { BlobStore, type BlobStoreFailure, type PresignedUpload } from "./blob-store.js";

export const SANDBOX_UPLOAD_SECONDS = 120;

const UPLOAD_LANDING_SECONDS = 2 * SANDBOX_UPLOAD_SECONDS;

const SETTLE_RETRIES = 2;

export interface ReservedUpload {
  readonly id: string;
  readonly blobKey: string;
  readonly phoneBlobKey: string;
  readonly recordPhone: Effect.Effect<void>;
}

interface AttachmentUploadsValues {
  readonly record: (upload: AttachmentUpload) => Effect.Effect<void>;
}

export class AttachmentUploads extends Context.Service<
  AttachmentUploads,
  AttachmentUploadsValues
>()("AttachmentUploads") {}

export interface PhoneCopyBytes {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

export function phoneCopyType(contentType: string): string | undefined {
  if (contentType === CONVERSATION_MEDIA_TYPE.WEBM) return MP4_TYPE;

  return contentType === CONVERSATION_MEDIA_TYPE.OGG ? AUDIO_TYPE.M4A : undefined;
}

export const reserveAttachmentUpload: Effect.Effect<ReservedUpload, never, AttachmentUploads> =
  Effect.gen(function* () {
    const id = crypto.randomUUID();

    const blobKey = attachmentBlobPath(id);
    const phoneBlobKey = attachmentBlobPath(id, ATTACHMENT_BLOB_VARIANT.PHONE);
    const uploads = yield* AttachmentUploads;
    yield* uploads.record({ id, keys: [blobKey] });

    return { id, blobKey, phoneBlobKey, recordPhone: uploads.record({ id, keys: [phoneBlobKey] }) };
  });

export function putAttachment(
  bytes: Uint8Array,
  contentType: string,
  phone?: PhoneCopyBytes,
): Effect.Effect<StoredAttachment, BlobStoreFailure, AttachmentUploads> {
  return Effect.gen(function* () {
    const reserved = yield* reserveAttachmentUpload;
    const store = yield* BlobStore;
    yield* store.put(reserved.blobKey, bytes, contentType);

    if (phone === undefined) {
      return { id: reserved.id, blobKey: reserved.blobKey, byteCount: bytes.byteLength };
    }

    yield* reserved.recordPhone;
    yield* store.put(reserved.phoneBlobKey, phone.bytes, phone.contentType);

    return {
      id: reserved.id,
      blobKey: reserved.blobKey,
      byteCount: bytes.byteLength,
      phone: { blobKey: reserved.phoneBlobKey, byteCount: phone.bytes.byteLength },
    };
  });
}

export function readBackUpload(
  pathname: string,
  terms: { readonly contentType: string; readonly maxBytes: number },
): Effect.Effect<Option.Option<Uint8Array>, BlobStoreFailure> {
  return Effect.gen(function* () {
    const store = yield* BlobStore;
    const found = yield* store.head(pathname);

    if (
      Option.isNone(found) ||
      found.value.contentType !== terms.contentType ||
      found.value.size > terms.maxBytes
    ) {
      return Option.none();
    }

    const bytes = yield* store.get(pathname);

    return Option.filter(bytes, (read) => read.byteLength <= terms.maxBytes);
  });
}

function isPhoneCopy(copyType: string, bytes: Uint8Array): boolean {
  if (bytes.byteLength > PHONE_VIDEO_BOUNDS.MAX_BYTES) return false;

  return copyType === MP4_TYPE ? streamableMp4(bytes) : mp4IsSoundOnly(bytes);
}

export function storeSandboxPhoneCopy(
  copyType: string,
  reserved: ReservedUpload,
  made: (upload: PresignedUpload) => Effect.Effect<boolean, unknown>,
): Effect.Effect<StoredPhoneCopy | undefined, BlobStoreFailure> {
  return Effect.gen(function* () {
    const store = yield* BlobStore;
    const pathname = reserved.phoneBlobKey;
    yield* reserved.recordPhone;

    const presigned = yield* store.presignPut(pathname, {
      contentType: copyType,
      maxBytes: PHONE_VIDEO_BOUNDS.MAX_BYTES,
      validForSeconds: SANDBOX_UPLOAD_SECONDS,
    });

    const uploaded = yield* made(presigned).pipe(Effect.orElseSucceed(() => false));

    const landed = uploaded
      ? yield* readBackUpload(pathname, {
          contentType: copyType,
          maxBytes: PHONE_VIDEO_BOUNDS.MAX_BYTES,
        })
      : Option.none<Uint8Array>();

    if (Option.isSome(landed) && isPhoneCopy(copyType, landed.value)) {
      return { blobKey: pathname, byteCount: landed.value.byteLength };
    }

    yield* store.delete([pathname]);

    return undefined;
  });
}

function settle(
  uploads: readonly AttachmentUpload[],
): Effect.Effect<void, never, DatabaseServices> {
  return tombstoneUnwrittenUploads(uploads, UPLOAD_LANDING_SECONDS).pipe(
    Effect.retry(Schedule.recurs(SETTLE_RETRIES)),
    Effect.catch((failure) =>
      Effect.logError(`Attachment uploads left unsettled: ${failure._tag}`),
    ),
  );
}

const outsideTransaction: Effect.Effect<void, never, SqlClient.SqlClient> = Effect.gen(
  function* () {
    const client = yield* SqlClient.SqlClient;
    const open = yield* Effect.serviceOption(client.transactionService);

    if (Option.isSome(open)) {
      return yield* Effect.die(
        new Error("withAttachmentUploads: wrap the write's transaction, never run inside one."),
      );
    }
  },
);

export function withAttachmentUploads<A, E, R>(
  write: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, Exclude<R, AttachmentUploads> | DatabaseServices> {
  return Effect.gen(function* () {
    const standing = yield* Effect.serviceOption(AttachmentUploads);

    if (Option.isSome(standing)) {
      return yield* Effect.provideService(write, AttachmentUploads, standing.value);
    }

    yield* outsideTransaction;
    const made: AttachmentUpload[] = [];

    const uploads: AttachmentUploadsValues = {
      record: (upload) => Effect.sync(() => void made.push(upload)),
    };

    return yield* Effect.provideService(write, AttachmentUploads, uploads).pipe(
      Effect.ensuring(Effect.suspend(() => settle(made))),
    );
  });
}
