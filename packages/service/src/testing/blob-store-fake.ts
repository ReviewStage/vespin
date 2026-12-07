import { ATTACHMENT_BODY, type AttachmentBody } from "@repo/database/models/attachment-body";
import { Clock, Effect, Layer, Option } from "effect";
import { assertPresignLifetime, BLOB_STORE_OPERATION, BlobStore } from "../storage/blob-store.js";

const FAKE_BLOB_HOST = "https://blob.test";

export interface MemoryBlobObject {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly etag: string;
}

export interface MemoryBlobPresign {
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
    getLatest: (pathname) =>
      Effect.sync(() =>
        Option.map(Option.fromNullishOr(objects.get(pathname)), (found) => ({
          bytes: found.bytes.slice(),
          etag: found.etag,
        })),
      ),
    putIfUnchanged: (pathname, bytes, contentType, over) =>
      Effect.sync(() => {
        const standing = objects.get(pathname)?.etag;

        if (standing !== Option.getOrUndefined(over)) return Option.none();
        writes += 1;
        const etag = `"${writes}"`;

        objects.set(pathname, { bytes: bytes.slice(), contentType, etag });

        return Option.some(etag);
      }),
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
    delete: (pathnames) =>
      Effect.sync(() => {
        for (const pathname of pathnames) objects.delete(pathname);
      }),
  });

  const bytesOf = (body: AttachmentBody) => {
    if (body.kind === ATTACHMENT_BODY.INLINE) return body.bytes;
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
