import { INBOX_IMAGE_TYPE } from "./attachment-type.js";
import { AUDIO_TYPE, type AudioType } from "./audio-signature.js";
import { MP4_TYPE, WEBM_TYPE } from "./video-signature.js";

export const CONVERSATION_MEDIA_TYPE = {
  ...INBOX_IMAGE_TYPE,
  WEBM: WEBM_TYPE,
  MP4: MP4_TYPE,
  ...AUDIO_TYPE,
} as const;

const VIDEO_TYPES: ReadonlySet<string> = new Set([
  CONVERSATION_MEDIA_TYPE.WEBM,
  CONVERSATION_MEDIA_TYPE.MP4,
]);

const AUDIO_TYPES: ReadonlySet<string> = new Set(Object.values(AUDIO_TYPE));

export type ConversationMediaType =
  (typeof CONVERSATION_MEDIA_TYPE)[keyof typeof CONVERSATION_MEDIA_TYPE];

export function isVideoType(
  mediaType: string,
): mediaType is typeof CONVERSATION_MEDIA_TYPE.WEBM | typeof CONVERSATION_MEDIA_TYPE.MP4 {
  return VIDEO_TYPES.has(mediaType);
}

export function isPlayedType(
  mediaType: string,
): mediaType is
  | typeof CONVERSATION_MEDIA_TYPE.WEBM
  | typeof CONVERSATION_MEDIA_TYPE.MP4
  | AudioType {
  return isVideoType(mediaType) || isAudioType(mediaType);
}

export function isAudioType(mediaType: string): mediaType is AudioType {
  return AUDIO_TYPES.has(mediaType);
}
