import { Schema as EffectSchema } from "effect";
import { AGENT_ATTACHMENT_TYPE, type AgentAttachmentType } from "../media/attachment-type.js";
import { AUDIO_TYPE } from "../media/audio-signature.js";
import { isStillGif } from "../media/gif-frames.js";
import { MAX_MEDIA_FILE_BYTES } from "../media/video-signature.js";
import { AGENT_BOUNDS } from "./agent-bounds.js";

const PLAYED_ATTACHMENT_TYPES: ReadonlySet<string> = new Set([
  AGENT_ATTACHMENT_TYPE.WEBM,
  AGENT_ATTACHMENT_TYPE.MP4,
  ...Object.values(AUDIO_TYPE),
]);

const AGENT_ATTACHMENT_BYTES = {
  [AGENT_ATTACHMENT_TYPE.PNG]: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  [AGENT_ATTACHMENT_TYPE.JPEG]: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  [AGENT_ATTACHMENT_TYPE.WEBP]: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  [AGENT_ATTACHMENT_TYPE.GIF]: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  [AGENT_ATTACHMENT_TYPE.PDF]: AGENT_BOUNDS.MAX_PDF_BYTES,
  [AGENT_ATTACHMENT_TYPE.TEXT]: AGENT_BOUNDS.MAX_TEXT_BYTES,
  [AGENT_ATTACHMENT_TYPE.WEBM]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.MP4]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.WAV]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.MP3]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.M4A]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.AAC]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.OGG]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.OTHER]: AGENT_BOUNDS.MAX_FILE_BYTES,
} as const satisfies Record<AgentAttachmentType, number>;

export function base64Chars(bytes: number): number {
  return 4 * Math.ceil(bytes / 3);
}

export const MAXIMUM_ATTACHMENTS_BODY_BYTES =
  base64Chars(AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES) +
  AGENT_BOUNDS.MAX_ATTACHMENTS * (6 * AGENT_BOUNDS.MAX_ATTACHMENT_NAME_CHARS + 128);

export function base64Bytes(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;

  return Math.floor((base64.length * 3) / 4) - padding;
}

const ONE_LINE_PATTERN = /^[^\r\n]*$/u;

const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/u;

function bytesOf(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

function spellsUtf8(base64: string): boolean {
  try {
    const bytes = bytesOf(base64);
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);

    return true;
  } catch {
    return false;
  }
}

function spellsStillGif(base64: string): boolean {
  try {
    return isStillGif(bytesOf(base64));
  } catch {
    return false;
  }
}

function attachmentIsReadable(attachment: {
  readonly mediaType: AgentAttachmentType;
  readonly data: string;
}): boolean {
  if (attachment.data.length > base64Chars(AGENT_ATTACHMENT_BYTES[attachment.mediaType])) {
    return false;
  }

  if (attachment.mediaType === AGENT_ATTACHMENT_TYPE.GIF) return spellsStillGif(attachment.data);

  if (PLAYED_ATTACHMENT_TYPES.has(attachment.mediaType)) return attachment.data.length % 4 === 0;

  return attachment.mediaType !== AGENT_ATTACHMENT_TYPE.TEXT || spellsUtf8(attachment.data);
}

const attachmentNameSchema = EffectSchema.Trim.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_ATTACHMENT_NAME_CHARS),
  EffectSchema.isPattern(ONE_LINE_PATTERN),
);

export const agentAttachmentSchema = EffectSchema.Struct({
  name: attachmentNameSchema,
  mediaType: EffectSchema.Literals(Object.values(AGENT_ATTACHMENT_TYPE)),
  data: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isPattern(BASE64_PATTERN),
  ),
}).check(EffectSchema.makeFilter(attachmentIsReadable));

export type AgentAttachment = typeof agentAttachmentSchema.Type;

export const UPLOADED_ATTACHMENT_TYPES = [
  AGENT_ATTACHMENT_TYPE.PNG,
  AGENT_ATTACHMENT_TYPE.JPEG,
  AGENT_ATTACHMENT_TYPE.WEBP,
  AGENT_ATTACHMENT_TYPE.GIF,
  AGENT_ATTACHMENT_TYPE.WEBM,
  AGENT_ATTACHMENT_TYPE.MP4,
  ...Object.values(AUDIO_TYPE),
] as const;

export type UploadedAttachmentType = (typeof UPLOADED_ATTACHMENT_TYPES)[number];

const UPLOADED_IMAGE_TYPES: ReadonlySet<string> = new Set([
  AGENT_ATTACHMENT_TYPE.PNG,
  AGENT_ATTACHMENT_TYPE.JPEG,
  AGENT_ATTACHMENT_TYPE.WEBP,
  AGENT_ATTACHMENT_TYPE.GIF,
]);

export function isUploadedImageType(mediaType: string): mediaType is UploadedAttachmentType {
  return UPLOADED_IMAGE_TYPES.has(mediaType);
}

export function uploadedMaxBytes(mediaType: UploadedAttachmentType): number {
  return isUploadedImageType(mediaType) ? AGENT_BOUNDS.MAX_IMAGE_BYTES : MAX_MEDIA_FILE_BYTES;
}

const UPLOAD_TOKEN_CHARS = 2_048;

export const uploadedAttachmentTypeSchema = EffectSchema.Literals(UPLOADED_ATTACHMENT_TYPES);

export const uploadedByteCountSchema = EffectSchema.Int.check(
  EffectSchema.isBetween({ minimum: 1, maximum: MAX_MEDIA_FILE_BYTES }),
);

export const withinUploadedTypeBytes = EffectSchema.makeFilter(
  (file: { readonly mediaType: UploadedAttachmentType; readonly byteCount: number }) =>
    file.byteCount <= uploadedMaxBytes(file.mediaType),
);

const uploadedAttachmentSchema: EffectSchema.Codec<UploadedAttachment> = EffectSchema.Struct({
  name: attachmentNameSchema,
  mediaType: uploadedAttachmentTypeSchema,
  upload: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(UPLOAD_TOKEN_CHARS),
  ),
  byteCount: uploadedByteCountSchema,
}).check(withinUploadedTypeBytes);

export type UploadedAttachment = {
  readonly name: string;
  readonly mediaType: UploadedAttachmentType;
  readonly upload: string;
  readonly byteCount: number;
};

export type MessageAttachment = AgentAttachment | UploadedAttachment;

export function isUploadedAttachment(file: MessageAttachment): file is UploadedAttachment {
  return "upload" in file;
}

export function inlineAttachmentsOf(
  files: readonly MessageAttachment[],
): readonly AgentAttachment[] {
  return files.filter((file): file is AgentAttachment => !isUploadedAttachment(file));
}

function inlineBytesOf(attachments: readonly MessageAttachment[]): number {
  return inlineAttachmentsOf(attachments).reduce(
    (sum, attachment) => sum + base64Bytes(attachment.data),
    0,
  );
}

const withinAttachmentBounds = [
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_ATTACHMENTS),
  EffectSchema.makeFilter(
    (attachments: readonly MessageAttachment[]) =>
      inlineBytesOf(attachments) <= AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES,
  ),
] as const;

export const messageAttachmentsSchema: EffectSchema.Codec<readonly MessageAttachment[]> =
  EffectSchema.Array(EffectSchema.Union([agentAttachmentSchema, uploadedAttachmentSchema])).check(
    ...withinAttachmentBounds,
  );

export const messageWordsSchema = EffectSchema.Trim.check(
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_MESSAGE_CHARS),
);

export function hasWordsOrFiles(
  words: string,
  attachments: readonly MessageAttachment[] | undefined,
): boolean {
  return words !== "" || (attachments ?? []).length > 0;
}

export function carriesFiles(
  words: string | undefined,
  attachments: readonly MessageAttachment[] | undefined,
): boolean {
  return words === undefined ? attachments === undefined : hasWordsOrFiles(words, attachments);
}

export const agentAttachmentsSchema = EffectSchema.Array(agentAttachmentSchema).check(
  ...withinAttachmentBounds,
);
