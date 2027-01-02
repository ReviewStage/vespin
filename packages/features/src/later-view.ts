import { laterChangeRequestSchema, laterPutRequestSchema } from "@repo/wire/later";
import { Schema as EffectSchema } from "effect";
import { operationsContract } from "./contract/operations.js";
import { answerView } from "./hosted-failure.js";

const laterContract = operationsContract.later;

export const laterPutParamsSchema = laterPutRequestSchema;

export type LaterPutParams = typeof laterPutParamsSchema.Type;

export const laterChangeParamsSchema = EffectSchema.Struct({
  id: EffectSchema.NonEmptyString,
  ...laterChangeRequestSchema.fields,
});

export type LaterChangeParams = typeof laterChangeParamsSchema.Type;

export const laterIdParamsSchema = EffectSchema.Struct({ id: EffectSchema.NonEmptyString });

export type LaterIdParams = typeof laterIdParamsSchema.Type;

export const laterWrittenViewSchema = answerView(laterContract.put);

export type LaterWrittenView = typeof laterWrittenViewSchema.Type;

export const laterRemovedViewSchema = answerView(laterContract.remove);

export type LaterRemovedView = typeof laterRemovedViewSchema.Type;
