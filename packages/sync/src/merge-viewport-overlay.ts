import type { ViewportResult } from "./store-contract.js";

export interface StandingWrite<Row> {
  readonly key: string;
  readonly draw: (row: Row | undefined) => Row | undefined;
}

export function mergeViewportOverlay<Row extends { readonly id: string }>(
  { rows: sqlRows, hasMore }: Pick<ViewportResult<Row>, "rows" | "hasMore">,
  standingWrites: readonly StandingWrite<Row>[],
  predicate: (row: Row) => boolean,
  sort: (one: Row, other: Row) => number,
): readonly Row[] {
  if (standingWrites.length === 0) return sqlRows;
  const written = new Set(standingWrites.map((write) => write.key));
  const read = new Map<string, Row>();

  for (const row of sqlRows) if (written.has(row.id)) read.set(row.id, row);
  const drawn = new Map<string, Row | undefined>(read);

  for (const { key, draw } of standingWrites) drawn.set(key, draw(drawn.get(key)));

  if ([...drawn].every(([key, row]) => row === read.get(key))) return sqlRows;
  const last = hasMore ? sqlRows.at(-1) : undefined;
  const merged = sqlRows.filter((row) => !written.has(row.id));

  for (const row of drawn.values()) {
    if (row === undefined || !predicate(row)) continue;

    if (last === undefined || sort(row, last) <= 0) merged.push(row);
  }

  return merged.sort(sort);
}
