import type { AttachmentBody } from "@repo/database/models/attachment-body";
import { Clock, Effect, Layer, Option } from "effect";
import {
  assertPresignLifetime,
  BLOB_STORE_FAILURE,
  BLOB_STORE_OPERATION,
  BlobStore,
  BlobStoreFailure,
  PublicBlobStore,
} from "../storage/blob-store.js";

const FAKE_BLOB_HOST = "https://blob.test";
const FAKE_PUBLIC_BLOB_HOST = "https://public-blob.test";

interface MemoryBlobObject {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly etag: string;
}

interface MemoryBlobPresign {
  readonly operation:
    | typeof BLOB_STORE_OPERATION.PRESIGN_GET
    | typeof BLOB_STORE_OPERATION.PRESIGN_PUT;
  readonly pathname: string;
  readonly validUntil: number;
  readonly contentType?: string;
  readonly maxBytes?: number;
}

export interface MemoryBlobStore {
  readonly layer: Layer.Layer<never>;
  readonly objects: Map<string, MemoryBlobObject>;
  readonly presigned: MemoryBlobPresign[];
  readonly bytesOf: (body: AttachmentBody) => Uint8Array;
  readonly acceptUpload: (url: string, contentType: string, bytes: Uint8Array) => void;
}

export function memoryBlobStore(): MemoryBlobStore {
  const objects = new Map<string, MemoryBlobObject>();
  const presigned: MemoryBlobPresign[] = [];
  let writes = 0;

  const presign = (minted: Omit<MemoryBlobPresign, "validUntil">, validForSeconds: number) =>
    Effect.map(Clock.currentTimeMillis, (now) => {
      assertPresignLifetime(validForSeconds);
      const record = { ...minted, validUntil: now + validForSeconds * 1000 };
      const url = new URL(`${FAKE_BLOB_HOST}/${minted.pathname}`);

      presigned.push(record);
      url.searchParams.set("operation", minted.operation);
      url.searchParams.set("valid-until", String(record.validUntil));

      return url.toString();
    });

  const layer = Layer.succeed(BlobStore, {
    put: (pathname, bytes, contentType) =>
      Effect.sync(() => {
        writes += 1;
        objects.set(pathname, { bytes: bytes.slice(), contentType, etag: `"${writes}"` });
      }),
    putStream: (pathname, stream, contentType) =>
      Effect.tryPromise({
        try: async () => {
          const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
          writes += 1;
          objects.set(pathname, { bytes, contentType, etag: `"${writes}"` });
        },
        catch: (cause) =>
          new BlobStoreFailure({
            operation: BLOB_STORE_OPERATION.PUT,
            reason: BLOB_STORE_FAILURE.REQUEST,
            pathnames: [pathname],
            cause,
          }),
      }),
    head: (pathname) =>
      Effect.sync(() =>
        Option.map(Option.fromNullishOr(objects.get(pathname)), (found) => ({
          size: found.bytes.length,
          contentType: found.contentType,
          etag: found.etag,
        })),
      ),
    get: (pathname) =>
      Effect.sync(() =>
        Option.map(Option.fromNullishOr(objects.get(pathname)), (found) => found.bytes.slice()),
      ),
    stream: (pathname) =>
      Effect.sync(() =>
        Option.map(Option.fromNullishOr(objects.get(pathname)), (found) => ({
          stream: new Blob([found.bytes.slice()]).stream(),
          size: found.bytes.length,
          contentType: found.contentType,
        })),
      ),
    getFirstBytes: (pathname, byteCount) =>
      Effect.sync(() =>
        Option.map(Option.fromNullishOr(objects.get(pathname)), (found) =>
          found.bytes.slice(0, byteCount),
        ),
      ),
    presignGet: (pathname, options) =>
      presign({ operation: BLOB_STORE_OPERATION.PRESIGN_GET, pathname }, options.validForSeconds),
    presignPut: (pathname, options) =>
      Effect.map(
        presign(
          {
            operation: BLOB_STORE_OPERATION.PRESIGN_PUT,
            pathname,
            contentType: options.contentType,
            maxBytes: options.maxBytes,
          },
          options.validForSeconds,
        ),
        (url) => ({ url, headers: { "x-content-type": options.contentType } }),
      ),
    copy: (from, to, contentType) =>
      Effect.suspend(() => {
        const found = objects.get(from);

        if (found === undefined || objects.has(to)) {
          return Effect.fail(
            new BlobStoreFailure({
              operation: BLOB_STORE_OPERATION.COPY,
              reason: BLOB_STORE_FAILURE.REQUEST,
              pathnames: [from, to],
            }),
          );
        }

        writes += 1;
        objects.set(to, { bytes: found.bytes.slice(), contentType, etag: `"${writes}"` });

        return Effect.void;
      }),
    delete: (pathnames) =>
      Effect.sync(() => {
        for (const pathname of pathnames) objects.delete(pathname);
      }),
  });

  const bytesOf = (body: AttachmentBody) => {
    const found = objects.get(body.blobKey);

    if (found === undefined)
      throw new Error("memoryBlobStore: no object stands at the body's key.");

    return found.bytes;
  };

  const acceptUpload = (url: string, contentType: string, bytes: Uint8Array) => {
    const pathname = new URL(url).pathname.slice(1);

    if (objects.has(pathname)) return;
    writes += 1;
    objects.set(pathname, { bytes: bytes.slice(), contentType, etag: `"${writes}"` });
  };

  return { layer, objects, presigned, bytesOf, acceptUpload };
}

export interface MemoryPublicBlobObject {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly url: string;
}

export interface MemoryPublicBlobStore {
  readonly layer: Layer.Layer<never>;
  readonly objects: Map<string, MemoryPublicBlobObject>;
}

export function memoryPublicBlobStore(): MemoryPublicBlobStore {
  const objects = new Map<string, MemoryPublicBlobObject>();

  const layer = Layer.succeed(PublicBlobStore, {
    configured: true,
    put: (pathname, bytes, contentType) =>
      Effect.sync(() => {
        const url = `${FAKE_PUBLIC_BLOB_HOST}/${pathname}`;
        objects.set(pathname, { bytes: bytes.slice(), contentType, url });

        return url;
      }),
  });

  return { layer, objects };
}
