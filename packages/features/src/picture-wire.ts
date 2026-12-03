import { Schema as EffectSchema, Result } from "effect";
import { Base64 } from "effect/encoding";
import { AGENT_BOUNDS } from "./agent-wire.js";
import { AUDIO_TYPE } from "./audio-signature.js";
import { isPlayedType } from "./conversation-picture-wire.js";
import { INBOX_IMAGE_TYPE, type InboxImageType } from "./inbox-wire.js";
import { measuredMedia, sniffMediaType } from "./media-signature.js";
import { MAX_REQUEST_DATA_URL_BYTES } from "./request-body-limit.js";
import { MAX_VIDEO_BYTES, MP4_TYPE, WEBM_TYPE } from "./video-signature.js";

export const PICTURE_TYPE = INBOX_IMAGE_TYPE;

export type PictureType = InboxImageType;

export const pictureTypeSchema = EffectSchema.Literals(Object.values(PICTURE_TYPE));

export const PICTURE_MEDIA_TYPE = {
  ...PICTURE_TYPE,
  WEBM: WEBM_TYPE,
  MP4: MP4_TYPE,
  ...AUDIO_TYPE,
} as const;

type PictureMediaType = (typeof PICTURE_MEDIA_TYPE)[keyof typeof PICTURE_MEDIA_TYPE];

export const pictureMediaTypeSchema = EffectSchema.Literals(Object.values(PICTURE_MEDIA_TYPE));

export const PICTURE_BOUNDS = {
  MAX_BYTES: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  MAX_SENT_VIDEO_BYTES: MAX_REQUEST_DATA_URL_BYTES,
} as const;

const PICTURE_DATA_URL = /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/u;

const isPictureMediaType = EffectSchema.is(pictureMediaTypeSchema);

export interface Picture {
  readonly contentType: PictureMediaType;
  readonly bytes: Uint8Array;
}

export function isPlayedPicture(picture: Picture): boolean {
  return isPlayedType(picture.contentType);
}

export function pictureOfDataUrl(text: string): Picture | undefined {
  const [, contentType, base64] = PICTURE_DATA_URL.exec(text) ?? [];

  if (contentType === undefined || base64 === undefined || !isPictureMediaType(contentType)) {
    return undefined;
  }

  const bytes = Base64.decode(base64);

  if (Result.isFailure(bytes)) return undefined;
  const sniffed = sniffMediaType(bytes.success);

  const read =
    sniffed === undefined || !isPlayedType(sniffed)
      ? sniffed
      : measuredMedia(bytes.success, sniffed)?.contentType;

  return read === contentType ? { contentType, bytes: bytes.success } : undefined;
}

function sentBytesOf(picture: Picture): number {
  return isPlayedPicture(picture) ? PICTURE_BOUNDS.MAX_SENT_VIDEO_BYTES : PICTURE_BOUNDS.MAX_BYTES;
}

export const pictureDataUrlSchema = EffectSchema.String.check(
  EffectSchema.makeFilter((text: string) => {
    const picture = pictureOfDataUrl(text);

    return picture !== undefined && picture.bytes.length <= sentBytesOf(picture);
  }),
);
