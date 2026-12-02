import { Schema as EffectSchema } from "effect";

export const BILLING_REFUSAL = {
  SET_UP: "set-up",
  BLOCKED: "blocked",
} as const;

export type BillingRefusal = (typeof BILLING_REFUSAL)[keyof typeof BILLING_REFUSAL];

export const billingRefusalSchema = EffectSchema.Literals(Object.values(BILLING_REFUSAL));

export const billingRequiredDataSchema = EffectSchema.Struct({
  billingRefusal: EffectSchema.optionalKey(billingRefusalSchema),
  billingManager: EffectSchema.optionalKey(EffectSchema.Boolean),
});
