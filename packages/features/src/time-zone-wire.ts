import { Schema as EffectSchema } from "effect";
import { timeZoneSchema } from "./date-mention.js";

export const timeZoneWriteSchema = EffectSchema.Struct({
  timeZone: timeZoneSchema,
});

export const timeZoneDoneAnswerSchema = EffectSchema.Struct({
  done: EffectSchema.Literal(true),
});

export type TimeZoneDoneAnswer = typeof timeZoneDoneAnswerSchema.Type;
