import { Schema } from "effect";

export const ATTACHMENT_BODY = {
  INLINE: "inline",
  STORED: "stored",
} as const;

export type AttachmentBody =
  | { readonly kind: typeof ATTACHMENT_BODY.INLINE; readonly bytes: Uint8Array }
  | { readonly kind: typeof ATTACHMENT_BODY.STORED; readonly blobKey: string };

export const attachmentBodyFields = {
  bytes: Schema.NullOr(Schema.Uint8Array),
  blobKey: Schema.NullOr(Schema.String),
} as const;

export const phoneBodyFields = {
  mp4Bytes: Schema.NullOr(Schema.Uint8Array),
  phoneBlobKey: Schema.NullOr(Schema.String),
} as const;

export function attachmentBodyOf(row: {
  readonly bytes: Uint8Array | null;
  readonly blobKey: string | null;
}): AttachmentBody {
  if (row.blobKey !== null) return { kind: ATTACHMENT_BODY.STORED, blobKey: row.blobKey };

  if (row.bytes === null) {
    throw new Error("attachmentBodyOf: an attachment row keeps its bytes inline or stored.");
  }

  return { kind: ATTACHMENT_BODY.INLINE, bytes: row.bytes };
}

export function phoneBodyOf(row: {
  readonly mp4Bytes: Uint8Array | null;
  readonly phoneBlobKey: string | null;
}): AttachmentBody | undefined {
  if (row.phoneBlobKey !== null) return { kind: ATTACHMENT_BODY.STORED, blobKey: row.phoneBlobKey };

  return row.mp4Bytes === null ? undefined : { kind: ATTACHMENT_BODY.INLINE, bytes: row.mp4Bytes };
}

export interface StoredAttachment {
  readonly id: string;
  readonly blobKey: string;
  readonly byteCount: number;
  readonly phone?: StoredPhoneCopy | undefined;
}

export interface StoredPhoneCopy {
  readonly blobKey: string;
  readonly byteCount: number;
}

export const StoredAttachmentSchema = Schema.Struct({
  id: Schema.String,
  blobKey: Schema.String,
  byteCount: Schema.Int,
  phone: Schema.optional(Schema.Struct({ blobKey: Schema.String, byteCount: Schema.Int })),
});

export function storedAttachmentColumns(stored: StoredAttachment) {
  return {
    id: stored.id,
    byteCount: stored.byteCount,
    bytes: null,
    blobKey: stored.blobKey,
    mp4Bytes: null,
    phoneBlobKey: stored.phone?.blobKey ?? null,
    phoneByteCount: stored.phone?.byteCount ?? null,
  };
}

export interface StoredNamedFile<Type extends string = string> {
  readonly name: string;
  readonly mediaType: Type;
  readonly stored: StoredAttachment;
}

export type WithStoredFiles<Request, Type extends string = string> = Request extends {
  readonly attachments?: unknown;
}
  ? Omit<Request, "attachments"> & { readonly attachments?: readonly StoredNamedFile<Type>[] }
  : Request;
