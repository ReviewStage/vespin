import { Schema as EffectSchema } from "effect";
import { wireUuidSchema } from "../wire-uuid.js";
import { LiveVoiceSchema } from "./voices.js";

export const VOICE_BOUNDS = {
  MAX_SDP_CHARS: 32_000,
  MAX_CARD_CHARS: 1_000,
} as const;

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
});
