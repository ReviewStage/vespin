import { Schema as EffectSchema } from "effect";
import { managerFaceSchema } from "./manager-face.js";
import { modelProviderSchema } from "./models-wire.js";
import { wireUuidSchema } from "./service-wire.js";
import { LiveVoiceSchema } from "./voices.js";

export const VOICE_BOUNDS = {
  MAX_SDP_CHARS: 32_000,
  MAX_CARD_CHARS: 1_000,
} as const;

export const VOICE_CALL_STAGE = {
  CONNECTING: "connecting",
  LIVE: "live",
  ENDING: "ending",
} as const;

export type VoiceCallStage = (typeof VOICE_CALL_STAGE)[keyof typeof VOICE_CALL_STAGE];

const cardText = EffectSchema.String.check(EffectSchema.isMaxLength(VOICE_BOUNDS.MAX_CARD_CHARS));

const STANDING_SHARE_STAGE = {
  STARTING: "starting",
  SHARING: "sharing",
} as const;

export const STANDING_SHARE_SURFACE = {
  WINDOW: "window",
  SCREEN: "screen",
  TAB: "tab",
} as const;

export type StandingShareSurface =
  (typeof STANDING_SHARE_SURFACE)[keyof typeof STANDING_SHARE_SURFACE];

const standingShareSchema = EffectSchema.Struct({
  stage: EffectSchema.Literals(Object.values(STANDING_SHARE_STAGE)),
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

export const SHARE_PICKER_BOUNDS = {
  MAX_SOURCES: 64,
  MAX_IMAGE_CHARS: 1_048_576,
} as const;

export const SHARE_PICK_SOURCE_KIND = {
  WINDOW: "window",
  DISPLAY: "display",
} as const;

export type SharePickSourceKind =
  (typeof SHARE_PICK_SOURCE_KIND)[keyof typeof SHARE_PICK_SOURCE_KIND];

const pickerImage = EffectSchema.String.check(
  EffectSchema.isMaxLength(SHARE_PICKER_BOUNDS.MAX_IMAGE_CHARS),
  EffectSchema.isPattern(/^data:image\/png;base64,[A-Za-z0-9+/]*={0,2}$/u),
);

const sharePickSourceSchema = EffectSchema.Struct({
  id: cardText,
  kind: EffectSchema.Literals(Object.values(SHARE_PICK_SOURCE_KIND)),
  name: cardText,
  thumbnail: EffectSchema.optionalKey(pickerImage),
  icon: EffectSchema.optionalKey(pickerImage),
});

export type SharePickSource = typeof sharePickSourceSchema.Type;

export const sharePickerOfferSchema = EffectSchema.Struct({
  pickId: cardText,
  agentName: cardText,
  sources: EffectSchema.Array(sharePickSourceSchema).check(
    EffectSchema.isMaxLength(SHARE_PICKER_BOUNDS.MAX_SOURCES),
  ),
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

export const voiceSessionRequestSchema = EffectSchema.Struct({
  agentId: wireUuidSchema,
  voice: LiveVoiceSchema,
  sdp: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(VOICE_BOUNDS.MAX_SDP_CHARS),
  ),
});

export const voiceSessionAnswerSchema = EffectSchema.Struct({
  callId: wireUuidSchema,
  sdp: EffectSchema.String,
  video: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});
