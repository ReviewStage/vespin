import {
  CONVERSATION_MEDIA_TYPE,
  type ConversationMediaType,
} from "@repo/features/conversation-picture-wire";
import { Schema } from "effect";

export const ATTACHMENT_BODY = {
  STORED: "stored",
} as const;

export type AttachmentBody = {
  readonly kind: typeof ATTACHMENT_BODY.STORED;
  readonly blobKey: string;
};

export const attachmentBodyFields = {
  blobKey: Schema.String,
} as const;

export const phoneBodyFields = {
  phoneBlobKey: Schema.NullOr(Schema.String),
} as const;

export function attachmentBodyOf(row: { readonly blobKey: string }): AttachmentBody {
  return { kind: ATTACHMENT_BODY.STORED, blobKey: row.blobKey };
}

export function phoneBodyOf(row: {
  readonly phoneBlobKey: string | null;
}): AttachmentBody | undefined {
  return row.phoneBlobKey === null
    ? undefined
    : { kind: ATTACHMENT_BODY.STORED, blobKey: row.phoneBlobKey };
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

export function storedAttachmentOfRow(row: {
  readonly id: string;
  readonly blobKey: string;
  readonly byteCount: number;
  readonly phoneBlobKey: string | null;
  readonly phoneByteCount: number | null;
}): StoredAttachment {
  return {
    id: row.id,
    blobKey: row.blobKey,
    byteCount: row.byteCount,
    ...(row.phoneBlobKey === null || row.phoneByteCount === null
      ? undefined
      : { phone: { blobKey: row.phoneBlobKey, byteCount: row.phoneByteCount } }),
  };
}

export interface PostableMedia {
  readonly contentType: ConversationMediaType;
  readonly blobKey: string;
  readonly byteCount: number;
}

export function postableMedia(
  contentType: ConversationMediaType,
  stored: Omit<StoredAttachment, "id">,
): PostableMedia {
  if (contentType === CONVERSATION_MEDIA_TYPE.WEBM && stored.phone !== undefined) {
    const { blobKey, byteCount } = stored.phone;

    return { contentType: CONVERSATION_MEDIA_TYPE.MP4, blobKey, byteCount };
  }

  return { contentType, blobKey: stored.blobKey, byteCount: stored.byteCount };
}

export function storedAttachmentColumns(stored: StoredAttachment) {
  return {
    id: stored.id,
    byteCount: stored.byteCount,
    blobKey: stored.blobKey,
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
