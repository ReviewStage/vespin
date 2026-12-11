export const FEED_FOOT = { PRESS: "press", BOX: "box" } as const;

export type FeedFoot = (typeof FEED_FOOT)[keyof typeof FEED_FOOT];

export interface FeedFootStanding {
  readonly seen: boolean;
  readonly elsewhere: boolean;
}

export function feedFootOf(standing: FeedFootStanding): FeedFoot {
  return standing.seen && !standing.elsewhere ? FEED_FOOT.BOX : FEED_FOOT.PRESS;
}

interface KeyedRow {
  readonly key: string;
}

function landedAfter<Row extends KeyedRow>(kept: readonly Row[], next: readonly Row[]): Row[] {
  const rows = [...kept];
  const placed = new Set(kept.map((row) => row.key));

  next.forEach((row, at) => {
    if (placed.has(row.key)) return;
    const before = next[at - 1]?.key;
    rows.splice(rows.findIndex((each) => each.key === before) + 1, 0, row);
    placed.add(row.key);
  });

  return rows;
}

export function rowsHoldingField<Row extends KeyedRow>(
  drawn: readonly Row[],
  next: readonly Row[],
  holding: string | undefined,
): readonly Row[] {
  if (holding === undefined || !drawn.some((row) => row.key === holding)) return next;
  const nextOf = new Map(next.map((row) => [row.key, row]));

  const kept = drawn.flatMap((row) => {
    const now = nextOf.get(row.key);

    if (now !== undefined) return [now];

    return row.key === holding ? [row] : [];
  });

  return landedAfter(kept, next);
}
