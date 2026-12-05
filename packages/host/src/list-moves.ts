const LOGGED = 64;

export interface ListMove<Value> {
  readonly was: Value | undefined;
  readonly now: Value | undefined;
}

export interface ListMoves<Value> {
  readonly moves: readonly ListMove<Value>[];
  readonly reordered: boolean;
}

interface Logged {
  readonly at: number;
  readonly moved: ReadonlyMap<string | number, ListMove<unknown>>;
  readonly reordered: boolean;
}

interface Log {
  at: number;
  readonly kept: Logged[];
}

interface Drawing {
  readonly log: Log;
  readonly at: number;
}

const DRAWINGS = new WeakMap<readonly unknown[], Drawing>();

export interface ListMoveLog<Value> {
  readonly drawn: (
    list: readonly Value[],
    moved: ReadonlyMap<string | number, ListMove<Value>>,
    reordered: boolean,
  ) => void;
}

export function listMoveLog<Value>(): ListMoveLog<Value> {
  const log: Log = { at: 0, kept: [] };

  return {
    drawn: (list, moved, reordered) => {
      log.at += 1;
      log.kept.push({ at: log.at, moved, reordered });

      if (log.kept.length > LOGGED) log.kept.shift();
      DRAWINGS.set(list, { log, at: log.at });
    },
  };
}

export function keyedListLog<Value>(
  keyOf: (value: Value) => string,
): (list: readonly Value[]) => readonly Value[] {
  const log = listMoveLog<Value>();
  let drawn: readonly Value[] = [];
  let first = true;
  const byKey = new Map<string, Value>();

  return (list) => {
    const moved = new Map<string, ListMove<Value>>();
    const placed = new Set<string>();
    const left: string[] = [];
    let reordered = first || drawn.length !== list.length;

    for (let at = 0; at < list.length; at += 1) {
      const before = drawn[at];
      const value = list[at];

      if (before === value || value === undefined) continue;
      const key = keyOf(value);
      const was = byKey.get(key);
      placed.add(key);

      if (was !== value) moved.set(key, { was, now: value });

      if (before === undefined) reordered = true;
      else {
        const beforeKey = keyOf(before);
        reordered ||= beforeKey !== key;
        left.push(beforeKey);
      }
    }

    for (let at = list.length; at < drawn.length; at += 1) {
      const before = drawn[at];

      if (before !== undefined) left.push(keyOf(before));
    }

    for (const key of left) {
      if (!placed.has(key)) moved.set(key, { was: byKey.get(key), now: undefined });
    }

    if (!first && moved.size === 0 && !reordered) return drawn;
    first = false;
    drawn = list;

    for (const [key, { now }] of moved) {
      if (now === undefined) byKey.delete(key);
      else byKey.set(key, now);
    }

    log.drawn(list, moved, reordered);

    return list;
  };
}

export function movesBetween<Value>(
  before: readonly Value[],
  after: readonly Value[],
): ListMoves<Value> | undefined {
  const [from, to] = [DRAWINGS.get(before), DRAWINGS.get(after)];

  if (from === undefined || to === undefined || from.log !== to.log || from.at > to.at) {
    return undefined;
  }

  const kept = to.log.kept;
  const oldest = kept[0]?.at ?? to.log.at + 1;

  if (from.at < to.at && from.at + 1 < oldest) return undefined;
  const moved = new Map<string | number, ListMove<unknown>>();
  let reordered = false;

  for (const logged of kept) {
    if (logged.at <= from.at || logged.at > to.at) continue;
    reordered ||= logged.reordered;

    for (const [key, move] of logged.moved) {
      moved.set(key, { was: moved.get(key)?.was ?? move.was, now: move.now });
    }
  }

  const moves = [...moved.values()].filter((move) => move.was !== move.now);

  // SAFETY: a log is written by one list's drawer alone (`listMoveLog`), so every move in it is of that list's values.
  return { moves: moves as ListMove<Value>[], reordered };
}
