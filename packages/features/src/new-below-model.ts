export function landedBelow(seen: readonly string[], keys: readonly string[]): number {
  const held = new Set(seen);
  const last = seen.at(-1);
  const standsLast = last !== undefined && last === keys.at(-1) ? last : undefined;
  const from = keys.findLastIndex((key) => held.has(key) && key !== standsLast);

  if (from < 0) return 0;

  return keys.slice(from + 1).filter((key) => !held.has(key)).length;
}
