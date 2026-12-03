// kept.ts -- a value built afresh on each render, kept as the one it stood as while it is the same, so what reads it by identity draws again only as it moves.

import { useMemo, useState } from "react";

/**
 * `built`, or the value this hook answered last where `keep` answers it in
 * `built`'s place: the last itself where the two are the same, or one made
 * of the last's parts where they are partly so (`shareAppState`). Note that
 * the last answer is held in a box the memo writes, rather than in state,
 * since a state set while drawing would draw the caller twice for each
 * move; a draw React throws away may leave its answer there, which is safe
 * because every answer `keep` gives is the same as what was built.
 */
export function useKept<T>(built: T, keep: (held: T, built: T) => T): T {
  const [box] = useState(() => ({ held: built }));

  return useMemo(() => {
    box.held = keep(box.held, built);

    return box.held;
  }, [box, built, keep]);
}

/** The set last kept where `built` holds the same members, so a set rebuilt on each render from rows that moved elsewhere keeps its identity (`useKept`). */
export function keptMembers<T>(held: ReadonlySet<T>, built: ReadonlySet<T>): ReadonlySet<T> {
  return held.size === built.size && [...built].every((member) => held.has(member)) ? held : built;
}

/** The list last kept where `built` holds the same items in the same order, so a list rebuilt on each render from rows that moved elsewhere keeps its identity (`useKept`). */
export function keptItems<T>(held: readonly T[], built: readonly T[]): readonly T[] {
  return held.length === built.length && built.every((item, at) => held[at] === item)
    ? held
    : built;
}
