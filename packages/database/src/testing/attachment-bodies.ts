import { randomUUID } from "node:crypto";
import {
  ATTACHMENT_BODY,
  type AttachmentBody,
  type StoredAttachment,
} from "../models/attachment-body.js";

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
