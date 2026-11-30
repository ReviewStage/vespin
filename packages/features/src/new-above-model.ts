/**
 * new-above-model.ts -- which entries of a feed came to stand above the one the reader holds, the count a feed's "↑ N new" says.
 *
 * A feed lists its newest entries first and keeps the reader on the entry
 * they read as others land above it, so it says how many landed: each key
 * standing above the held entry now that did not stand above it before,
 * whether new to the feed or moved up past the reader. The count is kept
 * across changes, each landing adding to it and an entry gone from the
 * feed leaving it, until the reader goes up to them or lets it go.
 *
 * It reads no DOM and no React, so the panel and the iPhone count alike.
 */

/** The keys standing before `key` in `keys`; none where `key` is not among them. */
function keysBefore(keys: readonly string[], key: string): readonly string[] {
  const at = keys.indexOf(key);

  return at < 0 ? [] : keys.slice(0, at);
}

/**
 * The keys counted new once the feed's keys went from `before` to `after`
 * with the reader holding `held`: those `counted` still listed, and each
 * key standing above `held` in `after` that did not in `before`. The very
 * set where nothing changed of it.
 */
export function landedAbove(
  counted: ReadonlySet<string>,
  before: readonly string[],
  after: readonly string[],
  held: string,
): ReadonlySet<string> {
  const listed = new Set(after);
  const stood = new Set(keysBefore(before, held));
  const landed = keysBefore(after, held).filter((key) => !stood.has(key) && !counted.has(key));
  const kept = [...counted].filter((key) => listed.has(key));

  return landed.length === 0 && kept.length === counted.size
    ? counted
    : new Set([...kept, ...landed]);
}
