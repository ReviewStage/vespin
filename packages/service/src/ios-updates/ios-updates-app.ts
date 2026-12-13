import { createHash, randomUUID } from "node:crypto";
import {
  IOS_UPDATE_HEADER,
  IOS_UPDATES,
  type IosUpdateManifest,
  type IosUpdateManifestAsset,
  iosUpdateAssetPath,
  iosUpdateCommitRequestSchema,
  iosUpdateManifestSchema,
  iosUpdatePrepareRequestSchema,
  isIosRuntimeVersion,
  isIosUpdateAssetHash,
  isIosUpdateChannel,
} from "@repo/features/ios-updates-wire";
import { EXCESS_KEYS, HTTP_METHOD } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Layer, Option, Result, Schema } from "effect";
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http";
import { HOSTED_HTTP_STATUS } from "../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedJsonResponse,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
  jsonOf,
  parseJsonBytes,
  readBodyBytesEffect,
} from "../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../route.js";
import { BlobStore } from "../storage/blob-store.js";
import {
  PUBLISHER_REFUSAL,
  type Publisher,
  type PublisherKeys,
  verifyPublisher,
} from "./publisher-token.js";

export interface IosUpdatesSeams<R> {
  readonly publisherKeys: PublisherKeys<R>;
}

const BLOB_ROOT = "ios-updates";

const POINTER_CONTENT_TYPE = "application/json";

const ASSET_LINK_SECONDS = 10 * 60;

const UPLOAD_LINK_SECONDS = 30 * 60;

const PUBLISH_BODY_BYTES = 1024 * 1024;

const ASSET_CHECK_CONCURRENCY = 16;

const BEARER_PREFIX = "Bearer ";

const MULTIPART_LINE = "\r\n";

const MANIFEST_CACHE_CONTROL = "private, max-age=0";

const ASSET_REDIRECT_CACHE_CONTROL = "private, no-store";

const PART = {
  MANIFEST: "manifest",
  EXTENSIONS: "extensions",
  DIRECTIVE: "directive",
} as const;

type PartName = (typeof PART)[keyof typeof PART];

const DROPPING_EXCESS = { excess: EXCESS_KEYS.DROP } as const;

const PointerSchema = Schema.Struct({
  id: Schema.String,
  manifest: Schema.String,
  manifestSignature: Schema.NullOr(Schema.String),
  directiveSignature: Schema.NullOr(Schema.String),
});

type Pointer = typeof PointerSchema.Type;

interface Part {
  readonly name: PartName;
  readonly body: string;
  readonly signature: string | undefined;
}

interface ManifestAsk {
  readonly runtimeVersion: string;
  readonly channel: string;
  readonly currentUpdateId: string | undefined;
  readonly expectsSignature: boolean;
}

export function assetBlobPath(hash: string): string {
  return `${BLOB_ROOT}/assets/${hash}`;
}

export function pointerBlobPath(channel: string, runtimeVersion: string): string {
  return `${BLOB_ROOT}/channels/${channel}/${runtimeVersion}/latest.json`;
}

const PROTOCOL_HEADERS = {
  [IOS_UPDATE_HEADER.PROTOCOL_VERSION]: IOS_UPDATES.PROTOCOL_VERSION,
  [IOS_UPDATE_HEADER.SFV_VERSION]: "0",
  "cache-control": MANIFEST_CACHE_CONTROL,
} as const;

function multipartBody(boundary: string, parts: readonly Part[]): string {
  const encoded = parts.map((part) => {
    const headers = [
      "content-type: application/json; charset=utf-8",
      `content-disposition: form-data; name="${part.name}"`,
      ...(part.signature === undefined
        ? []
        : [`${IOS_UPDATE_HEADER.SIGNATURE}: ${part.signature}`]),
    ];

    return `--${boundary}${MULTIPART_LINE}${headers.join(MULTIPART_LINE)}${MULTIPART_LINE}${MULTIPART_LINE}${part.body}${MULTIPART_LINE}`;
  });

  return `${encoded.join("")}--${boundary}--${MULTIPART_LINE}`;
}

function multipartResponse(parts: readonly Part[]): HttpServerResponse.HttpServerResponse {
  const boundary = `vespin-${randomUUID()}`;

  return HttpServerResponse.text(multipartBody(boundary, parts), {
    contentType: `multipart/mixed; boundary=${boundary}`,
    headers: PROTOCOL_HEADERS,
  });
}

function noUpdateResponse(
  ask: ManifestAsk,
  signature: string | undefined,
): HttpServerResponse.HttpServerResponse {
  if (ask.expectsSignature && signature === undefined) {
    return HttpServerResponse.empty({
      status: HOSTED_HTTP_STATUS.NO_CONTENT,
      headers: PROTOCOL_HEADERS,
    });
  }

  return multipartResponse([
    { name: PART.DIRECTIVE, body: IOS_UPDATES.NO_UPDATE_AVAILABLE_DIRECTIVE, signature },
  ]);
}

function updateResponse(pointer: Pointer): HttpServerResponse.HttpServerResponse {
  return multipartResponse([
    {
      name: PART.MANIFEST,
      body: pointer.manifest,
      signature: pointer.manifestSignature ?? undefined,
    },
    {
      name: PART.EXTENSIONS,
      body: JSON.stringify({ assetRequestHeaders: {} }),
      signature: undefined,
    },
  ]);
}

function headerOf(request: HttpServerRequest.HttpServerRequest, name: string): string | undefined {
  const value = request.headers[name]?.trim();

  return value === undefined || value.length === 0 ? undefined : value;
}

function manifestAskOf(
  request: HttpServerRequest.HttpServerRequest,
): Result.Result<ManifestAsk, HostedRefusal> {
  const protocol = headerOf(request, IOS_UPDATE_HEADER.PROTOCOL_VERSION);
  const platform = headerOf(request, IOS_UPDATE_HEADER.PLATFORM);
  const runtimeVersion = headerOf(request, IOS_UPDATE_HEADER.RUNTIME_VERSION);

  if (
    protocol !== IOS_UPDATES.PROTOCOL_VERSION ||
    platform !== IOS_UPDATES.PLATFORM ||
    runtimeVersion === undefined ||
    !isIosRuntimeVersion(runtimeVersion)
  ) {
    return Result.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return Result.succeed({
    runtimeVersion,
    channel: headerOf(request, IOS_UPDATE_HEADER.CHANNEL_NAME) ?? "",
    currentUpdateId: headerOf(request, IOS_UPDATE_HEADER.CURRENT_UPDATE_ID)?.toLowerCase(),
    expectsSignature: headerOf(request, IOS_UPDATE_HEADER.EXPECT_SIGNATURE) !== undefined,
  });
}

const readPointer = /* @__PURE__ */ Effect.fnUntraced(function* (
  channel: string,
  runtimeVersion: string,
): Effect.fn.Return<Option.Option<Pointer>, HostedRefusal> {
  const blobs = yield* BlobStore;

  const stored = yield* hostedStoreOrUnavailable(
    blobs.get(pointerBlobPath(channel, runtimeVersion)),
  );

  if (Option.isNone(stored)) return Option.none();
  const text = new TextDecoder().decode(stored.value);
  const pointer = readEither(PointerSchema, DROPPING_EXCESS)(jsonOf(text));

  if (Result.isFailure(pointer)) {
    yield* Effect.logError("an iOS update pointer is unreadable", { channel, runtimeVersion });

    return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  }

  return Option.some(pointer.success);
});

const manifestEndpoint = /* @__PURE__ */ Effect.fn("web/iosUpdateManifestEndpoint")(
  function* (): Effect.fn.Return<
    HttpServerResponse.HttpServerResponse,
    HostedRefusal,
    HttpServerRequest.HttpServerRequest
  > {
    const incoming = yield* HttpServerRequest.HttpServerRequest;

    if (incoming.method !== HTTP_METHOD.GET) {
      return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
    }

    const ask = manifestAskOf(incoming);

    if (Result.isFailure(ask)) return yield* Effect.fail(ask.failure);

    if (!isIosUpdateChannel(ask.success.channel)) return noUpdateResponse(ask.success, undefined);
    const pointer = yield* readPointer(ask.success.channel, ask.success.runtimeVersion);

    if (Option.isNone(pointer)) return noUpdateResponse(ask.success, undefined);

    if (pointer.value.id.toLowerCase() === ask.success.currentUpdateId) {
      return noUpdateResponse(ask.success, pointer.value.directiveSignature ?? undefined);
    }

    if (ask.success.expectsSignature && pointer.value.manifestSignature === null) {
      yield* Effect.logError("an iOS update is unsigned but its client expects a signature", {
        id: pointer.value.id,
      });

      return noUpdateResponse(ask.success, pointer.value.directiveSignature ?? undefined);
    }

    return updateResponse(pointer.value);
  },
);

function lastSegment(url: string): string {
  const { pathname } = new URL(url, "http://localhost");

  return pathname.slice(pathname.lastIndexOf("/") + 1);
}

const assetEndpoint = /* @__PURE__ */ Effect.fn("web/iosUpdateAssetEndpoint")(
  function* (): Effect.fn.Return<
    HttpServerResponse.HttpServerResponse,
    HostedRefusal,
    HttpServerRequest.HttpServerRequest
  > {
    const incoming = yield* HttpServerRequest.HttpServerRequest;

    if (incoming.method !== HTTP_METHOD.GET) {
      return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
    }

    const hash = lastSegment(incoming.url);

    if (!isIosUpdateAssetHash(hash)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
    const blobs = yield* BlobStore;

    const location = yield* hostedStoreOrUnavailable(
      blobs.presignGet(assetBlobPath(hash), { validForSeconds: ASSET_LINK_SECONDS }),
    );

    return HttpServerResponse.redirect(location, {
      status: HOSTED_HTTP_STATUS.FOUND,
      headers: { "cache-control": ASSET_REDIRECT_CACHE_CONTROL },
    });
  },
);

function bearerOf(request: HttpServerRequest.HttpServerRequest): string | undefined {
  const authorization = headerOf(request, "authorization") ?? "";

  return authorization.startsWith(BEARER_PREFIX)
    ? authorization.slice(BEARER_PREFIX.length).trim()
    : undefined;
}

const admittedPublisher = /* @__PURE__ */ Effect.fnUntraced(function* <R>(
  seams: IosUpdatesSeams<R>,
): Effect.fn.Return<Publisher, HostedRefusal, HttpServerRequest.HttpServerRequest | R> {
  const incoming = yield* HttpServerRequest.HttpServerRequest;

  if (incoming.method !== HTTP_METHOD.POST) {
    return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
  }

  const token = bearerOf(incoming);

  if (token === undefined) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);

  return yield* verifyPublisher(token, seams.publisherKeys).pipe(
    Effect.tapError((refused) =>
      Effect.logWarning("an iOS update publisher was refused", { reason: refused.reason }),
    ),
    Effect.mapError((refused) =>
      refused.reason === PUBLISHER_REFUSAL.KEYS_UNAVAILABLE
        ? HOSTED_REFUSAL.UNAVAILABLE
        : HOSTED_REFUSAL.INVALID_TOKEN,
    ),
  );
});

const publishBody = /* @__PURE__ */ Effect.fnUntraced(function* <S extends Schema.Top>(
  schema: S & Schema.ConstraintDecoder<unknown>,
): Effect.fn.Return<S["Type"], HostedRefusal, HttpServerRequest.HttpServerRequest> {
  const bytes = yield* readBodyBytesEffect(PUBLISH_BODY_BYTES);
  const read = readEither(schema)(yield* parseJsonBytes(bytes));

  if (Result.isFailure(read)) return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  return read.success;
});

function prepareEndpoint<R>(seams: IosUpdatesSeams<R>) {
  return Effect.gen(function* () {
    const publisher = yield* admittedPublisher(seams);
    const request = yield* publishBody(iosUpdatePrepareRequestSchema);
    const blobs = yield* BlobStore;
    const unique = new Map(request.assets.map((asset) => [asset.hash, asset]));

    const uploads = yield* Effect.forEach(
      [...unique.values()],
      (asset) =>
        Effect.gen(function* () {
          const path = assetBlobPath(asset.hash);
          const kept = yield* hostedStoreOrUnavailable(blobs.head(path));

          if (Option.isSome(kept)) return Option.none();

          const upload = yield* hostedStoreOrUnavailable(
            blobs.presignPut(path, {
              contentType: asset.contentType,
              maxBytes: asset.size,
              validForSeconds: UPLOAD_LINK_SECONDS,
            }),
          );

          return Option.some({ hash: asset.hash, url: upload.url, headers: upload.headers });
        }),
      { concurrency: ASSET_CHECK_CONCURRENCY },
    );

    const missing = uploads.flatMap((upload) => (Option.isSome(upload) ? [upload.value] : []));

    yield* Effect.logInfo("an iOS update publish was prepared", {
      sha: publisher.sha,
      assets: unique.size,
      missing: missing.length,
    });

    return hostedJsonResponse(HOSTED_HTTP_STATUS.OK, { uploads: missing });
  }).pipe(Effect.withSpan("web/iosUpdatePrepareEndpoint"));
}

function manifestAssets(manifest: IosUpdateManifest): readonly IosUpdateManifestAsset[] {
  return [manifest.launchAsset, ...manifest.assets];
}

function servedFrom(origin: string, asset: IosUpdateManifestAsset): boolean {
  const parsed = Result.try(() => new URL(asset.url));

  return (
    Result.isSuccess(parsed) &&
    parsed.success.protocol === "https:" &&
    parsed.success.origin === origin &&
    parsed.success.search === "" &&
    parsed.success.pathname === iosUpdateAssetPath(asset.hash)
  );
}

function committedManifest(
  text: string,
  runtimeVersion: string,
  origin: string,
): Result.Result<IosUpdateManifest, HostedRefusal> {
  const read = readEither(iosUpdateManifestSchema, DROPPING_EXCESS)(jsonOf(text));

  if (Result.isFailure(read)) return Result.fail(HOSTED_REFUSAL.INVALID_REQUEST);

  if (
    read.success.runtimeVersion !== runtimeVersion ||
    !manifestAssets(read.success).every((asset) => servedFrom(origin, asset))
  ) {
    return Result.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return Result.succeed(read.success);
}

async function sha256Of(stream: ReadableStream<Uint8Array>): Promise<string> {
  const digest = createHash("sha256");

  for await (const chunk of stream) digest.update(chunk);

  return digest.digest("base64url");
}

const assetKept = /* @__PURE__ */ Effect.fnUntraced(function* (
  hash: string,
): Effect.fn.Return<boolean, HostedRefusal> {
  const blobs = yield* BlobStore;
  const path = assetBlobPath(hash);
  const stored = yield* hostedStoreOrUnavailable(blobs.stream(path));

  if (Option.isNone(stored)) return false;

  const held = yield* Effect.tryPromise(() => sha256Of(stored.value.stream)).pipe(
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );

  if (held === hash) return true;
  yield* Effect.logWarning("an iOS update asset held other bytes than its hash", { hash });
  yield* hostedStoreOrUnavailable(blobs.delete([path]));

  return false;
});

const assetsKept = /* @__PURE__ */ Effect.fnUntraced(function* (
  manifest: IosUpdateManifest,
): Effect.fn.Return<boolean, HostedRefusal> {
  const hashes = [...new Set(manifestAssets(manifest).map((asset) => asset.hash))];
  const kept = yield* Effect.forEach(hashes, assetKept, { concurrency: ASSET_CHECK_CONCURRENCY });

  return kept.every(Boolean);
});

function commitEndpoint<R>(seams: IosUpdatesSeams<R>) {
  return Effect.gen(function* () {
    const publisher = yield* admittedPublisher(seams);
    const request = yield* publishBody(iosUpdateCommitRequestSchema);

    if (!isIosUpdateChannel(request.channel)) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    const incoming = yield* HttpServerRequest.HttpServerRequest;
    const origin = new URL((yield* Effect.orDie(HttpServerRequest.toWeb(incoming))).url).origin;
    const manifest = committedManifest(request.manifest, request.runtimeVersion, origin);

    if (Result.isFailure(manifest)) return yield* Effect.fail(manifest.failure);

    if (!(yield* assetsKept(manifest.success))) {
      return yield* Effect.fail(HOSTED_REFUSAL.UPLOAD_NOT_KEPT);
    }

    const pointer: Pointer = {
      id: manifest.success.id,
      manifest: request.manifest,
      manifestSignature: request.manifestSignature ?? null,
      directiveSignature: request.directiveSignature ?? null,
    };

    const blobs = yield* BlobStore;

    yield* hostedStoreOrUnavailable(
      blobs.put(
        pointerBlobPath(request.channel, request.runtimeVersion),
        new TextEncoder().encode(JSON.stringify(pointer)),
        POINTER_CONTENT_TYPE,
      ),
    );

    yield* Effect.logInfo("an iOS update was published", {
      id: pointer.id,
      channel: request.channel,
      runtimeVersion: request.runtimeVersion,
      sha: publisher.sha,
      runId: publisher.runId,
    });

    return hostedJsonResponse(HOSTED_HTTP_STATUS.OK, {
      id: pointer.id,
      channel: request.channel,
      runtimeVersion: request.runtimeVersion,
    });
  }).pipe(Effect.withSpan("web/iosUpdateCommitEndpoint"));
}

export function iosUpdatesApp<R>(seams: IosUpdatesSeams<R>): WebRoutes<R> {
  return Layer.mergeAll(
    HttpRouter.add(ANY_METHOD, IOS_UPDATES.MANIFEST_PATH, hostedRefusing(manifestEndpoint())),
    HttpRouter.add(ANY_METHOD, `${IOS_UPDATES.ASSETS_PATH}/:hash`, hostedRefusing(assetEndpoint())),
    HttpRouter.add(ANY_METHOD, IOS_UPDATES.PREPARE_PATH, hostedRefusing(prepareEndpoint(seams))),
    HttpRouter.add(ANY_METHOD, IOS_UPDATES.COMMIT_PATH, hostedRefusing(commitEndpoint(seams))),
    hostedNotFoundRoute,
  );
}
