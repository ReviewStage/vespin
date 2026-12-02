import { Schema as EffectSchema } from "effect";
import { actProcedure, exactInput } from "./base.js";
import { MAC_APP_ACT_KIND } from "./kinds.js";

const macAppKeySchema = EffectSchema.Struct({
  bundleId: EffectSchema.String.check(
    EffectSchema.isPattern(/^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/u),
  ),
});

export const macAppActsContract = {
  [MAC_APP_ACT_KIND.MAC_APP_SHOW]: actProcedure("Could not bring that app forward on this Mac.")
    .input(exactInput(macAppKeySchema))
    .output(EffectSchema.Void),
};
