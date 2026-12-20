import { Schema as EffectSchema } from "effect";
import { countedNumber, LATEST_INSTANT } from "./service-wire.js";

export const COMPOSER_DRAFT_PLACE_KEY_MAX_CHARS = 256;

export const composerDraftPlaceKeySchema = EffectSchema.NonEmptyString.check(
  EffectSchema.isMaxLength(COMPOSER_DRAFT_PLACE_KEY_MAX_CHARS),
);

export const composerDraftInstantSchema = countedNumber.check(
  EffectSchema.isGreaterThanOrEqualTo(0),
  EffectSchema.isLessThanOrEqualTo(LATEST_INSTANT),
);

export const composerDraftClearSchema = EffectSchema.Struct({
  placeKey: composerDraftPlaceKeySchema,
  updatedAt: composerDraftInstantSchema,
});

export type ComposerDraftClear = typeof composerDraftClearSchema.Type;
