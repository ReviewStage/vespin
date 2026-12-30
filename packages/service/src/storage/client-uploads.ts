import type { DatabaseServices } from "@repo/database/core/query";
import {
  type AttachmentUploadAnswer,
  type UploadedAttachment,
  uploadedMaxBytes,
} from "@repo/features/agent-wire";
import { Clock, Config, Data, Effect, Option, type Redacted, Schema } from "effect";
import { AUTH_SECRET_ENVIRONMENT } from "../auth/auth-deployment.js";
import { signToken, verifiedClaims } from "../auth/signed-token.js";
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

export const CLIENT_UPLOAD_PURPOSE = {
  ATTACHMENT: "client-attachment-upload-v1",
  MANAGER_PHOTO: "client-manager-photo-upload-v1",
} as const;

type ClientUploadPurpose = (typeof CLIENT_UPLOAD_PURPOSE)[keyof typeof CLIENT_UPLOAD_PURPOSE];

const CLIENT_UPLOAD_SECONDS = 30 * 60;

export const CLIENT_UPLOAD_LANDING_SECONDS = 24 * 60 * 60;

const ClientUploadClaimsJson = Schema.fromJsonString(
  Schema.Struct({
    userId: Schema.String,
    id: Schema.String,
    mediaType: Schema.String,
    until: Schema.Number,
  }),
);

export class ClientUploadUnkeyed extends Data.TaggedError("ClientUploadUnkeyed") {}

export interface ClientUploadRequest {
  readonly purpose: ClientUploadPurpose;
  readonly mediaType: string;
  readonly byteCount: number;
}

export interface LandedClientUpload {
  readonly reserved: ReservedUpload;
  readonly landed: LandedUpload;
}

const uploadKey: Effect.Effect<Redacted.Redacted, ClientUploadUnkeyed> = Config.Redacted(
  AUTH_SECRET_ENVIRONMENT.SESSION_SECRET,
).pipe(Effect.mapError(() => new ClientUploadUnkeyed()));

export function presignClientUpload(
  userId: string,
  request: ClientUploadRequest,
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
          upload: signToken(key, request.purpose, claims),
          url: presigned.url,
          headers: presigned.headers,
        };
      }),
      CLIENT_UPLOAD_LANDING_SECONDS,
    );
  });
}

export function claimedClientUpload(
  userId: string,
  file: {
    readonly purpose: ClientUploadPurpose;
    readonly upload: string;
    readonly mediaType: string;
  },
): Effect.Effect<Option.Option<ReservedUpload>, ClientUploadUnkeyed, AttachmentUploads> {
  return Effect.gen(function* () {
    const key = yield* uploadKey;
    const now = yield* Clock.currentTimeMillis;

    const claims = Option.filter(
      verifiedClaims(key, file.purpose, ClientUploadClaimsJson, file.upload),
      (read) => read.userId === userId && read.mediaType === file.mediaType && now < read.until,
    );

    return Option.isNone(claims)
      ? Option.none()
      : Option.some(yield* recordedUpload(claims.value.id));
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
    const claimed = yield* claimedClientUpload(userId, {
      purpose: CLIENT_UPLOAD_PURPOSE.ATTACHMENT,
      upload: file.upload,
      mediaType: file.mediaType,
    });

    if (Option.isNone(claimed)) return Option.none();
    const reserved = claimed.value;

    const landed = yield* readLandedUpload(reserved.blobKey, {
      contentType: file.mediaType,
      maxBytes: uploadedMaxBytes(file.mediaType),
    });

    return Option.map(landed, (read) => ({ reserved, landed: read }));
  });
}
