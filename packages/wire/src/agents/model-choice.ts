import { Schema as EffectSchema } from "effect";

export const MODEL_CHOICE_MAX_CHARS = 200;

export const CONTEXT_WINDOW = {
  STANDARD: "standard",
  LONG: "long",
} as const;

export type ContextWindow = (typeof CONTEXT_WINDOW)[keyof typeof CONTEXT_WINDOW];

export const contextWindowSchema = EffectSchema.Literals(Object.values(CONTEXT_WINDOW));

export const choiceTextSchema = EffectSchema.Trim.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(MODEL_CHOICE_MAX_CHARS),
);

export const modelChoiceSchema = EffectSchema.Struct({
  model: choiceTextSchema,
  effort: choiceTextSchema,
  contextWindow: EffectSchema.optionalKey(contextWindowSchema),
});

export type ModelChoice = typeof modelChoiceSchema.Type;
