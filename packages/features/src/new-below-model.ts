/**
 * new-below-model.ts -- which lines of a log landed below a reader scrolled up it, the count its way back to the newest line says ("↓ 3 new").
 *
 * A log lists its newest lines last and keeps a reader scrolled up it where
 * they read as lines land under them, so its way back to the newest line
 * says how many landed: each line standing after the first line the log
 * held as the reader left its end that was not among those. Lines read in
 * above, an older page, stand before it and count nothing; a line gone from
 * the log leaves the count. The count lets go as the log keeps to its end
 * again, its caller taking the lines anew the next time the reader leaves.
 *
 * It reads no DOM and no React, so the panel and the iPhone count alike.
 */

/** How many of `keys`, first to last, landed below the reader since they left the log's end holding `seen`. */
export function landedBelow(seen: ReadonlySet<string>, keys: readonly string[]): number {
  const from = keys.findIndex((key) => seen.has(key));

  if (from < 0) return 0;

  return keys.slice(from + 1).filter((key) => !seen.has(key)).length;
}
