import { ATTACHMENT_BODY, type AttachmentBody } from "@repo/database/models/attachment-body";
import { pictureMediaTypeSchema } from "@repo/features/picture-wire";
import { Effect, Option, Schema } from "effect";
import { HttpServerResponse } from "effect/http";
import { BlobStore, logBlobStoreFailure } from "../storage/blob-store.js";
import { HOSTED_HTTP_STATUS } from "./http.js";
import { HOSTED_REFUSAL, type HostedRefusal, servedBytesHeaders } from "./http-effect.js";

const ATTACHMENT_REDIRECT_SECONDS = 5 * 60;

const FETCH_MODE_HEADER = "sec-fetch-mode";

const REDIRECT_HEADERS = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
} as const;

const isPlayedOrDrawn = Schema.is(pictureMediaTypeSchema);

function redirectsTo(request: Request, contentType: string): boolean {
  return isPlayedOrDrawn(contentType) && !request.headers.has(FETCH_MODE_HEADER);
}

function redirected(
  blobKey: string,
): Effect.Effect<HttpServerResponse.HttpServerResponse, HostedRefusal> {
  return Effect.gen(function* () {
    const store = yield* BlobStore;
    const url = yield* store.presignGet(blobKey, { validForSeconds: ATTACHMENT_REDIRECT_SECONDS });

    return HttpServerResponse.redirect(url, {
      status: HOSTED_HTTP_STATUS.FOUND,
      headers: REDIRECT_HEADERS,
    });
  }).pipe(
    Effect.tapError(logBlobStoreFailure),
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );
}

function piped(
  blobKey: string,
  contentType: string,
): Effect.Effect<HttpServerResponse.HttpServerResponse, HostedRefusal> {
  return Effect.gen(function* () {
    const store = yield* BlobStore;

    const found = yield* store.stream(blobKey).pipe(
      Effect.tapError(logBlobStoreFailure),
      Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
    );

    if (Option.isNone(found)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return HttpServerResponse.raw(found.value.stream, {
      status: HOSTED_HTTP_STATUS.OK,
      contentType,
      contentLength: found.value.size,
      headers: servedBytesHeaders(contentType),
    });
  });
}

export function servedAttachment(
  request: Request,
  served: { readonly contentType: string; readonly body: AttachmentBody },
): Effect.Effect<HttpServerResponse.HttpServerResponse, HostedRefusal> {
  const { contentType, body } = served;

  if (body.kind === ATTACHMENT_BODY.INLINE) {
    return Effect.succeed(
      HttpServerResponse.uint8Array(body.bytes, {
        status: HOSTED_HTTP_STATUS.OK,
        contentType,
        headers: servedBytesHeaders(contentType),
      }),
    );
  }

  return redirectsTo(request, contentType)
    ? redirected(body.blobKey)
    : piped(body.blobKey, contentType);
}
