import { DateTime, Schema as EffectSchema, Option } from "effect";
import { wireRefusal } from "../effect/json-schema.js";
import { SCHEMA_REFUSAL } from "../schema-vocabulary.js";

const MAX_ZONE_CHARS = 64;

const timeZoneSchema = EffectSchema.String.check(
  EffectSchema.isMaxLength(MAX_ZONE_CHARS),
  EffectSchema.makeFilter(
    (zone) => Option.isSome(DateTime.zoneMakeNamed(zone)),
    wireRefusal(SCHEMA_REFUSAL.MALFORMED),
  ),
);

export const timeZoneWriteSchema = EffectSchema.Struct({
  timeZone: timeZoneSchema,
});

export const timeZoneDoneAnswerSchema = EffectSchema.Struct({
  done: EffectSchema.Literal(true),
});

export type TimeZoneDoneAnswer = typeof timeZoneDoneAnswerSchema.Type;
