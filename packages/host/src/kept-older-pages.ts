import { Effect } from "effect";
import {
  keptRun,
  type LogPage,
  type LogRow,
  type LogWindow,
  type NewestLay,
  withNewestPage,
  withOlderPage,
} from "./kept-log.js";

const SPAN_PAGES_BEYOND = 1;

export type RowTime<Row> = (row: Row) => number;

export interface Reconciled<Row> {
  readonly gone: readonly string[];
  readonly unverified: readonly Row[];
}

interface SpanRead<Row, Cursor> extends Reconciled<Row> {
  readonly window: LogWindow<Row, Cursor>;
}

function freshLay<Row extends LogRow>(): NewestLay<Row> {
  return { apply: (_held, page) => page, dropsNewer: true, drawsGaps: false };
}

export function withPageRead<Row extends LogRow, Cursor>(
  held: LogWindow<Row, Cursor> | undefined,
  before: Cursor | undefined,
  page: LogPage<Row, Cursor>,
): LogWindow<Row, Cursor> | undefined {
  if (before === undefined) return withNewestPage(undefined, page, freshLay<Row>());

  return withOlderPage(held, before, page);
}

function standing<Row extends LogRow>(one: Row, other: Row, timeOf: RowTime<Row>): number {
  const moved = timeOf(one) - timeOf(other);

  if (moved !== 0) return moved;

  return one.id < other.id ? -1 : one.id > other.id ? 1 : 0;
}

function oldestOf<Row extends LogRow>(rows: readonly Row[], timeOf: RowTime<Row>): Row | undefined {
  return rows.reduce<Row | undefined>(
    (oldest, row) => (oldest === undefined || standing(row, oldest, timeOf) < 0 ? row : oldest),
    undefined,
  );
}

function reconciled<Row extends LogRow, Cursor>(
  drawn: readonly Row[],
  window: LogWindow<Row, Cursor>,
  timeOf: RowTime<Row>,
): Reconciled<Row> {
  return reconciledWithin(drawn, window, undefined, timeOf);
}

export function reconciledBelow<Row extends LogRow, Cursor>(
  drawn: readonly Row[],
  page: LogPage<Row, Cursor>,
  above: readonly Row[],
  timeOf: RowTime<Row>,
): Reconciled<Row> {
  return reconciledWithin(drawn, page, oldestOf(above, timeOf), timeOf);
}

function reconciledWithin<Row extends LogRow, Cursor>(
  drawn: readonly Row[],
  read: LogPage<Row, Cursor>,
  ceiling: Row | undefined,
  timeOf: RowTime<Row>,
): Reconciled<Row> {
  const fresh = new Set(read.rows.map((row) => row.id));
  const floor = oldestOf(read.rows, timeOf);
  const left = drawn.filter((row) => !fresh.has(row.id));

  const aboveFloor = (row: Row) =>
    read.before === undefined || (floor !== undefined && standing(row, floor, timeOf) > 0);

  const within = (row: Row) =>
    aboveFloor(row) && (ceiling === undefined || standing(row, ceiling, timeOf) < 0);

  return {
    gone: left.flatMap((row) => (within(row) ? [row.id] : [])),
    unverified: left.filter((row) => !within(row)),
  };
}

export function spanReadAgain<Row extends LogRow, Cursor, E, R>(
  stood: LogWindow<Row, Cursor>,
  drawn: readonly Row[],
  read: (before: Cursor | undefined) => Effect.Effect<LogPage<Row, Cursor> | undefined, E, R>,
  timeOf: RowTime<Row>,
): Effect.Effect<SpanRead<Row, Cursor> | undefined, E, R> {
  return Effect.gen(function* () {
    const oldest = oldestOf(drawn, timeOf);
    const most = (stood.starts?.length ?? 0) + 1 + SPAN_PAGES_BEYOND;
    let window: LogWindow<Row, Cursor> | undefined;
    let reached = false;

    for (let pages = 0; pages < most && !reached; pages += 1) {
      const before = window?.before;
      const page = yield* read(before);

      if (page === undefined) return undefined;
      window = withPageRead(window, before, page) ?? window;

      reached =
        page.before === undefined ||
        oldest === undefined ||
        page.rows.some((row) => standing(row, oldest, timeOf) <= 0);
    }

    if (window === undefined) return undefined;

    return { window, ...reconciled(drawn, window, timeOf) };
  });
}

export function rowsJoined<Row extends LogRow>(
  first: readonly Row[],
  second: readonly Row[],
): readonly Row[] {
  const ids = new Set(first.map((row) => row.id));

  return [...first, ...second.filter((row) => !ids.has(row.id))];
}

export function keptPages<Row extends LogRow, Cursor>(
  window: LogWindow<Row, Cursor>,
  room: number,
): LogWindow<Row, Cursor> {
  return keptRun(window, room, (row) => JSON.stringify(row).length);
}
