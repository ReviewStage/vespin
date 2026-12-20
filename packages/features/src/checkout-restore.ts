import { Schema as EffectSchema } from "effect";

export const checkoutRestoreSnapshotSchema = EffectSchema.Struct({
  commit: EffectSchema.String,
  head: EffectSchema.NullOr(EffectSchema.String),
  branch: EffectSchema.NullOr(EffectSchema.String),
});

export type CheckoutRestoreSnapshot = typeof checkoutRestoreSnapshotSchema.Type;
