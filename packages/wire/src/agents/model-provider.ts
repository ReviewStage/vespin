import { Schema as EffectSchema } from "effect";

export const MODEL_PROVIDER = {
  ANTHROPIC: "anthropic",
  OPENAI: "openai",
  CURSOR: "cursor",
  GOOGLE: "google",
} as const;

export type ModelProvider = (typeof MODEL_PROVIDER)[keyof typeof MODEL_PROVIDER];

export const modelProviderSchema = EffectSchema.Literals(Object.values(MODEL_PROVIDER));

export const MODEL_API_PROVIDERS = [MODEL_PROVIDER.ANTHROPIC, MODEL_PROVIDER.OPENAI] as const;

export type ModelApiProvider = (typeof MODEL_API_PROVIDERS)[number];

export const modelApiProviderSchema = EffectSchema.Literals(MODEL_API_PROVIDERS);
