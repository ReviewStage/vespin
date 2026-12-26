import { VOICE_BOUNDS } from "@repo/wire/voice";
import { Schema as EffectSchema } from "effect";
import { managerFaceSchema } from "./manager-face.js";
import { modelProviderSchema } from "./models-wire.js";

export { VOICE_BOUNDS, voiceSessionRequestSchema } from "@repo/wire/voice";

export const VOICE_CALL_STAGE = {
  CONNECTING: "connecting",
  LIVE: "live",
  ENDING: "ending",
} as const;

export type VoiceCallStage = (typeof VOICE_CALL_STAGE)[keyof typeof VOICE_CALL_STAGE];

const cardText = EffectSchema.String.check(EffectSchema.isMaxLength(VOICE_BOUNDS.MAX_CARD_CHARS));

export const STANDING_SHARE_SURFACE = {
  WINDOW: "window",
  SCREEN: "screen",
  TAB: "tab",
} as const;

export type StandingShareSurface =
  (typeof STANDING_SHARE_SURFACE)[keyof typeof STANDING_SHARE_SURFACE];

const standingShareSchema = EffectSchema.Struct({
  surface: EffectSchema.Literals(Object.values(STANDING_SHARE_SURFACE)),
  name: EffectSchema.optionalKey(cardText),
});

export type StandingShare = typeof standingShareSchema.Type;

export const standingCallSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  taskId: EffectSchema.NullOr(EffectSchema.String),
  agentName: cardText,
  provider: EffectSchema.optionalKey(modelProviderSchema),
  face: EffectSchema.optionalKey(managerFaceSchema),
  taskName: EffectSchema.optionalKey(cardText),
  stage: EffectSchema.Literals(Object.values(VOICE_CALL_STAGE)),
  microphoneMuted: EffectSchema.Boolean,
  speakerMuted: EffectSchema.Boolean,
  agent: EffectSchema.optionalKey(
    EffectSchema.Struct({ action: EffectSchema.optionalKey(cardText) }),
  ),
  share: EffectSchema.optionalKey(standingShareSchema),
});

export type StandingCall = typeof standingCallSchema.Type;

export const SHARE_PICK_SOURCE_KIND = {
  WINDOW: "window",
  DISPLAY: "display",
} as const;

const sharePickSourceSchema = EffectSchema.Struct({
  id: cardText,
  kind: EffectSchema.Literals(Object.values(SHARE_PICK_SOURCE_KIND)),
  name: cardText,
  thumbnail: EffectSchema.optionalKey(EffectSchema.String),
});

export type SharePickSource = typeof sharePickSourceSchema.Type;

export const sharePickerOfferSchema = EffectSchema.Struct({
  pickId: cardText,
  agentName: cardText,
  sources: EffectSchema.Array(sharePickSourceSchema),
});

export type SharePickerOffer = typeof sharePickerOfferSchema.Type;

export const sharePickSchema = EffectSchema.Struct({
  pickId: cardText,
  sourceId: EffectSchema.NullOr(cardText),
});

export type SharePick = typeof sharePickSchema.Type;

export const VOICE_CALL_PRESS = {
  MICROPHONE: "microphone",
  SPEAKER: "speaker",
  END: "end",
  OPEN: "open",
  STOP_SHARING: "stop-sharing",
} as const;

export const voiceCallPressSchema = EffectSchema.Union([
  EffectSchema.Struct({
    press: EffectSchema.Literals([VOICE_CALL_PRESS.MICROPHONE, VOICE_CALL_PRESS.SPEAKER]),
    muted: EffectSchema.Boolean,
  }),
  EffectSchema.Struct({
    press: EffectSchema.Literals([
      VOICE_CALL_PRESS.END,
      VOICE_CALL_PRESS.OPEN,
      VOICE_CALL_PRESS.STOP_SHARING,
    ]),
  }),
]);

export type VoiceCallPress = typeof voiceCallPressSchema.Type;
