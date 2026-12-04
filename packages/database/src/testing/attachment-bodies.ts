import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database, type QueryError } from "../core/query.js";
import {
  ATTACHMENT_BODY,
  type AttachmentBody,
  type StoredAttachment,
} from "../models/attachment-body.js";
import { attachment } from "../schemas/attachment.js";

export function inlineBytesOf(body: AttachmentBody): Uint8Array {
  if (body.kind !== ATTACHMENT_BODY.INLINE) {
    throw new Error("inlineBytesOf: the attachment's bytes stand in the Blob store.");
  }

  return body.bytes;
}

export function blobKeyOf(body: AttachmentBody): string {
  if (body.kind !== ATTACHMENT_BODY.STORED) {
    throw new Error("blobKeyOf: the attachment's bytes stand in its row.");
  }

  return body.blobKey;
}

export function storedAttachmentOf(byteCount: number, phoneByteCount?: number): StoredAttachment {
  const id = randomUUID();
  const blobKey = `attachments/${id}`;

  return phoneByteCount === undefined
    ? { id, blobKey, byteCount }
    : { id, blobKey, byteCount, phone: { blobKey: `${blobKey}/phone`, byteCount: phoneByteCount } };
}

export function storeAttachmentInBlob(
  attachmentId: string,
  keys: { readonly blobKey: string; readonly phoneBlobKey?: string | undefined },
): Effect.Effect<void, QueryError, Database> {
  return Effect.asVoid(
    Database.use((db) =>
      db
        .update(attachment)
        .set({
          bytes: null,
          blobKey: keys.blobKey,
          mp4Bytes: null,
          phoneBlobKey: keys.phoneBlobKey ?? null,
        })
        .where(eq(attachment.id, attachmentId)),
    ),
  );
}
