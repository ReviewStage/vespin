import { randomUUID } from "node:crypto";
import type { AttachmentBody, StoredAttachment } from "../models/attachment-body.js";

export function blobKeyOf(body: AttachmentBody): string {
  return body.blobKey;
}

export function storedAttachmentOf(byteCount: number, phoneByteCount?: number): StoredAttachment {
  const id = randomUUID();
  const blobKey = `attachments/${id}`;

  return phoneByteCount === undefined
    ? { id, blobKey, byteCount }
    : { id, blobKey, byteCount, phone: { blobKey: `${blobKey}/phone`, byteCount: phoneByteCount } };
}
