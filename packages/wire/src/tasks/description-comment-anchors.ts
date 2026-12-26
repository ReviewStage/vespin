import { Schema as EffectSchema } from "effect";
import { countedNumber } from "../counted-number.js";
import { wireUuidSchema } from "../wire-uuid.js";

export const DESCRIPTION_COMMENT_BOUNDS = {
  MAX_WORDS_CHARS: 8_000,
  MAX_QUOTE_CHARS: 2_000,
  MAX_THREADS_PER_DESCRIPTION: 500,
  MAX_ENTRIES_PER_THREAD: 200,
  MAX_CLIENT_KEY_CHARS: 200,
  MAX_CURSOR_CHARS: 200,
  MAX_ELEMENT_PATH_CHARS: 1_000,
  MAX_SECTION_CHARS: 200,
  MAX_MEDIA_ID_CHARS: 200,
  MAX_COUNTED_MEDIA: 200,
  MAX_COUNTED_PAGES: 200,
} as const;

export const descriptionCommentSpanSchema = EffectSchema.Struct({
  from: countedNumber,
  to: countedNumber,
});

export const descriptionCommentAnchorsSchema = EffectSchema.Struct({
  anchors: EffectSchema.Array(
    EffectSchema.Struct({ thread: wireUuidSchema, ...descriptionCommentSpanSchema.fields }),
  ).check(EffectSchema.isMaxLength(DESCRIPTION_COMMENT_BOUNDS.MAX_THREADS_PER_DESCRIPTION)),
  carried: EffectSchema.Array(wireUuidSchema).check(
    EffectSchema.isMaxLength(DESCRIPTION_COMMENT_BOUNDS.MAX_THREADS_PER_DESCRIPTION),
  ),
});

export type DescriptionCommentAnchors = typeof descriptionCommentAnchorsSchema.Type;
