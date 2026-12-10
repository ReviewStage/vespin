import type { DatabaseServices } from "@repo/database/core/query";
import type {
  AttachmentUploadAnswer,
  AttachmentUploadRequest,
  UploadedAttachment,
} from "@repo/features/agent-wire";
import { MAX_MEDIA_FILE_BYTES } from "@repo/features/video-signature";
import { Clock, Config, Data, Effect, Option, type Redacted, Schema } from "effect";
import { AUTH_SECRET_ENVIRONMENT } from "../auth/auth-deployment.js";
import { signToken, verifyToken } from "../auth/signed-token.js";
import {
  type AttachmentUploads,
  type LandedUpload,
  type ReservedUpload,
  readLandedUpload,
  recordedUpload,
  reserveAttachmentUpload,
  withAttachmentUploads,
} from "./attachment-uploads.js";
import { BlobStore, type BlobStoreFailure } from "./blob-store.js";

const CLIENT_UPLOAD_PURPOSE = "client-attachment-upload-v1";

export const CLIENT_UPLOAD_SECONDS = 30 * 60;

export const CLIENT_UPLOAD_LANDING_SECONDS = 24 * 60 * 60;

const ClientUploadClaimsJson = Schema.fromJsonString(
  Schema.Struct({
    userId: Schema.String,
    id: Schema.String,
    mediaType: Schema.String,
    until: Schema.Number,
  }),
);

export class ClientUploadUnkeyed extends Data.TaggedError("ClientUploadUnkeyed")<{}> {}

export interface LandedClientUpload {
  readonly reserved: ReservedUpload;
  readonly landed: LandedUpload;
}

const uploadKey: Effect.Effect<Redacted.Redacted, ClientUploadUnkeyed> = Config.Redacted(
  AUTH_SECRET_ENVIRONMENT.SESSION_SECRET,
).pipe(Effect.mapError(() => new ClientUploadUnkeyed()));

export function presignClientUpload(
  userId: string,
  request: AttachmentUploadRequest,
): Effect.Effect<AttachmentUploadAnswer, BlobStoreFailure | ClientUploadUnkeyed, DatabaseServices> {
  return Effect.gen(function* () {
    const key = yield* uploadKey;
    const now = yield* Clock.currentTimeMillis;
    const until = now + CLIENT_UPLOAD_LANDING_SECONDS * 1_000;

    return yield* withAttachmentUploads(
      Effect.gen(function* () {
        const reserved = yield* reserveAttachmentUpload;
        const store = yield* BlobStore;

        const presigned = yield* store.presignPut(reserved.blobKey, {
          contentType: request.mediaType,
          maxBytes: request.byteCount,
          validForSeconds: CLIENT_UPLOAD_SECONDS,
        });

        const claims = JSON.stringify({
          userId,
          id: reserved.id,
          mediaType: request.mediaType,
          until,
        });

        return {
          upload: signToken(key, CLIENT_UPLOAD_PURPOSE, claims),
          url: presigned.url,
          headers: presigned.headers,
        };
      }),
      CLIENT_UPLOAD_LANDING_SECONDS,
    );
  });
}

export function landedClientUpload(
  userId: string,
  file: UploadedAttachment,
): Effect.Effect<
  Option.Option<LandedClientUpload>,
  BlobStoreFailure | ClientUploadUnkeyed,
  AttachmentUploads
> {
  return Effect.gen(function* () {
    const key = yield* uploadKey;
    const now = yield* Clock.currentTimeMillis;
    const signed = verifyToken(key, CLIENT_UPLOAD_PURPOSE, file.upload);

    const claims = Option.filter(
      Schema.decodeUnknownOption(ClientUploadClaimsJson)(signed),
      (read) => read.userId === userId && read.mediaType === file.mediaType && now < read.until,
    );

    if (Option.isNone(claims)) return Option.none();
    const reserved = yield* recordedUpload(claims.value.id);

    const landed = yield* readLandedUpload(reserved.blobKey, {
      contentType: file.mediaType,
      maxBytes: MAX_MEDIA_FILE_BYTES,
    });

    return Option.map(landed, (read) => ({ reserved, landed: read }));
  });
}
