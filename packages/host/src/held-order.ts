/**
 * held-order.ts -- a list kept in one order as its entries come, move, and go, placing only those that did, and two lists in that order merged by search: so a list of thousands is never sorted again for a few that moved.
 *
 * The task list holds most of an account's agents and plans apart from its
 * live queries (`task-list-archived.ts`, `task-list-tasks.ts`), each listed
 * in the queries' own order. Sorting every one again whenever one came or
 * went cost a busy account's catch-up a sort of thousands for each hundred
 * rows it drew, on the phone's JS thread. So the entries are placed by
 * binary search, each that moved taken out from where it stood and put
 * where it now goes, and the list is sorted whole only where most of it is
 * new, as on its first drawing.
 */

/** A list kept in one order as its entries come, move, and go. */
export interface HeldOrder<Entry> {
  /** Holds `entry` under `key`, in place of the one held there, if any. */
  readonly set: (key: string, entry: Entry) => void;
  /** Lets go of the entry held under `key`, if any. */
  readonly delete: (key: string) => void;
  /** The entry held under `key`, as last set; none where none is. */
  readonly get: (key: string) => Entry | undefined;
  /** Every entry held, in order, the very array until one moved. */
  readonly entries: () => readonly Entry[];
}

/** The first place in `list` from `from` up to `to` whose entry does not go before `entry`, by binary search; `to` where each goes before it. */
function placeOf<Entry>(
  list: readonly Entry[],
  entry: Entry,
  compare: (one: Entry, other: Entry) => number,
  from: number,
  to: number,
): number {
  let low = from;
  let high = to;

  while (low < high) {
    const middle = (low + high) >>> 1;
    const at = list[middle];

    if (at !== undefined && compare(at, entry) < 0) low = middle + 1;
    else high = middle;
  }

  return low;
}

/**
 * The first place in `list` at or after `from` whose entry does not go
 * before `entry`, found by steps that double from `from` and then by
 * search, so a place near `from` costs a few comparisons and a far one no
 * more than a search.
 */
function placeAfter<Entry>(
  list: readonly Entry[],
  entry: Entry,
  compare: (one: Entry, other: Entry) => number,
  from: number,
): number {
  let low = from;
  let step = 1;

  for (;;) {
    const at = low + step - 1;
    const there = list[at];

    if (there === undefined || compare(there, entry) >= 0) {
      return placeOf(list, entry, compare, low, Math.min(at, list.length));
    }

    low = at + 1;
    step *= 2;
  }
}

/** Pushes onto `into` each entry of `from` from `start` up to `end`. */
function pushRange<Entry>(into: Entry[], from: readonly Entry[], start: number, end: number): void {
  for (let at = start; at < end; at += 1) {
    const entry = from[at];

    if (entry !== undefined) into.push(entry);
  }
}

/**
 * A list kept in `compare`'s order, nothing held yet. Note that `compare`
 * must set apart any two entries held under different keys, so an entry is
 * found again by search where it was placed.
 */
export function heldOrder<Entry>(compare: (one: Entry, other: Entry) => number): HeldOrder<Entry> {
  /** The entries as last placed, in order, and each by its key. */
  let list: Entry[] = [];
  const placed = new Map<string, Entry>();
  /** The entries to place by the next reading, by key, and those placed to take out. */
  const coming = new Map<string, Entry>();
  const leaving: Entry[] = [];

  const leave = (key: string) => {
    const was = placed.get(key);

    if (was === undefined) return;
    placed.delete(key);
    leaving.push(was);
  };

  const set = (key: string, entry: Entry) => {
    if (coming.has(key)) {
      coming.set(key, entry);

      return;
    }

    if (placed.get(key) === entry) return;
    leave(key);
    coming.set(key, entry);
  };

  const remove = (key: string) => {
    coming.delete(key);
    leave(key);
  };

  /** Takes out each entry leaving and places each coming one by search, in a copy of the list, since the one answered last stays as it was. */
  const placedEach = (): Entry[] => {
    const next = [...list];

    for (const entry of leaving) {
      const at = placeOf(next, entry, compare, 0, next.length);

      if (next[at] !== entry) throw new Error("A held entry was not where it was placed.");
      next.splice(at, 1);
    }

    for (const entry of coming.values())
      next.splice(placeOf(next, entry, compare, 0, next.length), 0, entry);

    return next;
  };

  /** The entries still placed and every coming one, sorted whole. */
  const sortedWhole = (): Entry[] => {
    const kept = new Set(placed.values());

    return [...list.filter((entry) => kept.has(entry)), ...coming.values()].sort(compare);
  };

  const entries = (): readonly Entry[] => {
    if (coming.size > 0 || leaving.length > 0) {
      // Note that a list most of which moved is sorted whole, since placing each would move the rest of it once for every one placed.
      list = (coming.size + leaving.length) * 4 > list.length ? sortedWhole() : placedEach();

      for (const [key, entry] of coming) placed.set(key, entry);
      coming.clear();
      leaving.length = 0;
    }

    return list;
  };

  return { set, delete: remove, get: (key) => coming.get(key) ?? placed.get(key), entries };
}

/**
 * `live` and `apart`, each already in `compare`'s order and sharing no
 * entry, as one list in that order, each of `live` placed among `apart` by
 * steps from the one placed before it (`placeAfter`); either itself where
 * the other is empty.
 */
export function mergedInOrder<Entry>(
  live: readonly Entry[],
  apart: readonly Entry[],
  compare: (one: Entry, other: Entry) => number,
): readonly Entry[] {
  if (apart.length === 0) return live;

  if (live.length === 0) return apart;
  const merged: Entry[] = [];
  let right = 0;

  for (const entry of live) {
    const at = placeAfter(apart, entry, compare, right);

    pushRange(merged, apart, right, at);
    right = at;
    merged.push(entry);
  }

  pushRange(merged, apart, right, apart.length);

  return merged;
}
