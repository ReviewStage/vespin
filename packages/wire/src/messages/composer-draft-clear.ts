import { Schema as EffectSchema } from "effect";
import { countedNumber, LATEST_INSTANT } from "../counted-number.js";

const COMPOSER_DRAFT_BOUNDS = {
  MAX_PLACE_KEY_CHARS: 256,
} as const;

export const composerDraftClearSchema = EffectSchema.Struct({
  placeKey: EffectSchema.NonEmptyString.check(
    EffectSchema.isMaxLength(COMPOSER_DRAFT_BOUNDS.MAX_PLACE_KEY_CHARS),
  ),
  updatedAt: countedNumber.check(
    EffectSchema.isGreaterThanOrEqualTo(0),
    EffectSchema.isLessThanOrEqualTo(LATEST_INSTANT),
  ),
});
