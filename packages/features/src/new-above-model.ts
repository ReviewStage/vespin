function movedUp(before: readonly string[], after: readonly string[]): ReadonlySet<string> {
  const listed = new Set(after);

  const was = new Map<string, number>();

  for (const key of before) if (listed.has(key)) was.set(key, was.size);

  const kept = after.filter((key) => was.has(key));
  const ranks = kept.map((key) => was.get(key) ?? 0);

  const tops: number[] = [];
  const back: number[] = [];

  ranks.forEach((rank, at) => {
    let low = 0;
    let high = tops.length;

    while (low < high) {
      const middle = (low + high) >> 1;

      if ((ranks[tops[middle] ?? 0] ?? 0) < rank) low = middle + 1;
      else high = middle;
    }

    back[at] = low > 0 ? (tops[low - 1] ?? -1) : -1;
    tops[low] = at;
  });

  const run = new Set<number>();

  for (let at = tops.at(-1) ?? -1; at >= 0; at = back[at] ?? -1) run.add(at);

  return new Set(kept.filter((key, at) => !run.has(at) && at < (was.get(key) ?? 0)));
}

export interface HeldRows {
  readonly keys: ReadonlySet<string>;
  readonly rising: ReadonlySet<string>;
}

export interface NewAboveCount {
  readonly counted: ReadonlySet<string>;
  readonly risen: ReadonlySet<string>;
}

export const NO_NEW_ABOVE: NewAboveCount = { counted: new Set(), risen: new Set() };

export function newAboveCounted(input: {
  readonly was: NewAboveCount;
  readonly held: HeldRows;
  readonly keys: readonly string[];
  readonly shown: readonly string[] | undefined;
  readonly rising: readonly string[];
}): NewAboveCount {
  const { was, held, keys } = input;
  const drawn = new Set(input.shown ?? keys);
  const listed = new Set(keys.filter((key) => drawn.has(key)));
  const moved = movedUp([...held.keys], keys);
  const rose = new Set(input.rising.filter((key) => !held.rising.has(key)));

  const landed = keys.filter(
    (key) => (!held.keys.has(key) || moved.has(key) || rose.has(key)) && drawn.has(key),
  );

  const still = new Set(landed);

  const risen = new Set(
    landed.filter(
      (key) =>
        held.keys.has(key) && !moved.has(key) && !(was.counted.has(key) && !was.risen.has(key)),
    ),
  );

  const kept = [...was.counted].filter(
    (key) => listed.has(key) && !(was.risen.has(key) && !still.has(key)),
  );

  const added = landed.filter((key) => !was.counted.has(key));

  const counted =
    added.length === 0 && kept.length === was.counted.size
      ? was.counted
      : new Set([...kept, ...added]);

  const sameRisen = risen.size === was.risen.size && [...risen].every((key) => was.risen.has(key));

  return counted === was.counted && sameRisen
    ? was
    : { counted, risen: sameRisen ? was.risen : risen };
}

export interface DrawnRows<Row> {
  readonly rows: readonly Row[];
  readonly latest: readonly Row[];
  readonly moving: boolean;
  readonly release: number;
}

export function rowsDrawn<Row>(
  was: DrawnRows<Row>,
  now: Omit<DrawnRows<Row>, "rows">,
): DrawnRows<Row> {
  if (was.latest === now.latest && was.moving === now.moving && was.release === now.release) {
    return was;
  }

  const held = now.moving && was.release === now.release;

  return { ...now, rows: held ? was.rows : now.latest };
}
