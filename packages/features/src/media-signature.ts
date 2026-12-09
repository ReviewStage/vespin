import { AUDIO_TYPE, sniffAudioType } from "./audio-signature.js";
import {
  CONVERSATION_MEDIA_TYPE,
  type ConversationMediaType,
  isAudioType,
} from "./conversation-picture-wire.js";
import { imageDimensions, sniffImageType } from "./image-signature.js";
import { INBOX_BOUNDS, INBOX_FILE_TYPE } from "./inbox-wire.js";
import {
  joinedBytes,
  mp4Dimensions,
  mp4IsSoundOnly,
  mp4Skeleton,
  startsLikeMp4,
  startsLikeWebm,
  webmDimensions,
  webmSkeleton,
} from "./video-signature.js";

const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46, 0x2d] as const;

const SAMPLED_HEAD_BYTES = INBOX_BOUNDS.MAX_IMAGE_BYTES;

export type PostedFileType = ConversationMediaType | typeof INBOX_FILE_TYPE.PDF;

export function startsLikePdf(head: Uint8Array): boolean {
  return PDF_SIGNATURE.every((byte, index) => head[index] === byte);
}

export function sniffMediaType(head: Uint8Array): ConversationMediaType | undefined {
  if (startsLikeWebm(head)) return CONVERSATION_MEDIA_TYPE.WEBM;

  if (startsLikeMp4(head)) return CONVERSATION_MEDIA_TYPE.MP4;

  return sniffImageType(head) ?? sniffAudioType(head);
}

export function sniffPostedFileType(head: Uint8Array): PostedFileType | undefined {
  return sniffMediaType(head) ?? (startsLikePdf(head) ? INBOX_FILE_TYPE.PDF : undefined);
}

export interface MeasuredMedia<Type extends ConversationMediaType = ConversationMediaType> {
  readonly contentType: Type;
  readonly width: number;
  readonly height: number;
}

function clip<Type extends ConversationMediaType>(contentType: Type): MeasuredMedia<Type> {
  return { contentType, width: 0, height: 0 };
}

function sizeOf(bytes: Uint8Array, type: ConversationMediaType) {
  if (isAudioType(type)) return undefined;

  if (type === CONVERSATION_MEDIA_TYPE.WEBM) return webmDimensions(bytes);

  if (type === CONVERSATION_MEDIA_TYPE.MP4) return mp4Dimensions(bytes);

  return imageDimensions(bytes, type);
}

export function measuredMedia<Type extends ConversationMediaType>(
  bytes: Uint8Array,
  sniffed: Type,
): MeasuredMedia<Type | typeof AUDIO_TYPE.M4A> | undefined {
  if (isAudioType(sniffed)) return clip(sniffed);
  const size = sizeOf(bytes, sniffed);

  if (size !== undefined) return { contentType: sniffed, ...size };

  return sniffed === CONVERSATION_MEDIA_TYPE.MP4 && mp4IsSoundOnly(bytes)
    ? clip(AUDIO_TYPE.M4A)
    : undefined;
}

interface MediaSampler {
  readonly take: (chunk: Uint8Array) => void;
  readonly sample: () => Uint8Array;
}

export function mediaSampler(): MediaSampler {
  const head: Uint8Array[] = [];
  const skeletons = [mp4Skeleton(), webmSkeleton()];
  let heard = 0;

  const recognized = () => skeletons.find((each) => each.recognized());

  const take = (chunk: Uint8Array) => {
    for (const each of skeletons) each.take(chunk);
    const count = Math.min(SAMPLED_HEAD_BYTES - heard, chunk.byteLength);

    if (count > 0 && recognized() === undefined) head.push(chunk.slice(0, count));
    heard += count;
  };

  const sample = () => recognized()?.skeleton() ?? joinedBytes(head);

  return { take, sample };
}
