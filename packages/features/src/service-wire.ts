import { DAY_MS } from "@repo/runtime/vocabulary";
import { QUEUED_WRITE_REPLAYED_FOR_MS } from "@repo/sync/replay-age";
import {
  chosenIdSchema,
  countedNumber,
  EXCESS_KEYS,
  HOSTED_API_ERROR,
  type HostedApiError,
  isWireUuid,
  WIRE_UUID_LENGTH,
  wireUuidSchema,
} from "@repo/wire";
import { readEither, verbatimJsonSchema } from "@repo/wire/effect";
import { Schema as EffectSchema, SchemaTransformation } from "effect";

export {
  chosenIdSchema,
  countedNumber,
  HOSTED_API_ERROR,
  type HostedApiError,
  isWireUuid,
  WIRE_UUID_LENGTH,
  wireUuidSchema,
};

export const IDEMPOTENCY_KEY = {
  HEADER: "idempotency-key",
  MAX_LENGTH: 255,
  REPLAYED_FOR_MS: QUEUED_WRITE_REPLAYED_FOR_MS,
  RECEIPT_KEPT_MS: Math.max(30 * DAY_MS, 4 * QUEUED_WRITE_REPLAYED_FOR_MS),
} as const;

const HOSTED_API_ERROR_NAMES = Object.values(HOSTED_API_ERROR);

export const LATEST_INSTANT = 8_640_000_000_000_000;

export const readServiceAnswer = <S extends EffectSchema.ConstraintDecoder<unknown>>(schema: S) =>
  readEither(schema, { excess: EXCESS_KEYS.DROP });

export const hostedQuotaSchema = EffectSchema.Struct({
  used: countedNumber,
  limit: countedNumber,
  resetsAt: countedNumber,
});

export type HostedQuota = typeof hostedQuotaSchema.Type;

function trimmedEnum<const Member extends string>(members: readonly Member[]) {
  return verbatimJsonSchema(
    EffectSchema.Trim.pipe(
      EffectSchema.decodeTo(
        EffectSchema.Literals(members),
        SchemaTransformation.passthroughSupertype(),
      ),
    ),
    { type: "string", enum: members },
  );
}

const hostedErrorRecord = EffectSchema.Struct({ error: trimmedEnum(HOSTED_API_ERROR_NAMES) });

export const hostedErrorSchema = hostedErrorRecord.pipe(
  EffectSchema.decodeTo(
    EffectSchema.Literals(HOSTED_API_ERROR_NAMES),
    SchemaTransformation.transform({
      decode: (answer) => answer.error,
      encode: (error) => ({ error }),
    }),
  ),
);

export const memberRefSchema = EffectSchema.Struct({
  userId: EffectSchema.String,
  name: EffectSchema.String,
});
