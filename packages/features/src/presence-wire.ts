import { Schema as EffectSchema } from "effect";

export const PRESENCE = {
  WINDOW_MS: 2 * 60_000,
  BEAT_EVERY_MS: 30_000,
} as const;

export const presenceDoneAnswerSchema = EffectSchema.Struct({
  done: EffectSchema.Literal(true),
});

export type PresenceDoneAnswer = typeof presenceDoneAnswerSchema.Type;
