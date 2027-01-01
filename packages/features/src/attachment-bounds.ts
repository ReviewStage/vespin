import {
  type AgentAttachment,
  base64Bytes,
  isUploadedAttachment,
  type MessageAttachment,
} from "./agent-wire.js";
import { formatBytes } from "./number-format.js";
import { MAX_MEDIA_FILE_BYTES } from "./video-signature.js";

export const ATTACHMENT_REFUSAL = {
  TOO_LARGE: (name: string) => `${name} is too large to attach.`,
  MEDIA_TOO_LARGE: (name: string) =>
    `${name} is larger than ${formatBytes(MAX_MEDIA_FILE_BYTES)}, the most a video or audio file can be.`,
  EMPTY: (name: string) => `${name} is empty.`,
  UNREADABLE: (name: string) => `${name} couldn't be read.`,
  MOVED: (name: string) => `${name} was moved or can't be read.`,
  FULL: (most: number) => `A message can carry up to ${most} files.`,
  TOO_MUCH: "These files are too large to send together.",
  NOT_UPLOADED: (name: string) => `${name} couldn't be uploaded.`,
  NO_ROOM: (name: string) => `${name} doesn't fit in the message.`,
} as const;

export const ATTACHMENT_REFUSAL_REASON = {
  TOO_LARGE: "too_large",
  UNREADABLE: "unreadable",
  FULL: "full",
  TOO_MUCH: "too_much",
} as const;

export type AttachmentRefusalReason =
  (typeof ATTACHMENT_REFUSAL_REASON)[keyof typeof ATTACHMENT_REFUSAL_REASON];

export interface AttachmentRefused {
  readonly refusal: string;
  readonly reason: AttachmentRefusalReason;
}

export interface AttachmentBounds<File extends MessageAttachment = AgentAttachment> {
  readonly most: number;
  readonly totalBytes: number;
  readonly full: string;
  readonly fileBytes?: ((file: File) => number) | undefined;
}

export interface AttachmentsTaken<File extends MessageAttachment> {
  readonly attachments: readonly File[];
  readonly refusal: string | undefined;
  readonly reason: AttachmentRefusalReason | undefined;
}

function requestBytesOf(file: MessageAttachment): number {
  return isUploadedAttachment(file) ? 0 : base64Bytes(file.data);
}

export function takeWithinBounds<File extends MessageAttachment>(
  held: readonly File[],
  adding: readonly File[],
  bounds: AttachmentBounds<File>,
): AttachmentsTaken<File> {
  const attachments = [...held];
  let total = held.reduce((sum, each) => sum + requestBytesOf(each), 0);
  let refused: AttachmentRefused | undefined;

  for (const file of adding) {
    if (attachments.length >= bounds.most) {
      refused ??= { refusal: bounds.full, reason: ATTACHMENT_REFUSAL_REASON.FULL };
      break;
    }

    const bytes = requestBytesOf(file);

    if (bounds.fileBytes !== undefined && bytes > bounds.fileBytes(file)) {
      refused ??= {
        refusal: ATTACHMENT_REFUSAL.TOO_LARGE(file.name),
        reason: ATTACHMENT_REFUSAL_REASON.TOO_LARGE,
      };
      continue;
    }

    if (total + bytes > bounds.totalBytes) {
      refused ??= {
        refusal: ATTACHMENT_REFUSAL.TOO_MUCH,
        reason: ATTACHMENT_REFUSAL_REASON.TOO_MUCH,
      };
      continue;
    }

    attachments.push(file);
    total += bytes;
  }

  return { attachments, refusal: refused?.refusal, reason: refused?.reason };
}
