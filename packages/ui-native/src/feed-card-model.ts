interface KeyedRow {
  readonly key: string;
}

export function rowsHoldingField<Row extends KeyedRow>(
  drawn: readonly Row[],
  next: readonly Row[],
  holding: string | undefined,
): readonly Row[] {
  if (holding === undefined || next.some((row) => row.key === holding)) return next;
  const at = drawn.findIndex((row) => row.key === holding);
  const held = drawn[at];

  if (held === undefined) return next;
  const staying = new Set(next.map((row) => row.key));
  const before = drawn.slice(0, at).findLast((row) => staying.has(row.key));
  const place = before === undefined ? 0 : next.findIndex((row) => row.key === before.key) + 1;

  return [...next.slice(0, place), held, ...next.slice(place)];
}
