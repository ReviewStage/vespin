export interface LogRow {
  readonly id: string;
}

export interface LogGap<Cursor> {
  readonly before: Cursor;
  readonly below: string;
}

interface LogStart<Cursor> {
  readonly from: string;
  readonly before?: Cursor;
}

export interface LogPage<Row, Cursor> {
  readonly rows: readonly Row[];
  readonly before?: Cursor;
}

export interface LogWindow<Row, Cursor> extends LogPage<Row, Cursor> {
  readonly gaps?: readonly LogGap<Cursor>[];
  readonly starts?: readonly LogStart<Cursor>[];
}

export type LogApply<Row> = (held: readonly Row[], page: readonly Row[]) => readonly Row[];

export interface NewestLay<Row> {
  readonly apply: LogApply<Row>;
  readonly dropsNewer: boolean;
  readonly drawsGaps: boolean;
  readonly moved?: (held: Row, again: Row) => boolean;
}

function windowOf<Row, Cursor>(
  rows: readonly Row[],
  before: Cursor | undefined,
  gaps: readonly LogGap<Cursor>[],
  starts: readonly LogStart<Cursor>[],
): LogWindow<Row, Cursor> {
  return {
    rows,
    ...(before === undefined ? undefined : { before }),
    ...(gaps.length === 0 ? undefined : { gaps }),
    ...(starts.length === 0 ? undefined : { starts }),
  };
}

function startOf<Cursor>(from: string, before: Cursor | undefined): LogStart<Cursor> {
  return before === undefined ? { from } : { from, before };
}

function standingStarts<Cursor>(
  rows: readonly LogRow[],
  starts: readonly LogStart<Cursor>[],
): readonly LogStart<Cursor>[] {
  const at = new Map(rows.map((row, index) => [row.id, index]));
  const seen = new Set<string>();

  const standing = starts.filter((start) => {
    if (!at.has(start.from) || seen.has(start.from)) return false;
    seen.add(start.from);

    return true;
  });

  return standing.toSorted((a, b) => (at.get(b.from) ?? 0) - (at.get(a.from) ?? 0));
}

function joinedNewest<Row extends LogRow, Cursor>(
  held: readonly Row[],
  page: LogPage<Row, Cursor>,
  { apply, dropsNewer }: NewestLay<Row>,
): readonly Row[] {
  const ids = new Set(page.rows.map((row) => row.id));
  const applied = new Map(apply(held, page.rows).map((row) => [row.id, row]));
  const laid = page.rows.map((row) => applied.get(row.id) ?? row);
  const first = held.findIndex((row) => ids.has(row.id));
  const whole = page.before === undefined;

  if (first < 0) return whole ? laid : [...held, ...laid];
  const last = held.findLastIndex((row) => ids.has(row.id));
  const newer = dropsNewer ? [] : held.slice(last + 1).filter((row) => !ids.has(row.id));

  return [...(whole ? [] : held.slice(0, first)), ...laid, ...newer];
}

function logMeets<Row extends LogRow>(held: readonly Row[], page: LogPage<Row, unknown>): boolean {
  if (page.before === undefined) return true;
  const ids = new Set(page.rows.map((row) => row.id));

  return held.some((row) => ids.has(row.id));
}

function withoutMoved<Row extends LogRow, Cursor>(
  stood: LogWindow<Row, Cursor>,
  page: LogPage<Row, Cursor>,
  moved: (held: Row, again: Row) => boolean,
): LogWindow<Row, Cursor> {
  const again = new Map(page.rows.map((row) => [row.id, row]));

  const gone = new Set(
    stood.rows.flatMap((row) => {
      const carried = again.get(row.id);

      return carried !== undefined && moved(row, carried) ? [row.id] : [];
    }),
  );

  if (gone.size === 0) return stood;
  const rows = stood.rows.filter((row) => !gone.has(row.id));

  const underOf = (gap: LogGap<Cursor>) => {
    if (!gone.has(gap.below)) return gap.below;
    const at = stood.rows.findIndex((row) => row.id === gap.below);

    return stood.rows.slice(0, at).findLast((row) => !gone.has(row.id))?.id;
  };

  const anchored = (stood.gaps ?? []).map((gap) => ({ gap, under: underOf(gap) }));
  const opened = anchored.find(({ under }) => under === undefined);

  const gaps = anchored.flatMap(({ gap, under }) =>
    under === undefined ? [] : [{ ...gap, below: under }],
  );

  const starts = (stood.starts ?? []).filter((start) => !gone.has(start.from));

  return windowOf(rows, opened === undefined ? stood.before : opened.gap.before, gaps, starts);
}

export function withNewestPage<Row extends LogRow, Cursor>(
  stood: LogWindow<Row, Cursor> | undefined,
  page: LogPage<Row, Cursor>,
  lay: NewestLay<Row>,
): LogWindow<Row, Cursor> {
  const kept =
    stood === undefined || lay.moved === undefined ? stood : withoutMoved(stood, page, lay.moved);

  const apart = kept !== undefined && kept.rows.length > 0 && !logMeets(kept.rows, page);
  const was = apart && !lay.drawsGaps ? undefined : kept;
  const held = was?.rows ?? [];
  const rows = joinedNewest(held, page, lay);
  const ids = new Set(page.rows.map((row) => row.id));
  const laidApart = was !== undefined && apart;

  const olderHeld =
    page.before !== undefined && !laidApart && held.length > 0 && !ids.has(held[0]?.id ?? "");

  const standing = new Set(rows.map((row) => row.id));
  const gaps = (was?.gaps ?? []).filter((gap) => standing.has(gap.below) && !ids.has(gap.below));
  const newestHeld = held.at(-1);

  const told =
    laidApart && page.before !== undefined && newestHeld !== undefined
      ? [{ before: page.before, below: newestHeld.id }, ...gaps]
      : gaps;

  const before = !laidApart && !olderHeld ? page.before : was?.before;
  const from = page.rows[0]?.id;

  if (from === undefined) return windowOf(rows, before, told, was?.starts ?? []);
  const at = new Map(rows.map((row, index) => [row.id, index]));
  const fromAt = at.get(from) ?? 0;
  const older = (was?.starts ?? []).filter((start) => (at.get(start.from) ?? fromAt) < fromAt);

  return windowOf(rows, before, told, [startOf(from, page.before), ...older]);
}

export function withRowsPage<Row extends LogRow, Cursor>(
  stood: LogWindow<Row, Cursor> | undefined,
  page: readonly Row[],
  apply: LogApply<Row>,
): LogWindow<Row, Cursor> {
  const rows = apply(stood?.rows ?? [], page);
  const standing = new Set(rows.map((row) => row.id));
  const gaps = (stood?.gaps ?? []).filter((gap) => standing.has(gap.below));

  return windowOf(rows, stood?.before, gaps, stood?.starts ?? []);
}

export function withOlderPage<Row extends LogRow, Cursor>(
  held: LogWindow<Row, Cursor> | undefined,
  before: Cursor,
  older: LogPage<Row, Cursor>,
): LogWindow<Row, Cursor> | undefined {
  if (held === undefined || held.before !== before) return undefined;
  const ids = new Set(held.rows.map((row) => row.id));
  const rows = [...older.rows.filter((row) => !ids.has(row.id)), ...held.rows];
  const began = held.rows[0];

  const starts = [
    ...(held.starts ?? []),
    ...(began === undefined ? [] : [startOf(began.id, before)]),
  ];

  return windowOf(rows, older.before, held.gaps ?? [], standingStarts(rows, starts));
}

export function withGapPage<Row extends LogRow, Cursor>(
  held: LogWindow<Row, Cursor>,
  gap: LogGap<Cursor>,
  page: LogPage<Row, Cursor>,
): LogWindow<Row, Cursor> {
  const ids = new Set(held.rows.map((row) => row.id));
  const under = held.rows.findIndex((row) => row.id === gap.below);
  const reached = page.rows.findLastIndex((row) => ids.has(row.id));
  const fill = page.rows.slice(reached + 1);
  const closes = page.before === undefined || reached >= 0;

  const carried = new Set(page.rows.map((row) => row.id));
  const reachedHeld = held.rows.findIndex((row, at) => at <= under && carried.has(row.id));
  const spanFrom = reachedHeld >= 0 ? reachedHeld : page.before === undefined ? 0 : under + 1;

  const standing = held.rows
    .slice(0, under + 1)
    .filter((row, at) => at < spanFrom || carried.has(row.id));

  const rows =
    under < 0 ? [...fill, ...held.rows] : [...standing, ...fill, ...held.rows.slice(under + 1)];

  const gaps = (held.gaps ?? []).flatMap((each): readonly LogGap<Cursor>[] => {
    if (each.before !== gap.before || each.below !== gap.below) return [each];

    return closes || page.before === undefined ? [] : [{ before: page.before, below: gap.below }];
  });

  const top = held.rows[under + 1];

  const starts = [
    ...(held.starts ?? []),
    ...(top === undefined ? [] : [startOf(top.id, gap.before)]),
  ];

  return windowOf(rows, held.before, gaps, standingStarts(rows, starts));
}

export function keptRun<Row extends LogRow, Cursor>(
  window: LogWindow<Row, Cursor>,
  room: number,
  sizeOf: (row: Row) => number,
): LogWindow<Row, Cursor> {
  const newest = window.starts?.[0];
  const gap = window.gaps?.[0];
  const bottom = gap === undefined ? 0 : window.rows.findIndex((row) => row.id === gap.below) + 1;
  const run = window.rows.slice(bottom);
  const at = new Map(run.map((row, index) => [row.id, index]));
  const floor = newest === undefined ? undefined : at.get(newest.from);

  if (newest === undefined || floor === undefined) {
    return windowOf(window.rows, window.before, [], []);
  }

  const cuts = [
    { at: floor, before: newest.before },
    ...(window.starts ?? []).slice(1).flatMap((start) => {
      const index = at.get(start.from);

      return index === undefined || index >= floor ? [] : [{ at: index, before: start.before }];
    }),
    ...(floor > 0 ? [{ at: 0, before: gap === undefined ? window.before : gap.before }] : []),
  ];

  let cut = { at: floor, before: newest.before };

  if (room > 0 && cuts.length > 1) {
    let size = 0;
    let measured = run.length;

    for (const each of cuts) {
      for (let index = measured - 1; index >= each.at; index -= 1) {
        const row = run[index];

        if (row !== undefined) size += sizeOf(row);

        if (size > room) break;
      }

      measured = each.at;

      if (size > room) break;
      cut = each;
    }
  }

  const rows = run.slice(cut.at);
  const starts = (window.starts ?? []).filter((start) => (at.get(start.from) ?? -1) >= cut.at);

  return windowOf(rows, cut.before, [], starts);
}
