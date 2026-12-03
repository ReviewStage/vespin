import { Schema as EffectSchema, Result } from "effect";
import { Base64 } from "effect/encoding";
import { AGENT_BOUNDS } from "./agent-wire.js";
import { AUDIO_TYPE } from "./audio-signature.js";
import { isPlayedType } from "./conversation-picture-wire.js";
import { INBOX_IMAGE_TYPE, type InboxImageType } from "./inbox-wire.js";
import { measuredMedia, sniffMediaType } from "./media-signature.js";
import { MAX_REQUEST_DATA_URL_BYTES } from "./request-body-limit.js";
import { MAX_VIDEO_BYTES, MP4_TYPE, WEBM_TYPE } from "./video-signature.js";

/**
 * picture-wire.ts -- a picture we keep for a reader: the types it may be, its byte bounds, and the one reading of the `data:` URL a picture is sent as.
 *
 * A picture is re-encoded on the Mac to at most `PICTURE_BOUNDS.MAX_BYTES`
 * and sent as a `data:` URL of one of `PICTURE_TYPE`, as a workspace's
 * photo is; the service keeps its bytes and serves them under the type they
 * were sniffed to be. A WebM an agent recorded of what it did is kept the
 * same way, as it is, never re-encoded, and played where a picture would be
 * drawn, and so is a sound clip an agent made, played as sound. A
 * description's pictures (`description-attachment-wire.ts`) are one use;
 * nothing here names what a picture belongs to. The bytes must be the
 * image, the video, or the clip the label names, because every reader draws
 * or plays them as one. Note that `PICTURE_TYPE` stays the image types
 * alone, because a reader that hands a picture to a model as an image
 * (`look_at_picture`) must never be handed a video or a clip.
 */

/**
 * The image types a picture may be: sent as a `data:` URL of one, kept as its
 * bytes, served under it. They are the inbox's image types, the three
 * `sniffImageType` reads, which a coding agent's attachments name first.
 */
export const PICTURE_TYPE = INBOX_IMAGE_TYPE;

export type PictureType = InboxImageType;

/** An image picture's media type as the wire carries it. */
export const pictureTypeSchema = EffectSchema.Literals(Object.values(PICTURE_TYPE));

/** The types a kept picture may be: one of the images, a recording an agent made, a WebM or an H.264 MP4, or a sound clip it made, each played rather than drawn. */
export const PICTURE_MEDIA_TYPE = {
  ...PICTURE_TYPE,
  WEBM: WEBM_TYPE,
  MP4: MP4_TYPE,
  ...AUDIO_TYPE,
} as const;

type PictureMediaType = (typeof PICTURE_MEDIA_TYPE)[keyof typeof PICTURE_MEDIA_TYPE];

/** A kept picture's media type as the wire carries it: an image's, a video's, or a clip's. */
export const pictureMediaTypeSchema = EffectSchema.Literals(Object.values(PICTURE_MEDIA_TYPE));

export const PICTURE_BOUNDS = {
  /**
   * The most bytes one picture may hold, decoded: the one picture bound, the
   * message box's bound, which a screenshot the Mac re-encoded as WebP sits
   * well under.
   */
  MAX_BYTES: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  /** The most bytes one video or sound clip may hold, decoded: the bound the inbox keeps a recording under. */
  MAX_VIDEO_BYTES,
  /**
   * The most bytes one video sent as a `data:` URL may hold, decoded. Note
   * that this is under `MAX_VIDEO_BYTES`, because base64 spells three bytes
   * in four characters and the request carrying it must stay under the body
   * limit a Vercel function may be sent (`request-body-limit.ts`); a video read on the service, as an
   * agent's from its sandbox, is held to `MAX_VIDEO_BYTES` alone.
   */
  MAX_SENT_VIDEO_BYTES: MAX_REQUEST_DATA_URL_BYTES,
} as const;

/** A picture as a `data:` URL spells it: its media type, then its bytes in base64. */
const PICTURE_DATA_URL = /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/u;

const isPictureMediaType = EffectSchema.is(pictureMediaTypeSchema);

/** A picture, as its bytes under its media type: an image, a video, or a sound clip. */
export interface Picture {
  readonly contentType: PictureMediaType;
  readonly bytes: Uint8Array;
}

/** Whether a picture is a video or a sound clip, played rather than drawn, and never handed to a model as an image. */
export function isPlayedPicture(picture: Picture): boolean {
  return isPlayedType(picture.contentType);
}

/**
 * The picture a `data:` URL holds, where its type is one of
 * `PICTURE_MEDIA_TYPE` and its bytes read as that image, as a recording
 * that states its size, as an inbox post's must, or as that sound clip, an
 * MP4 that holds sound and no video read as an M4A (`measuredMedia`);
 * nothing for any other text.
 */
export function pictureOfDataUrl(text: string): Picture | undefined {
  const [, contentType, base64] = PICTURE_DATA_URL.exec(text) ?? [];

  if (contentType === undefined || base64 === undefined || !isPictureMediaType(contentType)) {
    return undefined;
  }

  const bytes = Base64.decode(base64);

  if (Result.isFailure(bytes)) return undefined;
  const sniffed = sniffMediaType(bytes.success);

  // Note that a played file's type is settled from all of its bytes, because an M4A opens as an MP4 does.
  const read =
    sniffed === undefined || !isPlayedType(sniffed)
      ? sniffed
      : measuredMedia(bytes.success, sniffed)?.contentType;

  return read === contentType ? { contentType, bytes: bytes.success } : undefined;
}

/** The most bytes a picture sent as a `data:` URL may hold: an image's bound, or a sent video's or clip's. */
function sentBytesOf(picture: Picture): number {
  return isPlayedPicture(picture) ? PICTURE_BOUNDS.MAX_SENT_VIDEO_BYTES : PICTURE_BOUNDS.MAX_BYTES;
}

/** A picture to keep, as the `data:` URL it is sent as: one `pictureOfDataUrl` reads, within its type's byte bound. */
export const pictureDataUrlSchema = EffectSchema.String.check(
  EffectSchema.makeFilter((text: string) => {
    const picture = pictureOfDataUrl(text);

    return picture !== undefined && picture.bytes.length <= sentBytesOf(picture);
  }),
);
