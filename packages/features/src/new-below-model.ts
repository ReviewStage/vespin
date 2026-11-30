/**
 * new-below-model.ts -- which lines of a log landed below a reader scrolled up it, the count its way back to the newest line says ("↓ 3 new").
 *
 * A log lists its newest lines last and keeps a reader scrolled up it where
 * they read as lines land under them, so its way back to the newest line
 * says how many landed: each line standing after the last line the log held
 * as the reader left its end that was not among those. Lines the reader
 * opened up among those held, as a fold's calls are, and older lines read
 * in, which stand before them, count nothing, since nothing new came; nor
 * does a line gone from the log. Note that a line standing last both as the
 * reader left and now, as a reply box's row does, is passed over, so lines
 * landing above it count. The count lets go as the log keeps to its end
 * again, its caller taking the lines anew the next time the reader leaves.
 *
 * It reads no DOM and no React, so the panel and the iPhone count alike.
 */

/** How many of `keys`, first to last, landed below the reader since they left the log's end holding `seen`, first to last. */
export function landedBelow(seen: readonly string[], keys: readonly string[]): number {
  const held = new Set(seen);
  const last = seen.at(-1);
  const standsLast = last !== undefined && last === keys.at(-1) ? last : undefined;
  const from = keys.findLastIndex((key) => held.has(key) && key !== standsLast);

  if (from < 0) return 0;

  return keys.slice(from + 1).filter((key) => !held.has(key)).length;
}
