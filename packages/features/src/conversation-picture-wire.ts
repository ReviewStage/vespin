import { LEGACY_APP_WORD, type WireBoundaryInput } from "@repo/wire";
import type { ProviderMetadata } from "ai";
import { Schema as EffectSchema, Option } from "effect";
import { AUDIO_TYPE, type AudioType } from "./audio-signature.js";
import { INBOX_IMAGE_TYPE } from "./inbox-wire.js";
import { recordingComparisonSchema, recordingMarksReadSchema } from "./recording-wire.js";
import { MP4_TYPE, WEBM_TYPE } from "./video-signature.js";

export const CONVERSATION_PICTURE_BOUNDS = {
  MAX_IMAGE_BYTES: 4_000_000,
  MAX_PER_CALL: 20,
} as const;

export const PICTURE_OMISSION = {
  TOO_LARGE: "too-large",
  LIMIT: "limit",
  UNSUPPORTED: "unsupported",
} as const;

export type PictureOmission = (typeof PICTURE_OMISSION)[keyof typeof PICTURE_OMISSION];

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

export const MEDIA_EXTENSION = {
  [CONVERSATION_MEDIA_TYPE.PNG]: "png",
  [CONVERSATION_MEDIA_TYPE.JPEG]: "jpg",
  [CONVERSATION_MEDIA_TYPE.WEBP]: "webp",
  [CONVERSATION_MEDIA_TYPE.WEBM]: "webm",
  [CONVERSATION_MEDIA_TYPE.MP4]: "mp4",
  [CONVERSATION_MEDIA_TYPE.WAV]: "wav",
  [CONVERSATION_MEDIA_TYPE.MP3]: "mp3",
  [CONVERSATION_MEDIA_TYPE.M4A]: "m4a",
  [CONVERSATION_MEDIA_TYPE.AAC]: "aac",
  [CONVERSATION_MEDIA_TYPE.OGG]: "ogg",
} as const satisfies Record<ConversationMediaType, string>;

export const PLAYED_EXTENSION: ReadonlyMap<string, string> = new Map(
  Object.entries(MEDIA_EXTENSION).filter(([type]) => isPlayedType(type)),
);

export function mediaTypeOf(header: string | undefined): string | undefined {
  return header?.split(";")[0]?.trim().toLowerCase();
}

export const conversationMediaTypeSchema = EffectSchema.Literals(
  Object.values(CONVERSATION_MEDIA_TYPE),
);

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

export const keptPictureSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  mediaType: conversationMediaTypeSchema,
  width: EffectSchema.Number,
  height: EffectSchema.Number,
  byteCount: EffectSchema.Number,
  marks: EffectSchema.optionalKey(recordingMarksReadSchema),
  comparison: EffectSchema.optionalKey(recordingComparisonSchema),
});

export type KeptPicture = typeof keptPictureSchema.Type;

export const KEPT_IMAGE_PROVIDER_KEY = "app";

export function withKeptPictures(
  metadata: ProviderMetadata | undefined,
  pictures: readonly KeptPicture[],
): ProviderMetadata {
  return {
    ...metadata,
    [KEPT_IMAGE_PROVIDER_KEY]: {
      ...metadata?.[KEPT_IMAGE_PROVIDER_KEY],
      pictures: pictures.map((picture) => ({
        ...picture,
        ...(picture.marks === undefined
          ? undefined
          : { marks: picture.marks.map((mark) => ({ ...mark })) }),
        ...(picture.comparison === undefined
          ? undefined
          : {
              comparison: {
                ...picture.comparison,
                ...(picture.comparison.beforeMarks === undefined
                  ? undefined
                  : { beforeMarks: picture.comparison.beforeMarks.map((mark) => ({ ...mark })) }),
              },
            }),
      })),
    },
  };
}

const keptPicturesMetadataSchema = EffectSchema.Struct({
  [KEPT_IMAGE_PROVIDER_KEY]: EffectSchema.Struct({
    pictures: EffectSchema.Array(keptPictureSchema),
  }),
});

const readKeptPicturesMetadata = EffectSchema.decodeUnknownOption(keptPicturesMetadataSchema);

export function keptPicturesOf(
  resultProviderMetadata: WireBoundaryInput,
): readonly KeptPicture[] | undefined {
  return Option.getOrUndefined(
    Option.map(
      readKeptPicturesMetadata(resultProviderMetadata),
      (read) => read[KEPT_IMAGE_PROVIDER_KEY].pictures,
    ),
  );
}

const keptImageSchema = EffectSchema.Union([
  EffectSchema.Struct({
    attachmentId: EffectSchema.String,
    width: EffectSchema.optionalKey(EffectSchema.Number),
    height: EffectSchema.optionalKey(EffectSchema.Number),
  }),
  EffectSchema.Struct({ omitted: EffectSchema.Literals(Object.values(PICTURE_OMISSION)) }),
]);

const keptImageMetadataSchema = EffectSchema.Union([
  EffectSchema.Struct({ [KEPT_IMAGE_PROVIDER_KEY]: keptImageSchema }),
  EffectSchema.Struct({ [LEGACY_APP_WORD]: keptImageSchema }),
]);

const readKeptImageMetadata = EffectSchema.decodeUnknownOption(keptImageMetadataSchema);

export function keptImageMetadataOf(
  providerMetadata: WireBoundaryInput,
): typeof keptImageSchema.Type | undefined {
  const read = Option.getOrUndefined(readKeptImageMetadata(providerMetadata));

  if (read === undefined) return undefined;

  return KEPT_IMAGE_PROVIDER_KEY in read ? read[KEPT_IMAGE_PROVIDER_KEY] : read[LEGACY_APP_WORD];
}

export function keptPictureIdOf(providerMetadata: WireBoundaryInput): string | undefined {
  const kept = keptImageMetadataOf(providerMetadata);

  return kept !== undefined && "attachmentId" in kept ? kept.attachmentId : undefined;
}

export interface KeptPictureSize {
  readonly width: number;
  readonly height: number;
}

export function keptPictureSizeOf(
  providerMetadata: WireBoundaryInput,
): KeptPictureSize | undefined {
  const kept = keptImageMetadataOf(providerMetadata);

  if (kept === undefined || !("attachmentId" in kept)) return undefined;
  const { width, height } = kept;

  if (width === undefined || height === undefined || width <= 0 || height <= 0) return undefined;

  return { width, height };
}
