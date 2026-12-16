import { posix } from "node:path";
import type { StoredAttachment, StoredPhoneCopy } from "@repo/database/models/attachment-body";
import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import type { AUDIO_TYPE } from "@repo/features/audio-signature";
import { CONVERSATION_MEDIA_TYPE, isPlayedType } from "@repo/features/conversation-picture-wire";
import { SIGNATURE_BYTES } from "@repo/features/image-signature";
import { INBOX_BOUNDS, INBOX_FILE_TYPE, type InboxImageType } from "@repo/features/inbox-wire";
import {
  measuredMedia,
  type PostedFileType,
  sniffMediaType,
  sniffPostedFileType,
} from "@repo/features/media-signature";
import type { RecordingMark } from "@repo/features/recording-wire";
import { MAX_MEDIA_FILE_BYTES } from "@repo/features/video-signature";
import { sha256Hex } from "@repo/wire";
import { Effect, Option, Result } from "effect";
import { logStoreFailureAmong } from "../../http/store-failure.js";
import type { StoredInboxImage } from "../../inbox/inbox-store.js";
import {
  type AttachmentUploads,
  copiedUpload,
  type LandedUpload,
  phoneCopyType,
  type ReservedUpload,
  readLandedUpload,
  reserveAttachmentUpload,
  SANDBOX_UPLOAD_SECONDS,
  storeSandboxPhoneCopy,
} from "../../storage/attachment-uploads.js";
import { BlobStore, type BlobStoreFailure, logBlobStoreFailure } from "../../storage/blob-store.js";
import {
  PHONE_COPY,
  type PhoneCopyKind,
  type RenderedComparison,
} from "../machine/agent-machine.js";
import type { FileProbe, SandboxUpload } from "../machine/sandbox-upload.js";

interface InboxSandbox {
  readonly checkout: string;
  readonly readFile: (options: {
    readonly path: string;
  }) => PromiseLike<ReadableStream<Uint8Array> | null>;
  readonly phoneVideo?: (options: { readonly path: string }) => PromiseLike<Uint8Array | null>;
  readonly phoneAudio?: (options: { readonly path: string }) => PromiseLike<Uint8Array | null>;
  readonly burnedVideo?: (options: {
    readonly path: string;
    readonly marks: readonly RecordingMark[];
  }) => PromiseLike<Uint8Array | null>;
  readonly renderRecordingGif?: (options: {
    readonly bytes: Uint8Array;
    readonly extension: string;
    readonly marks: readonly RecordingMark[];
  }) => PromiseLike<Uint8Array | null>;
  readonly burnedComparisonVideo?: (options: {
    readonly beforePath: string;
    readonly afterPath: string;
    readonly beforeMarks: readonly RecordingMark[];
    readonly afterMarks: readonly RecordingMark[];
    readonly beforeLabel?: string | undefined;
    readonly afterLabel?: string | undefined;
  }) => PromiseLike<Uint8Array | null>;
  readonly renderComparison?: (options: {
    readonly beforeBytes: Uint8Array;
    readonly beforeExtension: string;
    readonly beforeMarks: readonly RecordingMark[];
    readonly afterBytes: Uint8Array;
    readonly afterExtension: string;
    readonly afterMarks: readonly RecordingMark[];
    readonly beforeLabel?: string | undefined;
    readonly afterLabel?: string | undefined;
  }) => PromiseLike<RenderedComparison | null>;
  readonly writeFile?: (file: {
    readonly name: string;
    readonly contents: Uint8Array;
  }) => PromiseLike<string>;
  readonly selfUpload?: SandboxSelfUpload | undefined;
}

export interface SandboxSelfUpload {
  readonly probe: (path: string, headBytes: number) => PromiseLike<FileProbe | null>;
  readonly upload: (path: string, upload: SandboxUpload) => PromiseLike<void>;
  readonly uploadPhoneCopy: (
    path: string,
    kind: PhoneCopyKind,
    upload: SandboxUpload,
  ) => PromiseLike<boolean>;
  readonly uploadBurnedVideo?: (
    path: string,
    marks: readonly RecordingMark[],
    upload: SandboxUpload,
  ) => PromiseLike<boolean>;
  readonly uploadBurnedComparisonVideo?: (
    options: {
      readonly beforePath: string;
      readonly afterPath: string;
      readonly beforeMarks: readonly RecordingMark[];
      readonly afterMarks: readonly RecordingMark[];
      readonly beforeLabel?: string | undefined;
      readonly afterLabel?: string | undefined;
    },
    upload: SandboxUpload,
  ) => PromiseLike<boolean>;
}

export type InboxSandboxDoor = () => Promise<InboxSandbox>;

export interface SandboxImageRefusals {
  readonly NO_FILE: string;
  readonly NOT_IMAGE: string;
  readonly TOO_LARGE: string;
  readonly UNREADABLE: string;
}

export interface SandboxImageTerms<Type extends string = InboxImageType> {
  readonly maxBytes: number;
  readonly maxBytesOf?: (type: Type) => number;
  readonly refusals: SandboxImageRefusals;
  readonly sniff: (head: Uint8Array) => Type | undefined;
}

interface SandboxImage<Type extends string> {
  readonly contentType: Type;
  readonly bytes: Uint8Array;
}

function joined(chunks: readonly Uint8Array[], length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  let at = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }

  return bytes;
}

export const STREAM_REFUSAL = {
  NOT_IMAGE: "not-image",
  TOO_LARGE: "too-large",
} as const;

type StreamRefusal = (typeof STREAM_REFUSAL)[keyof typeof STREAM_REFUSAL];

export const readImageStream = Effect.fnUntraced(function* <Type extends string>(
  stream: ReadableStream<Uint8Array>,
  maxBytes: number,
  sniff: (head: Uint8Array) => Type | undefined,
) {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  let contentType: Type | undefined;

  return yield* Effect.gen(function* () {
    while (true) {
      const next = yield* Effect.tryPromise(() => reader.read());

      if (next.done) break;
      chunks.push(next.value);
      length += next.value.byteLength;

      if (length > maxBytes) return Result.fail(STREAM_REFUSAL.TOO_LARGE);

      if (contentType === undefined && length >= SIGNATURE_BYTES) {
        contentType = sniff(joined(chunks, length).subarray(0, SIGNATURE_BYTES));

        if (contentType === undefined) return Result.fail(STREAM_REFUSAL.NOT_IMAGE);
      }
    }

    const bytes = joined(chunks, length);
    contentType ??= sniff(bytes);

    if (contentType === undefined) return Result.fail(STREAM_REFUSAL.NOT_IMAGE);
    const image: SandboxImage<Type> = { contentType, bytes };

    return Result.succeed(image);
  }).pipe(Effect.ensuring(Effect.promise(() => reader.cancel().catch(() => undefined))));
});

function refused(refusal: string, path: string): Result.Result<never, string> {
  return Result.fail(`${refusal} ${path}`);
}

function streamRefused<Type extends string>(
  refusal: StreamRefusal,
  refusals: SandboxImageRefusals,
  path: string,
): Result.Result<SandboxImage<Type>, string> {
  return refused(
    refusal === STREAM_REFUSAL.TOO_LARGE ? refusals.TOO_LARGE : refusals.NOT_IMAGE,
    path,
  );
}

function readSandboxImage<Type extends string>(
  door: InboxSandboxDoor,
  path: string,
  terms: SandboxImageTerms<Type>,
): Effect.Effect<Result.Result<SandboxImage<Type>, string>> {
  return Effect.gen(function* () {
    const sandbox = yield* Effect.tryPromise(() => door());
    const resolved = posix.resolve(sandbox.checkout, path);
    const stream = yield* Effect.tryPromise(() => sandbox.readFile({ path: resolved }));

    if (stream === null) return refused(terms.refusals.NO_FILE, path);
    const read = yield* readImageStream(stream, terms.maxBytes, terms.sniff);

    return Result.isFailure(read) ? streamRefused<Type>(read.failure, terms.refusals, path) : read;
  }).pipe(Effect.catch(() => Effect.succeed(refused(terms.refusals.UNREADABLE, path))));
}

function phoneCopyOfSandbox(
  door: InboxSandboxDoor,
  path: string,
  contentType: PostedFileType,
): Effect.Effect<Uint8Array | undefined> {
  const video = contentType === CONVERSATION_MEDIA_TYPE.WEBM;

  if (!video && contentType !== CONVERSATION_MEDIA_TYPE.OGG) return Effect.succeed(undefined);

  return Effect.tryPromise(async () => {
    const sandbox = await door();
    const made = video ? sandbox.phoneVideo : sandbox.phoneAudio;

    return (await made?.({ path: posix.resolve(sandbox.checkout, path) })) ?? undefined;
  }).pipe(Effect.catch(() => Effect.succeed(undefined)));
}

function postedBytesOf(type: PostedFileType): number {
  if (type === INBOX_FILE_TYPE.PDF) return AGENT_BOUNDS.MAX_PDF_BYTES;

  return isPlayedType(type) ? MAX_MEDIA_FILE_BYTES : INBOX_BOUNDS.MAX_IMAGE_BYTES;
}

export interface SandboxPostedFile<Type extends PostedFileType> {
  readonly contentType: Type;
  readonly landed: LandedUpload;
  readonly stored: StoredAttachment;
}

function settledType<Type extends PostedFileType>(
  contentType: Type,
  sample: Uint8Array,
): Type | typeof AUDIO_TYPE.M4A | undefined {
  if (contentType === INBOX_FILE_TYPE.PDF || !isPlayedType(contentType)) return contentType;

  return measuredMedia(sample, contentType)?.contentType;
}

export function retypedStored<Type extends string>(
  image: StoredSandboxImage<string>,
  contentType: Type,
): Effect.Effect<StoredSandboxImage<Type>, BlobStoreFailure, AttachmentUploads> {
  return Effect.gen(function* () {
    if (image.contentType === contentType) return { ...image, contentType };
    const reserved = yield* copiedUpload(image.stored.blobKey, contentType);
    const store = yield* BlobStore;
    yield* store
      .delete([image.stored.blobKey])
      .pipe(Effect.tapError(logBlobStoreFailure), Effect.ignore);

    return keptAs(contentType, image.landed, reserved);
  });
}

function storeSandboxPosted<Type extends PostedFileType>(
  door: InboxSandboxDoor,
  path: string,
  refusals: SandboxImageRefusals,
  sniff: (head: Uint8Array) => Type | undefined,
): Effect.Effect<
  Result.Result<SandboxPostedFile<Type | typeof AUDIO_TYPE.M4A>, string>,
  BlobStoreFailure,
  AttachmentUploads
> {
  const terms = { maxBytes: MAX_MEDIA_FILE_BYTES, maxBytesOf: postedBytesOf, refusals, sniff };

  return Effect.gen(function* () {
    const read = yield* storeSandboxImage(door, path, terms);

    if (Result.isFailure(read)) return Result.fail(read.failure);
    const file = read.success;

    if (file.landed.byteCount > postedBytesOf(file.contentType)) {
      return refused(refusals.TOO_LARGE, path);
    }

    const settled = settledType(file.contentType, file.landed.sample);

    if (settled === undefined) return refused(refusals.NOT_IMAGE, path);
    const kept = yield* retypedStored(file, settled);
    const phone = yield* storePhoneCopy(door, path, settled, kept.reserved);
    const stored = phone === undefined ? kept.stored : { ...kept.stored, phone };

    return Result.succeed({ contentType: settled, landed: kept.landed, stored });
  });
}

export function storeSandboxMedia(
  door: InboxSandboxDoor,
  path: string,
  refusals: SandboxImageRefusals,
): Effect.Effect<Result.Result<StoredInboxImage, string>, BlobStoreFailure, AttachmentUploads> {
  return storeSandboxPosted(door, path, refusals, sniffMediaType);
}

export function storeSandboxBodyFile(
  door: InboxSandboxDoor,
  path: string,
  refusals: SandboxImageRefusals,
): Effect.Effect<
  Result.Result<SandboxPostedFile<PostedFileType>, string>,
  BlobStoreFailure,
  AttachmentUploads
> {
  return storeSandboxPosted(door, path, refusals, sniffPostedFileType);
}

export interface StoredSandboxImage<Type extends string> {
  readonly contentType: Type;
  readonly landed: LandedUpload;
  readonly stored: StoredAttachment;
  readonly reserved: ReservedUpload;
}

function keptAs<Type extends string>(
  contentType: Type,
  landed: LandedUpload,
  reserved: ReservedUpload,
): StoredSandboxImage<Type> {
  return {
    contentType,
    landed,
    reserved,
    stored: { id: reserved.id, blobKey: reserved.blobKey, byteCount: landed.byteCount },
  };
}

function heldLanded(bytes: Uint8Array): LandedUpload {
  return { byteCount: bytes.byteLength, sha256: sha256Hex(bytes), sample: bytes };
}

function readAndPut<Type extends string>(
  door: InboxSandboxDoor,
  path: string,
  terms: SandboxImageTerms<Type>,
  wholeBytes?: number,
): Effect.Effect<
  Result.Result<StoredSandboxImage<Type>, string>,
  BlobStoreFailure,
  AttachmentUploads
> {
  return Effect.gen(function* () {
    const read = yield* readSandboxImage(door, path, terms);

    if (Result.isFailure(read)) return Result.fail(read.failure);

    if (wholeBytes !== undefined && read.success.bytes.byteLength !== wholeBytes) {
      return refused(terms.refusals.UNREADABLE, path);
    }

    return Result.succeed(yield* storeHeldMedia(read.success.bytes, read.success.contentType));
  });
}

export function storeHeldMedia<Type extends string>(
  bytes: Uint8Array,
  contentType: Type,
): Effect.Effect<StoredSandboxImage<Type>, BlobStoreFailure, AttachmentUploads> {
  return Effect.gen(function* () {
    const reserved = yield* reserveAttachmentUpload;
    const store = yield* BlobStore;
    yield* store.put(reserved.blobKey, bytes, contentType);

    return keptAs(contentType, heldLanded(bytes), reserved);
  });
}

function uploadedBySandbox<Type extends string>(
  door: InboxSandboxDoor,
  sandbox: InboxSandbox & { readonly selfUpload: SandboxSelfUpload },
  path: string,
  terms: SandboxImageTerms<Type>,
): Effect.Effect<
  Result.Result<StoredSandboxImage<Type>, string>,
  BlobStoreFailure,
  AttachmentUploads
> {
  return Effect.gen(function* () {
    const resolved = posix.resolve(sandbox.checkout, path);

    const probe = yield* Effect.tryPromise(() =>
      sandbox.selfUpload.probe(resolved, SIGNATURE_BYTES),
    ).pipe(Effect.option);

    if (Option.isNone(probe)) return refused(terms.refusals.UNREADABLE, path);

    if (probe.value === null) return refused(terms.refusals.NO_FILE, path);

    if (probe.value.size > terms.maxBytes) return refused(terms.refusals.TOO_LARGE, path);
    const contentType = terms.sniff(probe.value.head);

    if (contentType === undefined) return refused(terms.refusals.NOT_IMAGE, path);
    const maxBytes = terms.maxBytesOf?.(contentType) ?? terms.maxBytes;

    if (probe.value.size > maxBytes) return refused(terms.refusals.TOO_LARGE, path);
    const reserved = yield* reserveAttachmentUpload;
    const store = yield* BlobStore;

    const presigned = yield* store.presignPut(reserved.blobKey, {
      contentType,
      maxBytes,
      validForSeconds: SANDBOX_UPLOAD_SECONDS,
    });

    yield* Effect.tryPromise(() => sandbox.selfUpload.upload(resolved, presigned)).pipe(
      Effect.ignore,
    );

    const landed = yield* readLandedUpload(reserved.blobKey, { contentType, maxBytes });

    if (Option.isNone(landed)) {
      yield* Effect.logWarning(
        "A sandbox's upload did not land in the Blob store; the service put it.",
      );

      return yield* readAndPut(door, path, terms, probe.value.size);
    }

    if (terms.sniff(landed.value.sample.subarray(0, SIGNATURE_BYTES)) !== contentType) {
      return refused(terms.refusals.NOT_IMAGE, path);
    }

    return Result.succeed(keptAs(contentType, landed.value, reserved));
  });
}

export function storeSandboxImage<Type extends string>(
  door: InboxSandboxDoor,
  path: string,
  terms: SandboxImageTerms<Type>,
): Effect.Effect<
  Result.Result<StoredSandboxImage<Type>, string>,
  BlobStoreFailure,
  AttachmentUploads
> {
  return Effect.gen(function* () {
    const sandbox = yield* Effect.tryPromise(() => door()).pipe(Effect.option);

    if (Option.isNone(sandbox)) return refused(terms.refusals.UNREADABLE, path);
    const { selfUpload } = sandbox.value;

    return selfUpload === undefined
      ? yield* readAndPut(door, path, terms)
      : yield* uploadedBySandbox(door, { ...sandbox.value, selfUpload }, path, terms);
  });
}

export function storePhoneCopy(
  door: InboxSandboxDoor,
  path: string,
  contentType: PostedFileType,
  reserved: ReservedUpload,
): Effect.Effect<StoredPhoneCopy | undefined> {
  const copyType = phoneCopyType(contentType);

  if (copyType === undefined) return Effect.succeed(undefined);
  const kind = contentType === CONVERSATION_MEDIA_TYPE.WEBM ? PHONE_COPY.VIDEO : PHONE_COPY.AUDIO;

  return Effect.gen(function* () {
    const sandbox = yield* Effect.tryPromise(() => door());
    const { selfUpload } = sandbox;

    if (selfUpload !== undefined) {
      const resolved = posix.resolve(sandbox.checkout, path);

      return yield* storeSandboxPhoneCopy(copyType, reserved, (presigned) =>
        Effect.tryPromise(() => selfUpload.uploadPhoneCopy(resolved, kind, presigned)),
      );
    }

    const bytes = yield* phoneCopyOfSandbox(door, path, contentType);

    if (bytes === undefined) return undefined;
    const store = yield* BlobStore;
    yield* reserved.recordPhone;
    yield* store.put(reserved.phoneBlobKey, bytes, copyType);

    return { blobKey: reserved.phoneBlobKey, byteCount: bytes.byteLength };
  }).pipe(
    Effect.tapError(logStoreFailureAmong),
    Effect.orElseSucceed(() => undefined),
  );
}
