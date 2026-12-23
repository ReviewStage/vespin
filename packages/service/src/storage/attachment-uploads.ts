import { createHash } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  type AttachmentUpload,
  tombstoneUnwrittenUploads,
} from "@repo/database/models/attachment-blob-tombstones";
import type { StoredAttachment, StoredPhoneCopy } from "@repo/database/models/attachment-body";
import { AUDIO_TYPE } from "@repo/features/audio-signature";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import { mediaSampler } from "@repo/features/media-signature";
import {
  MAX_MEDIA_FILE_BYTES,
  MP4_TYPE,
  mp4IsSoundOnly,
  streamableMp4,
} from "@repo/features/video-signature";
import { Context, Effect, Option, Schedule } from "effect";
import { SqlClient } from "effect/sql";
import { ATTACHMENT_BLOB_VARIANT, attachmentBlobPath } from "./attachment-blob-paths.js";
import {
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
  type PresignedUpload,
} from "./blob-store.js";

export const SANDBOX_UPLOAD_SECONDS = 240;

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

export interface LandedUpload {
  readonly byteCount: number;
  readonly sha256: string;
  readonly sample: Uint8Array;
}

export interface PhoneCopyBytes {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}

export function phoneCopyType(contentType: string): string | undefined {
  if (contentType === CONVERSATION_MEDIA_TYPE.WEBM) return MP4_TYPE;

  return contentType === CONVERSATION_MEDIA_TYPE.OGG ? AUDIO_TYPE.M4A : undefined;
}

export function recordedUpload(
  id: string,
): Effect.Effect<ReservedUpload, never, AttachmentUploads> {
  return Effect.gen(function* () {
    const blobKey = attachmentBlobPath(id);
    const phoneBlobKey = attachmentBlobPath(id, ATTACHMENT_BLOB_VARIANT.PHONE);
    const uploads = yield* AttachmentUploads;
    yield* uploads.record({ id, keys: [blobKey] });

    return { id, blobKey, phoneBlobKey, recordPhone: uploads.record({ id, keys: [phoneBlobKey] }) };
  });
}

export const reserveAttachmentUpload: Effect.Effect<ReservedUpload, never, AttachmentUploads> =
  Effect.suspend(() => recordedUpload(crypto.randomUUID()));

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

async function readThrough(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maxBytes: number,
): Promise<LandedUpload | undefined> {
  const hash = createHash("sha256");
  const sampler = mediaSampler();
  let byteCount = 0;

  while (true) {
    const next = await reader.read();

    if (next.done) break;
    byteCount += next.value.byteLength;

    if (byteCount > maxBytes) return undefined;
    hash.update(next.value);
    sampler.take(next.value);
  }

  return { byteCount, sha256: hash.digest("hex"), sample: sampler.sample() };
}

function landedOf(
  pathname: string,
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
): Effect.Effect<Option.Option<LandedUpload>, BlobStoreFailure> {
  return Effect.acquireUseRelease(
    Effect.sync(() => stream.getReader()),
    (reader) =>
      Effect.tryPromise({
        try: async () => Option.fromNullishOr(await readThrough(reader, maxBytes)),
        catch: (cause) =>
          new BlobStoreFailure({
            operation: BLOB_STORE_OPERATION.GET,
            reason: BLOB_STORE_FAILURE.REQUEST,
            pathnames: [pathname],
            cause,
          }),
      }),
    (reader) => Effect.promise(() => reader.cancel().catch(() => undefined)),
  );
}

export function readLandedUpload(
  pathname: string,
  terms: { readonly contentType: string; readonly maxBytes: number },
): Effect.Effect<Option.Option<LandedUpload>, BlobStoreFailure> {
  return Effect.gen(function* () {
    const store = yield* BlobStore;
    const found = yield* store.stream(pathname);

    if (Option.isNone(found)) return Option.none();
    const { stream, size, contentType } = found.value;

    if (contentType !== terms.contentType || size > terms.maxBytes) {
      yield* Effect.promise(() => stream.cancel().catch(() => undefined));

      return Option.none();
    }

    return yield* landedOf(pathname, stream, terms.maxBytes);
  });
}

export interface StreamedBody {
  readonly stream: ReadableStream<Uint8Array>;
  readonly byteCount: number;
}

export function landStream(
  pathname: string,
  body: StreamedBody,
  terms: { readonly contentType: string; readonly maxBytes: number },
): Effect.Effect<Option.Option<LandedUpload>, BlobStoreFailure> {
  return Effect.gen(function* () {
    if (body.byteCount > terms.maxBytes) {
      yield* Effect.promise(() => body.stream.cancel().catch(() => undefined));

      return Option.none();
    }

    const hash = createHash("sha256");
    const sampler = mediaSampler();
    let byteCount = 0;

    const counted = body.stream.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform: (chunk, controller) => {
          byteCount += chunk.byteLength;

          if (byteCount > body.byteCount) {
            controller.error(new Error("landStream: the body ran past its stated size."));

            return;
          }

          hash.update(chunk);
          sampler.take(chunk);
          controller.enqueue(chunk);
        },
      }),
    );

    const store = yield* BlobStore;
    yield* store.putStream(pathname, counted, terms.contentType);

    if (byteCount !== body.byteCount) {
      yield* store.delete([pathname]);

      return Option.none();
    }

    return Option.some({ byteCount, sha256: hash.digest("hex"), sample: sampler.sample() });
  });
}

export function copiedUpload(
  blobKey: string,
  contentType: string,
): Effect.Effect<ReservedUpload, BlobStoreFailure, AttachmentUploads> {
  return Effect.gen(function* () {
    const reserved = yield* reserveAttachmentUpload;
    const store = yield* BlobStore;
    yield* store.copy(blobKey, reserved.blobKey, contentType);

    return reserved;
  });
}

export function copyAttachment(
  from: StoredAttachment,
  contentType: string,
): Effect.Effect<StoredAttachment, BlobStoreFailure, AttachmentUploads> {
  return Effect.gen(function* () {
    const reserved = yield* copiedUpload(from.blobKey, contentType);
    const stored = { id: reserved.id, blobKey: reserved.blobKey, byteCount: from.byteCount };
    const copyType = phoneCopyType(contentType);

    if (from.phone === undefined || copyType === undefined) return stored;
    const store = yield* BlobStore;
    yield* reserved.recordPhone;
    yield* store.copy(from.phone.blobKey, reserved.phoneBlobKey, copyType);

    return {
      ...stored,
      phone: { blobKey: reserved.phoneBlobKey, byteCount: from.phone.byteCount },
    };
  });
}

function isPhoneCopy(copyType: string, landed: LandedUpload): boolean {
  if (landed.byteCount > MAX_MEDIA_FILE_BYTES) return false;

  return copyType === MP4_TYPE ? streamableMp4(landed.sample) : mp4IsSoundOnly(landed.sample);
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
      maxBytes: MAX_MEDIA_FILE_BYTES,
      validForSeconds: SANDBOX_UPLOAD_SECONDS,
    });

    const uploaded = yield* made(presigned).pipe(Effect.orElseSucceed(() => false));

    const landed = uploaded
      ? yield* readLandedUpload(pathname, {
          contentType: copyType,
          maxBytes: MAX_MEDIA_FILE_BYTES,
        })
      : Option.none<LandedUpload>();

    if (Option.isSome(landed) && isPhoneCopy(copyType, landed.value)) {
      return { blobKey: pathname, byteCount: landed.value.byteCount };
    }

    yield* store.delete([pathname]);

    return undefined;
  });
}

export function settleUploads(
  uploads: readonly AttachmentUpload[],
  landingSeconds: number = UPLOAD_LANDING_SECONDS,
): Effect.Effect<void, never, DatabaseServices> {
  return tombstoneUnwrittenUploads(uploads, landingSeconds).pipe(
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
  landingSeconds: number = UPLOAD_LANDING_SECONDS,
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
      Effect.ensuring(Effect.suspend(() => settleUploads(made, landingSeconds))),
    );
  });
}
