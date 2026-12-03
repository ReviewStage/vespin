export interface HeldOrder<Entry> {
  readonly set: (key: string, entry: Entry) => void;
  readonly delete: (key: string) => void;
  readonly get: (key: string) => Entry | undefined;
  readonly entries: () => readonly Entry[];
}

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

function pushRange<Entry>(into: Entry[], from: readonly Entry[], start: number, end: number): void {
  for (let at = start; at < end; at += 1) {
    const entry = from[at];

    if (entry !== undefined) into.push(entry);
  }
}

export function heldOrder<Entry>(compare: (one: Entry, other: Entry) => number): HeldOrder<Entry> {
  let list: Entry[] = [];
  const placed = new Map<string, Entry>();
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

  const sortedWhole = (): Entry[] => {
    const kept = new Set(placed.values());

    return [...list.filter((entry) => kept.has(entry)), ...coming.values()].sort(compare);
  };

  const entries = (): readonly Entry[] => {
    if (coming.size > 0 || leaving.length > 0) {
      list = (coming.size + leaving.length) * 4 > list.length ? sortedWhole() : placedEach();

      for (const [key, entry] of coming) placed.set(key, entry);
      coming.clear();
      leaving.length = 0;
    }

    return list;
  };

  return { set, delete: remove, get: (key) => coming.get(key) ?? placed.get(key), entries };
}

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
