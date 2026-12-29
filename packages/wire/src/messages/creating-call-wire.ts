import { Schema as EffectSchema } from "effect";
import { WireValueSchema } from "../json.js";

const creatingCallSchema = EffectSchema.Struct({
  tool: EffectSchema.String,
  input: WireValueSchema,
});

export type CreatingCall = typeof creatingCallSchema.Type;

export const creatingCallAnswerSchema = EffectSchema.Union([
  EffectSchema.Struct({ call: creatingCallSchema }),
  EffectSchema.Struct({ uncalled: EffectSchema.Literal(true) }),
]);
