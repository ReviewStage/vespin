import { literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { ROUNDS_MODE } from "./chief-of-staff-rounds.js";
import { countedNumber, wireUuidSchema } from "./service-wire.js";

export const CHIEF_OF_STAFF_ROUNDS_QUERY = { AGENT_ID: "agentId" } as const;

const ROUNDS_MODES = Object.values(ROUNDS_MODE);

export const chiefOfStaffRoundsQuerySchema = EffectSchema.Struct({
  [CHIEF_OF_STAFF_ROUNDS_QUERY.AGENT_ID]: wireUuidSchema,
});

export const chiefOfStaffRoundsAnswerSchema = EffectSchema.Struct({
  mode: literalsReadingUnknown(ROUNDS_MODES, ROUNDS_MODE.DYNAMIC),
  nextRoundAt: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
  pausedUntil: EffectSchema.optionalKey(EffectSchema.NullOr(countedNumber)),
});

export type ChiefOfStaffRoundsAnswer = typeof chiefOfStaffRoundsAnswerSchema.Type;

export const chiefOfStaffRoundsPutRequestSchema = EffectSchema.Struct({
  agentId: wireUuidSchema,
  mode: EffectSchema.optionalKey(EffectSchema.Literals(ROUNDS_MODES)),
  paused: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type ChiefOfStaffRoundsPutRequest = typeof chiefOfStaffRoundsPutRequestSchema.Type;
