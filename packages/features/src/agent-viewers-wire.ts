import { Schema as EffectSchema } from "effect";
import { wireUuidSchema } from "./service-wire.js";

export const AGENT_VIEWING = {
  WINDOW_MS: 60_000,
  BEAT_EVERY_MS: 30_000,
} as const;

const agentViewerSchema = EffectSchema.Struct({
  userId: EffectSchema.String,
  seenAt: EffectSchema.Number,
});

export const agentViewersAnswerSchema = EffectSchema.Struct({
  agentId: wireUuidSchema,
  viewers: EffectSchema.Array(agentViewerSchema),
});
