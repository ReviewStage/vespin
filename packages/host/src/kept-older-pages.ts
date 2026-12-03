/**
 * kept-older-pages.ts -- the older pages of a settled list a reader scrolled to, such as All's older Inbox items or a workspace's Done tasks, held as a kept log so a launch draws them at once, read again fresh before it pages on past them.
 *
 * A settled list is read a page at a time, newest first, each page below
 * the cursor the one before named. Behind Instant surfaces the pages read
 * are held as a log (`kept-log.ts`): each page laid below the last
 * (`withOlderPage`), the newest in place of nothing, and a launch keeps the
 * run of them a bound allows (`keptRun`), cut where a page began, so the cut
 * names where the page older than it is read.
 *
 * A window drawing a kept run pages on past it, never through it again: as
 * its list asks for the newest page, the run is read again from its newest
 * page down, each page below the cursor the fresh page before it named,
 * until a page reaches when the run's oldest row last moved, or the
 * list's end, a bound apart (`spanReadAgain`). Note that this is what lets a
 * row deleted or refused since go: a settled list is ordered by when each
 * row last moved, so a page joined by id over what is held cannot say which
 * rows between it left, while fresh pages answer every row that still stands
 * newer than the oldest they hold, and a kept row they reach past and hold no
 * more is gone (`reconciled`). One the bound left them short of stays drawn,
 * unverified, until a page below reaches it. The fresh run takes the kept
 * one's place, and the list pages on below its cursor.
 */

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

/** The most pages a kept run is read again by before its list pages on past what they reached, beyond the pages it began with. */
const SPAN_PAGES_BEYOND = 1;

/** When a row last moved, as its list orders it, newest first, its id breaking a tie: an Inbox item's last update, a task's finish. */
export type RowTime<Row> = (row: Row) => number;

/** The rows a launch before drew that a fresh read now says of: those gone from it, and those it has not yet reached, still to be said of. */
export interface Reconciled<Row> {
  readonly gone: readonly string[];
  readonly unverified: readonly Row[];
}

/** A kept run read again: its fresh window, and what it says of the rows the kept one drew (`reconciled`). */
interface SpanRead<Row, Cursor> extends Reconciled<Row> {
  readonly window: LogWindow<Row, Cursor>;
}

/** How the newest page of a span read fresh is laid: over nothing, so the page stands whole. */
function freshLay<Row extends LogRow>(): NewestLay<Row> {
  return { apply: (_held, page) => page, dropsNewer: true, drawsGaps: false };
}

/**
 * `held` with a page laid: the newest, read where `before` names none, in
 * place of every row held, since what a settled list held before it may
 * have moved; an older one below the rows held where it was read below
 * their cursor, and none where it no longer meets them, as once a newer
 * page took their place.
 */
export function withPageRead<Row extends LogRow, Cursor>(
  held: LogWindow<Row, Cursor> | undefined,
  before: Cursor | undefined,
  page: LogPage<Row, Cursor>,
): LogWindow<Row, Cursor> | undefined {
  if (before === undefined) return withNewestPage(undefined, page, freshLay<Row>());

  return withOlderPage(held, before, page);
}

/**
 * How `one` stands against `other` in a settled list's order, newest first:
 * above it where positive. Note that the service orders by when each row
 * last moved, then by its id, both newest first, so two rows that moved in
 * one millisecond are told apart as it tells them; an Inbox item's instant
 * the service keeps finer than the millisecond it answers, which only rows
 * written in one transaction share, and those it orders by id too.
 */
function standing<Row extends LogRow>(one: Row, other: Row, timeOf: RowTime<Row>): number {
  const moved = timeOf(one) - timeOf(other);

  if (moved !== 0) return moved;

  return one.id < other.id ? -1 : one.id > other.id ? 1 : 0;
}

/** The oldest of `rows` in their list's order; none of none. */
function oldestOf<Row extends LogRow>(rows: readonly Row[], timeOf: RowTime<Row>): Row | undefined {
  return rows.reduce<Row | undefined>(
    (oldest, row) => (oldest === undefined || standing(row, oldest, timeOf) < 0 ? row : oldest),
    undefined,
  );
}

/**
 * What `window`, read fresh, says of `drawn`, rows a launch before kept:
 * each it holds is the service's again; each it does not hold is gone where
 * `window` reaches past its place, as `timeOf` read it as kept, since the
 * fresh pages answer every row that still stands above the oldest they hold,
 * or every row at all once they reach the list's end; and each below that
 * stays unverified until a page below reaches it. Note that a row is judged
 * by its place as kept, never by where it was drawn, so one that moved
 * since, as a task finished again, still stands among the fresh rows, and its
 * old neighbors are not taken for gone.
 */
function reconciled<Row extends LogRow, Cursor>(
  drawn: readonly Row[],
  window: LogWindow<Row, Cursor>,
  timeOf: RowTime<Row>,
): Reconciled<Row> {
  return reconciledWithin(drawn, window, undefined, timeOf);
}

/**
 * What `page`, read below the cursor the rows `above` ended at, says of
 * `drawn`: as `reconciled` says, but only of the rows below the oldest of
 * `above`, since a page read below a cursor answers no row above it; those
 * at or above it stay as they stood.
 */
export function reconciledBelow<Row extends LogRow, Cursor>(
  drawn: readonly Row[],
  page: LogPage<Row, Cursor>,
  above: readonly Row[],
  timeOf: RowTime<Row>,
): Reconciled<Row> {
  return reconciledWithin(drawn, page, oldestOf(above, timeOf), timeOf);
}

/** What `read` says of `drawn` among the rows below `ceiling`, all where none is named: each of them it does not hold is gone where above the oldest it holds, or at all where it reached the list's end; the rest stay unverified. */
function reconciledWithin<Row extends LogRow, Cursor>(
  drawn: readonly Row[],
  read: LogPage<Row, Cursor>,
  ceiling: Row | undefined,
  timeOf: RowTime<Row>,
): Reconciled<Row> {
  const fresh = new Set(read.rows.map((row) => row.id));
  const floor = oldestOf(read.rows, timeOf);
  const left = drawn.filter((row) => !fresh.has(row.id));

  // Note that a read holding no row says of none unless it reached the list's end.
  const aboveFloor = (row: Row) =>
    read.before === undefined || (floor !== undefined && standing(row, floor, timeOf) > 0);

  const within = (row: Row) =>
    aboveFloor(row) && (ceiling === undefined || standing(row, ceiling, timeOf) < 0);

  return {
    gone: left.flatMap((row) => (within(row) ? [row.id] : [])),
    unverified: left.filter((row) => !within(row)),
  };
}

/**
 * `stood`'s span read again fresh through `read`, from its newest page
 * down, each page below the cursor the fresh page before it named, until a
 * page reaches the place of the oldest of the rows `drawn`, or the list's
 * end, or as many pages as `stood` held and one more were read; none where a
 * page was not answered. What it says of `drawn`, the rows the windows draw
 * of it, `stood`'s and those a launch before kept still unverified, is
 * `reconciled`'s.
 */
export function spanReadAgain<Row extends LogRow, Cursor, E, R>(
  stood: LogWindow<Row, Cursor>,
  drawn: readonly Row[],
  read: (before: Cursor | undefined) => Effect.Effect<LogPage<Row, Cursor> | undefined, E, R>,
  timeOf: RowTime<Row>,
): Effect.Effect<SpanRead<Row, Cursor> | undefined, E, R> {
  return Effect.gen(function* () {
    const oldest = oldestOf(drawn, timeOf);
    // Note that an older page's start is the row the page above it began at, so the pages held are one more than their starts.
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

/** `first`'s rows, then each of `second`'s whose id `first` holds not. */
export function rowsJoined<Row extends LogRow>(
  first: readonly Row[],
  second: readonly Row[],
): readonly Row[] {
  const ids = new Set(first.map((row) => row.id));

  return [...first, ...second.filter((row) => !ids.has(row.id))];
}

/** The run of `window` a launch keeps: its newest pages, as far back as `room` characters of each row's JSON allow, cut where a page began. */
export function keptPages<Row extends LogRow, Cursor>(
  window: LogWindow<Row, Cursor>,
  room: number,
): LogWindow<Row, Cursor> {
  return keptRun(window, room, (row) => JSON.stringify(row).length);
}
