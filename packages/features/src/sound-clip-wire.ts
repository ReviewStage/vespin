import { itemKind, literalsReadingUnknown, readingUnknownAs } from "@repo/wire";
import { Schema as EffectSchema, Result } from "effect";
import { Base64 } from "effect/encoding";
import { AUDIO_TYPE, type AudioType, sniffAudioType } from "./audio-signature.js";
import { MAX_REQUEST_DATA_URL_BYTES } from "./request-body-limit.js";
import { wireUuidSchema } from "./service-wire.js";

export const SOUND_CLIP_SLOT = {
  FINISH: "finish",
  ASK: "ask",
} as const;

export type SoundClipSlot = (typeof SOUND_CLIP_SLOT)[keyof typeof SOUND_CLIP_SLOT];

export const soundClipSlotSchema = EffectSchema.Literals(Object.values(SOUND_CLIP_SLOT));

export const SOUND_CLIP_QUERY = { ID: "id" } as const;

export const soundIdSchema = wireUuidSchema;

export const SOUND_CLIP_TYPE = AUDIO_TYPE;

export type SoundClipType = AudioType;

export const soundClipTypeSchema = EffectSchema.Literals(Object.values(SOUND_CLIP_TYPE));

export const SOUND_CLIP_BOUNDS = {
  MAX_BYTES: MAX_REQUEST_DATA_URL_BYTES,
  MAX_NAME_CHARS: 64,
} as const;

const soundNameSchema = EffectSchema.Trim.check(
  EffectSchema.isMinLength(1),
  EffectSchema.isMaxLength(SOUND_CLIP_BOUNDS.MAX_NAME_CHARS),
);

const SOUND_CLIP_DATA_URL = /^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/u;

const isSoundClipType = EffectSchema.is(soundClipTypeSchema);

export interface SoundClip {
  readonly contentType: SoundClipType;
  readonly bytes: Uint8Array;
}

export function soundClipOfDataUrl(text: string): SoundClip | undefined {
  const [, contentType, base64] = SOUND_CLIP_DATA_URL.exec(text) ?? [];

  if (contentType === undefined || base64 === undefined || !isSoundClipType(contentType)) {
    return undefined;
  }

  const bytes = Base64.decode(base64);

  if (Result.isFailure(bytes) || sniffAudioType(bytes.success) !== contentType) return undefined;

  return { contentType, bytes: bytes.success };
}

const soundClipDataUrlSchema = EffectSchema.String.check(
  EffectSchema.makeFilter((text: string) => {
    const clip = soundClipOfDataUrl(text);

    return clip !== undefined && clip.bytes.length <= SOUND_CLIP_BOUNDS.MAX_BYTES;
  }),
);

const soundSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  name: EffectSchema.String,
  sha256: EffectSchema.String,
});

export type Sound = typeof soundSchema.Type;

export const UNSAVED_SOUND_SHA256 = "";

export function soundSaved(sound: Sound): boolean {
  return sound.sha256 !== UNSAVED_SOUND_SHA256;
}

export const soundAddRequestSchema = EffectSchema.Struct({
  name: soundNameSchema,
  clip: soundClipDataUrlSchema,
  slot: EffectSchema.optionalKey(soundClipSlotSchema),
});

export const soundAddAnswerSchema = EffectSchema.Struct({ sound: soundSchema });

export const soundRenameRequestSchema = EffectSchema.Struct({
  id: soundIdSchema,
  name: soundNameSchema,
});

export const soundStateSchema = EffectSchema.Struct({
  sound: EffectSchema.NullOr(soundSchema),
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export const soundChoiceRequestSchema = EffectSchema.Struct({
  slot: soundClipSlotSchema,
  id: EffectSchema.NullOr(soundIdSchema),
});

export const soundChoiceAnswerSchema = EffectSchema.Struct({
  slot: literalsReadingUnknown(Object.values(SOUND_CLIP_SLOT), SOUND_CLIP_SLOT.FINISH),
  id: EffectSchema.NullOr(EffectSchema.String),
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export const soundClipAnswerSchema = EffectSchema.Struct({
  clip: readingUnknownAs(
    EffectSchema.NullOr(
      EffectSchema.Struct({
        contentType: itemKind(soundClipTypeSchema),
        base64: EffectSchema.String,
        sha256: EffectSchema.String,
      }),
    ),
    null,
  ),
});
