import {
  BlobNotFoundError,
  copy,
  del,
  get,
  head,
  issueSignedToken,
  parseStoreIdFromDelegationToken,
  presignUrl,
  put,
} from "@vercel/blob";
import { Clock, Config, Context, Data, Effect, Layer, Option, Redacted } from "effect";
import { present, presentSecret } from "../environment.js";
import { BLOB_OP, type BlobOp, blobMeasured } from "./blob-metrics.js";

const BLOB_STORE_ENVIRONMENT = {
  STORE_ID: "BLOB_STORE_ID",
  PUBLIC_ASSETS_TOKEN: "PUBLIC_ASSETS_READ_WRITE_TOKEN",
} as const;

export const BLOB_STORE_OPERATION = {
  PUT: "put",
  HEAD: "head",
  GET: "get",
  PRESIGN_GET: "presign-get",
  PRESIGN_PUT: "presign-put",
  COPY: "copy",
  DELETE: "delete",
} as const;

export type BlobStoreOperation = (typeof BLOB_STORE_OPERATION)[keyof typeof BLOB_STORE_OPERATION];

export const BLOB_STORE_FAILURE = {
  UNCONFIGURED: "unconfigured",
  REQUEST: "request",
} as const;

export type BlobStoreFailureReason = (typeof BLOB_STORE_FAILURE)[keyof typeof BLOB_STORE_FAILURE];

const BLOB_PRESIGN_MAX_SECONDS = 7 * 24 * 60 * 60;

const ACCESS = "private";
const PUBLIC_ACCESS = "public";
const PUBLIC_CACHE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

const PRESIGNED_PUT_HEADER = {
  API_VERSION: "x-api-version",
  STORE_ID: "x-vercel-blob-store-id",
  ACCESS: "x-vercel-blob-access",
  CONTENT_TYPE: "x-content-type",
  ALLOW_OVERWRITE: "x-allow-overwrite",
} as const;

const BLOB_API_VERSION = "13";

export class BlobStoreFailure extends Data.TaggedError("BlobStoreFailure")<{
  readonly operation: BlobStoreOperation;
  readonly reason: BlobStoreFailureReason;
  readonly pathnames: ReadonlyArray<string>;
  readonly cause?: unknown;
}> {}

interface BlobObjectHead {
  readonly size: number;
  readonly contentType: string;
  readonly etag: string;
}

interface BlobObjectStream {
  readonly stream: ReadableStream<Uint8Array>;
  readonly size: number;
  readonly contentType: string;
}

interface PresignGetOptions {
  readonly validForSeconds: number;
}

export interface PresignedUpload {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

interface PresignPutOptions {
  readonly contentType: string;
  readonly maxBytes: number;
  readonly validForSeconds: number;
}

export interface BlobStoreValues {
  readonly put: (
    pathname: string,
    bytes: Uint8Array,
    contentType: string,
  ) => Effect.Effect<void, BlobStoreFailure>;
  readonly putStream: (
    pathname: string,
    stream: ReadableStream<Uint8Array>,
    contentType: string,
  ) => Effect.Effect<void, BlobStoreFailure>;
  readonly head: (
    pathname: string,
  ) => Effect.Effect<Option.Option<BlobObjectHead>, BlobStoreFailure>;
  readonly get: (pathname: string) => Effect.Effect<Option.Option<Uint8Array>, BlobStoreFailure>;
  readonly stream: (
    pathname: string,
  ) => Effect.Effect<Option.Option<BlobObjectStream>, BlobStoreFailure>;
  readonly presignGet: (
    pathname: string,
    options: PresignGetOptions,
  ) => Effect.Effect<string, BlobStoreFailure>;
  readonly presignPut: (
    pathname: string,
    options: PresignPutOptions,
  ) => Effect.Effect<PresignedUpload, BlobStoreFailure>;
  readonly copy: (
    from: string,
    to: string,
    contentType: string,
  ) => Effect.Effect<void, BlobStoreFailure>;
  readonly delete: (pathnames: ReadonlyArray<string>) => Effect.Effect<void, BlobStoreFailure>;
}

export const BlobStore = Context.Reference<BlobStoreValues>("BlobStore", {
  defaultValue: unconfiguredStore,
});

export function isBlobStoreUnconfigured<Failure>(failure: Failure): boolean {
  return failure instanceof BlobStoreFailure && failure.reason === BLOB_STORE_FAILURE.UNCONFIGURED;
}

export function logBlobStoreFailure(failure: BlobStoreFailure): Effect.Effect<void> {
  const line = `Blob store unavailable: ${failure.operation} ${failure.reason}`;

  return failure.reason === BLOB_STORE_FAILURE.UNCONFIGURED
    ? Effect.logError(line)
    : Effect.logWarning(line);
}

export function assertPresignLifetime(validForSeconds: number): void {
  if (
    !Number.isInteger(validForSeconds) ||
    validForSeconds <= 0 ||
    validForSeconds > BLOB_PRESIGN_MAX_SECONDS
  ) {
    throw new Error(
      "BlobStore: a presigned URL lives a whole number of seconds, up to seven days.",
    );
  }
}

const MEASURED_OP: Partial<Record<BlobStoreOperation, BlobOp>> = {
  [BLOB_STORE_OPERATION.PUT]: BLOB_OP.PUT,
  [BLOB_STORE_OPERATION.GET]: BLOB_OP.GET,
  [BLOB_STORE_OPERATION.DELETE]: BLOB_OP.DEL,
};

const observed = <A>(
  operation: BlobStoreOperation,
  request: Effect.Effect<A, BlobStoreFailure>,
  bytesOf?: (answer: A) => number | undefined,
): Effect.Effect<A, BlobStoreFailure> => {
  const op = MEASURED_OP[operation];
  const span = `BlobStore.${operation}`;

  return op === undefined
    ? Effect.withSpan(request, span)
    : blobMeasured(op, span, request, bytesOf);
};

function unconfiguredStore(): BlobStoreValues {
  const refuse = (operation: BlobStoreOperation, pathnames: ReadonlyArray<string>) =>
    observed(
      operation,
      Effect.fail(
        new BlobStoreFailure({ operation, reason: BLOB_STORE_FAILURE.UNCONFIGURED, pathnames }),
      ),
    );

  return {
    put: (pathname) => refuse(BLOB_STORE_OPERATION.PUT, [pathname]),
    putStream: (pathname) => refuse(BLOB_STORE_OPERATION.PUT, [pathname]),
    head: (pathname) => refuse(BLOB_STORE_OPERATION.HEAD, [pathname]),
    get: (pathname) => refuse(BLOB_STORE_OPERATION.GET, [pathname]),
    stream: (pathname) => refuse(BLOB_STORE_OPERATION.GET, [pathname]),
    presignGet: (pathname) => refuse(BLOB_STORE_OPERATION.PRESIGN_GET, [pathname]),
    presignPut: (pathname) => refuse(BLOB_STORE_OPERATION.PRESIGN_PUT, [pathname]),
    copy: (from, to) => refuse(BLOB_STORE_OPERATION.COPY, [from, to]),
    delete: (pathnames) => refuse(BLOB_STORE_OPERATION.DELETE, pathnames),
  };
}

const sizeOfFound =
  <A>(sizeOf: (found: A) => number) =>
  (answer: Option.Option<A>): number | undefined =>
    Option.getOrUndefined(Option.map(answer, sizeOf));

function vercelBlobStore(storeId: string): BlobStoreValues {
  const call = <A>(
    operation: BlobStoreOperation,
    pathnames: ReadonlyArray<string>,
    run: (signal: AbortSignal) => Promise<A>,
    bytesOf?: (answer: A) => number | undefined,
  ) =>
    observed(
      operation,
      Effect.tryPromise({
        try: run,
        catch: (cause) =>
          new BlobStoreFailure({ operation, reason: BLOB_STORE_FAILURE.REQUEST, pathnames, cause }),
      }),
      bytesOf,
    );

  const validUntil = (validForSeconds: number) =>
    Effect.map(Clock.currentTimeMillis, (now) => {
      assertPresignLifetime(validForSeconds);

      return now + validForSeconds * 1000;
    });

  return {
    put: (pathname, bytes, contentType) =>
      call(
        BLOB_STORE_OPERATION.PUT,
        [pathname],
        (abortSignal) =>
          put(pathname, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
            access: ACCESS,
            contentType,
            allowOverwrite: true,
            storeId,
            abortSignal,
          }),
        () => bytes.byteLength,
      ).pipe(Effect.asVoid),

    putStream: (pathname, stream, contentType) =>
      call(BLOB_STORE_OPERATION.PUT, [pathname], (abortSignal) =>
        put(pathname, stream, {
          access: ACCESS,
          contentType,
          allowOverwrite: true,
          multipart: true,
          storeId,
          abortSignal,
        }),
      ).pipe(Effect.asVoid),

    head: (pathname) =>
      call(BLOB_STORE_OPERATION.HEAD, [pathname], async (abortSignal) => {
        try {
          const found = await head(pathname, { storeId, abortSignal });

          return Option.some({
            size: found.size,
            contentType: found.contentType,
            etag: found.etag,
          });
        } catch (cause) {
          if (cause instanceof BlobNotFoundError) return Option.none();
          throw cause;
        }
      }),

    get: (pathname) =>
      call(
        BLOB_STORE_OPERATION.GET,
        [pathname],
        async (abortSignal) => {
          const found = await get(pathname, { access: ACCESS, storeId, abortSignal });

          if (found === null || found.statusCode !== 200) return Option.none();

          return Option.some(new Uint8Array(await new Response(found.stream).arrayBuffer()));
        },
        sizeOfFound((bytes: Uint8Array) => bytes.byteLength),
      ),

    stream: (pathname) =>
      call(
        BLOB_STORE_OPERATION.GET,
        [pathname],
        async (abortSignal) => {
          const found = await get(pathname, { access: ACCESS, storeId, abortSignal });

          if (found === null || found.statusCode !== 200) return Option.none();

          return Option.some({
            stream: found.stream,
            size: found.blob.size,
            contentType: found.blob.contentType,
          });
        },
        sizeOfFound((object: BlobObjectStream) => object.size),
      ),

    presignGet: (pathname, options) =>
      Effect.flatMap(validUntil(options.validForSeconds), (until) =>
        call(BLOB_STORE_OPERATION.PRESIGN_GET, [pathname], async (abortSignal) => {
          const token = await issueSignedToken({
            pathname,
            operations: ["get"],
            validUntil: until,
            storeId,
            abortSignal,
          });

          const signed = await presignUrl(token, {
            operation: "get",
            pathname,
            access: ACCESS,
            validUntil: until,
          });

          return signed.presignedUrl;
        }),
      ),

    presignPut: (pathname, options) =>
      Effect.flatMap(validUntil(options.validForSeconds), (until) =>
        call(BLOB_STORE_OPERATION.PRESIGN_PUT, [pathname], async (abortSignal) => {
          const limits = {
            allowedContentTypes: [options.contentType],
            maximumSizeInBytes: options.maxBytes,
          };

          const token = await issueSignedToken({
            pathname,
            operations: ["put"],
            validUntil: until,
            ...limits,
            storeId,
            abortSignal,
          });

          const signed = await presignUrl(token, {
            operation: "put",
            pathname,
            access: ACCESS,
            validUntil: until,
            ...limits,
            allowOverwrite: false,
          });

          return {
            url: signed.presignedUrl,
            headers: {
              [PRESIGNED_PUT_HEADER.API_VERSION]: BLOB_API_VERSION,
              [PRESIGNED_PUT_HEADER.STORE_ID]: parseStoreIdFromDelegationToken(
                token.delegationToken,
              ),
              [PRESIGNED_PUT_HEADER.ACCESS]: ACCESS,
              [PRESIGNED_PUT_HEADER.CONTENT_TYPE]: options.contentType,
              [PRESIGNED_PUT_HEADER.ALLOW_OVERWRITE]: "0",
            },
          };
        }),
      ),

    copy: (from, to, contentType) =>
      call(BLOB_STORE_OPERATION.COPY, [from, to], (abortSignal) =>
        copy(from, to, {
          access: ACCESS,
          contentType,
          allowOverwrite: false,
          storeId,
          abortSignal,
        }),
      ).pipe(Effect.asVoid),

    delete: (pathnames) =>
      pathnames.length === 0
        ? Effect.void
        : call(BLOB_STORE_OPERATION.DELETE, pathnames, (abortSignal) =>
            del([...pathnames], { storeId, abortSignal }),
          ),
  };
}

export const blobStoreFromEnvironment: Layer.Layer<never> = Layer.effect(
  BlobStore,
  Effect.gen(function* () {
    const read = yield* Config.option(Config.String(BLOB_STORE_ENVIRONMENT.STORE_ID)).pipe(
      Effect.orElseSucceed(() => Option.none<string>()),
    );

    const storeId = present(read);

    if (storeId === undefined) {
      yield* Effect.logWarning(
        `${BLOB_STORE_ENVIRONMENT.STORE_ID} is unset, so attachment storage is unavailable.`,
      );

      return unconfiguredStore();
    }

    return vercelBlobStore(storeId);
  }),
);

export interface PublicBlobStoreValues {
  readonly configured: boolean;
  readonly put: (
    pathname: string,
    bytes: Uint8Array,
    contentType: string,
  ) => Effect.Effect<string, BlobStoreFailure>;
}

function unconfiguredPublicStore(): PublicBlobStoreValues {
  return {
    configured: false,
    put: (pathname) =>
      blobMeasured(
        BLOB_OP.PUT,
        "PublicBlobStore.put",
        Effect.fail(
          new BlobStoreFailure({
            operation: BLOB_STORE_OPERATION.PUT,
            reason: BLOB_STORE_FAILURE.UNCONFIGURED,
            pathnames: [pathname],
          }),
        ),
      ),
  };
}

function vercelPublicBlobStore(token: Redacted.Redacted): PublicBlobStoreValues {
  return {
    configured: true,
    put: (pathname, bytes, contentType) =>
      blobMeasured(
        BLOB_OP.PUT,
        "PublicBlobStore.put",
        Effect.tryPromise({
          try: (abortSignal) =>
            put(pathname, Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), {
              access: PUBLIC_ACCESS,
              token: Redacted.value(token),
              contentType,
              addRandomSuffix: false,
              allowOverwrite: true,
              cacheControlMaxAge: PUBLIC_CACHE_MAX_AGE_SECONDS,
              abortSignal,
            }),
          catch: (cause) =>
            new BlobStoreFailure({
              operation: BLOB_STORE_OPERATION.PUT,
              reason: BLOB_STORE_FAILURE.REQUEST,
              pathnames: [pathname],
              cause,
            }),
        }),
        () => bytes.byteLength,
      ).pipe(Effect.map((result) => result.url)),
  };
}

export const PublicBlobStore = Context.Reference<PublicBlobStoreValues>("PublicBlobStore", {
  defaultValue: unconfiguredPublicStore,
});

export const publicBlobStoreFromEnvironment: Layer.Layer<never> = Layer.effect(
  PublicBlobStore,
  Effect.gen(function* () {
    const read = yield* Config.option(
      Config.Redacted(BLOB_STORE_ENVIRONMENT.PUBLIC_ASSETS_TOKEN),
    ).pipe(Effect.orElseSucceed(() => Option.none<Redacted.Redacted>()));

    const token = presentSecret(read);

    if (token === undefined) return unconfiguredPublicStore();

    return vercelPublicBlobStore(token);
  }),
);
