export {
  AGENT_ATTACHMENT_TYPE,
  type AgentAttachmentType,
  INBOX_IMAGE_TYPE,
  type InboxImageType,
} from "./attachment-type.js";

export { AUDIO_TYPE, type AudioType, sniffAudioType } from "./audio-signature.js";

export { isStillGif } from "./gif-frames.js";

export {
  base64PictureSize,
  type ImageDimensions,
  imageDimensions,
  PICTURE_TYPE,
  SIGNATURE_BYTES,
  sniffImageType,
  sniffPictureType,
} from "./image-signature.js";

export {
  type MeasuredMedia,
  measuredMedia,
  sniffMediaType,
  startsLikePdf,
} from "./media-signature.js";

export {
  CONVERSATION_MEDIA_TYPE,
  type ConversationMediaType,
  isAudioType,
  isPlayedType,
  isVideoType,
} from "./media-type.js";

export { FUNCTION_BODY_LIMIT_BYTES, MAX_REQUEST_DATA_URL_BYTES } from "./request-body-limit.js";

export {
  joinedBytes,
  MAX_MEDIA_FILE_BYTES,
  MP4_TYPE,
  mp4Dimensions,
  mp4IsSoundOnly,
  mp4Skeleton,
  PLAYABLE_VIDEO_TYPE,
  type PlayableVideoType,
  playableVideoTypeSchema,
  recordingHasSound,
  streamableMp4,
  WEBM_TYPE,
  webmDimensions,
  webmSkeleton,
} from "./video-signature.js";
