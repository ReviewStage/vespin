import { AUDIO_TYPE } from "./audio-signature.js";
import { MP4_TYPE, WEBM_TYPE } from "./video-signature.js";

export const AGENT_ATTACHMENT_TYPE = {
  PNG: "image/png",
  JPEG: "image/jpeg",
  WEBP: "image/webp",
  GIF: "image/gif",
  PDF: "application/pdf",
  TEXT: "text/plain",
  WEBM: WEBM_TYPE,
  MP4: MP4_TYPE,
  ...AUDIO_TYPE,
  OTHER: "application/octet-stream",
} as const;

export type AgentAttachmentType =
  (typeof AGENT_ATTACHMENT_TYPE)[keyof typeof AGENT_ATTACHMENT_TYPE];

export const INBOX_IMAGE_TYPE = {
  PNG: AGENT_ATTACHMENT_TYPE.PNG,
  JPEG: AGENT_ATTACHMENT_TYPE.JPEG,
  WEBP: AGENT_ATTACHMENT_TYPE.WEBP,
} as const;

export type InboxImageType = (typeof INBOX_IMAGE_TYPE)[keyof typeof INBOX_IMAGE_TYPE];
