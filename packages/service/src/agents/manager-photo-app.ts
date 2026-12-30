import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import {
  keepManagerPhotoBackground,
  type ManagerPhotoFile,
} from "@repo/database/models/agent-store";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { INBOX_IMAGE_TYPE } from "@repo/features/inbox-wire";
import { HTTP_METHOD } from "@repo/wire";
import {
  MANAGER_PHOTO_BOUNDS,
  MANAGER_PHOTO_REFUSAL,
  type ManagerPhotoRefusal,
  type managerPhotoAnswerSchema,
  managerPhotoRequestSchema,
  managerPhotoTypeSchema,
  managerPhotoUploadRequestSchema,
} from "@repo/wire/agents";
import { readEither } from "@repo/wire/effect";
import { Data, Effect, Layer, Option, Result, Schema, type Scope } from "effect";
import { HttpRouter, HttpServerRequest, type HttpServerResponse } from "effect/http";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedJsonResponse,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
  parseJsonBytes,
  photoRefused,
  readBodyBytesEffect,
  resolvedUserId,
  uuidOf,
} from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import {
  putAttachment,
  readBackUpload,
  withAttachmentUploads,
} from "../storage/attachment-uploads.js";
import { BlobStore, type BlobStoreFailure } from "../storage/blob-store.js";
import {
  CLIENT_UPLOAD_PURPOSE,
  type ClientUploadUnkeyed,
  claimedClientUpload,
  presignClientUpload,
} from "../storage/client-uploads.js";
import { type AccountResolving, reachedAgentById } from "./agent-reach.js";
import {
  type ManagerPhoto,
  type ManagerPhotoRefused,
  treatedManagerPhoto,
} from "./manager-photo.js";
import { MANAGER_PHOTO_FUNCTION } from "./manager-photo-function.js";

const MAX_BODY_BYTES = 16_384;

const HEIC_TYPE = /^image\/(hei[cf]|avif)/i;

const isPhotoType = Schema.is(managerPhotoTypeSchema);

class UploadNotKept extends Data.TaggedError("UploadNotKept") {}

type PhotoServices = DatabaseServices | HttpServerRequest.HttpServerRequest | Scope.Scope;

const posted = /* @__PURE__ */ Effect.fnUntraced(function* <S extends Schema.Top>(
  schema: S & Schema.ConstraintDecoder<unknown>,
): Effect.fn.Return<S["Type"], HostedRefusal, HttpServerRequest.HttpServerRequest> {
  const read = readEither(schema)(
    yield* parseJsonBytes(yield* readBodyBytesEffect(MAX_BODY_BYTES)),
  );

  if (Result.isFailure(read)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return read.success;
});

const reachedManager = /* @__PURE__ */ Effect.fnUntraced(function* (
  seams: AccountResolving,
): Effect.fn.Return<
  { readonly db: MemberDatabase; readonly agentId: string },
  HostedRefusal,
  PhotoServices
> {
  const incoming = yield* HttpServerRequest.HttpServerRequest;

  if (incoming.method !== HTTP_METHOD.POST) {
    return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
  }

  const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
  const id = yield* uuidOf(request, "id");
  const db = yield* memberDb(yield* resolvedUserId(seams, request));
  const { agent } = yield* reachedAgentById(db, id);

  if (agent.kind !== AGENT_KIND.MANAGER) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return { db, agentId: agent.id };
});

const answered = <A, R>(
  effect: Effect.Effect<
    A,
    StoreFailure | BlobStoreFailure | ClientUploadUnkeyed | ManagerPhotoRefused | UploadNotKept,
    R
  >,
): Effect.Effect<A, HostedRefusal, R> =>
  effect.pipe(
    Effect.map((value): Result.Result<A, HostedRefusal> => Result.succeed(value)),
    Effect.catchTags({
      ClientUploadUnkeyed: () =>
        Effect.as(
          Effect.logError("A photo upload needs the session secret to sign its owner."),
          Result.fail(HOSTED_REFUSAL.UNAVAILABLE),
        ),
      ManagerPhotoRefused: ({ refusal }) => Effect.succeed(Result.fail(photoRefused(refusal))),
      UploadNotKept: () => Effect.succeed(Result.fail(HOSTED_REFUSAL.UPLOAD_NOT_KEPT)),
    }),
    hostedStoreOrUnavailable,
    Effect.flatMap(Effect.fromResult),
  );

function declaredRefusal(mediaType: string, byteCount: number): ManagerPhotoRefusal | undefined {
  if (HEIC_TYPE.test(mediaType)) return MANAGER_PHOTO_REFUSAL.HEIC;

  if (!isPhotoType(mediaType)) return MANAGER_PHOTO_REFUSAL.TYPE;

  return byteCount > MANAGER_PHOTO_BOUNDS.MAX_BYTES ? MANAGER_PHOTO_REFUSAL.BYTES : undefined;
}

const uploadEndpoint = /* @__PURE__ */ Effect.fn("web/managerPhotoUpload")(function* (
  seams: AccountResolving,
): Effect.fn.Return<HttpServerResponse.HttpServerResponse, HostedRefusal, PhotoServices> {
  const { db } = yield* reachedManager(seams);
  const asked = yield* posted(managerPhotoUploadRequestSchema);
  const refusal = declaredRefusal(asked.mediaType, asked.byteCount);

  if (refusal !== undefined) return yield* Effect.fail(photoRefused(refusal));

  return hostedJsonResponse(
    HOSTED_HTTP_STATUS.OK,
    yield* answered(
      presignClientUpload(db.userId, { ...asked, purpose: CLIENT_UPLOAD_PURPOSE.MANAGER_PHOTO }),
    ),
  );
});

const storedPhoto = (bytes: Uint8Array, { width, height }: ManagerPhoto) =>
  Effect.map(
    putAttachment(bytes, INBOX_IMAGE_TYPE.WEBP),
    (stored): ManagerPhotoFile => ({ stored, width, height }),
  );

const keptPhoto = (
  db: MemberDatabase,
  agentId: string,
  asked: typeof managerPhotoRequestSchema.Type,
) =>
  withAttachmentUploads(
    Effect.gen(function* () {
      const claimed = yield* claimedClientUpload(db.userId, {
        ...asked,
        purpose: CLIENT_UPLOAD_PURPOSE.MANAGER_PHOTO,
      });

      if (Option.isNone(claimed)) return yield* new UploadNotKept();
      const { blobKey } = claimed.value;

      const bytes = yield* readBackUpload(blobKey, {
        contentType: asked.mediaType,
        maxBytes: MANAGER_PHOTO_BOUNDS.MAX_BYTES,
      });

      if (Option.isNone(bytes)) return yield* new UploadNotKept();
      const store = yield* BlobStore;
      const originalDroppedNowOrByPurge = Effect.ignore(store.delete([blobKey]));

      const photo = yield* treatedManagerPhoto(bytes.value).pipe(
        Effect.tapError(() => originalDroppedNowOrByPurge),
      );

      const kept = yield* keepManagerPhotoBackground({
        db,
        agentId,
        contentType: INBOX_IMAGE_TYPE.WEBP,
        dark: yield* storedPhoto(photo.dark, photo),
        light: yield* storedPhoto(photo.light, photo),
      });

      yield* originalDroppedNowOrByPurge;

      return kept;
    }),
  );

const photoEndpoint = /* @__PURE__ */ Effect.fn("web/managerPhoto")(function* (
  seams: AccountResolving,
): Effect.fn.Return<HttpServerResponse.HttpServerResponse, HostedRefusal, PhotoServices> {
  const { db, agentId } = yield* reachedManager(seams);
  const asked = yield* posted(managerPhotoRequestSchema);
  const kept = yield* answered(keptPhoto(db, agentId, asked));

  if (Option.isNone(kept)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const answer: typeof managerPhotoAnswerSchema.Type = { background: kept.value };

  return hostedJsonResponse(HOSTED_HTTP_STATUS.OK, answer);
});

export function managerPhotoApp(seams: AccountResolving): WebRoutes<DatabaseServices> {
  return Layer.mergeAll(
    HttpRouter.add(
      ANY_METHOD,
      MANAGER_PHOTO_FUNCTION.UPLOAD_PATH,
      hostedRefusing(uploadEndpoint(seams)),
    ),
    HttpRouter.add(
      ANY_METHOD,
      MANAGER_PHOTO_FUNCTION.PHOTO_PATH,
      hostedRefusing(photoEndpoint(seams)),
    ),
    hostedNotFoundRoute,
  );
}
