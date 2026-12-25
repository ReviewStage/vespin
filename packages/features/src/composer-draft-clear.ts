import { Schema as EffectSchema } from "effect";
import { COMPOSER_DRAFT_BOUNDS } from "./composer-draft-wire.js";
import { countedNumber, LATEST_INSTANT } from "./service-wire.js";

export const composerDraftClearSchema = EffectSchema.Struct({
  placeKey: EffectSchema.NonEmptyString.check(
    EffectSchema.isMaxLength(COMPOSER_DRAFT_BOUNDS.MAX_PLACE_KEY_CHARS),
  ),
  updatedAt: countedNumber.check(
    EffectSchema.isGreaterThanOrEqualTo(0),
    EffectSchema.isLessThanOrEqualTo(LATEST_INSTANT),
  ),
});
