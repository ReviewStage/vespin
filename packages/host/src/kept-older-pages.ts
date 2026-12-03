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
 * until a page reaches the run's oldest row or the list's end, a bound
 * apart (`spanReadAgain`). Note that this is what lets a row deleted or
 * refused since go: a settled list is ordered by when each row last moved,
 * so a page joined by id over what is held cannot say which rows between it
 * left, while the span read again in full answers every row that still
 * stands in it, and what it holds no more is gone. The fresh run takes the
 * kept one's place, and the list pages on below its cursor.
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

/** A kept run read again: its fresh window, and the rows the kept one held that the fresh one no longer does, which are gone where the span was read in full. */
interface SpanRead<Row, Cursor> {
  readonly window: LogWindow<Row, Cursor>;
  readonly gone: readonly string[];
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
 * `stood`'s span read again fresh through `read`, from its newest page
 * down, each page below the cursor the fresh page before it named, until a
 * page reaches the oldest row it held or the list's end, or as many pages
 * as it held and one more were read; none where a page was not
 * answered. Note that only a span read in full says which of its rows are
 * gone, so one the bound cut short lets none go.
 */
export function spanReadAgain<Row extends LogRow, Cursor, E, R>(
  stood: LogWindow<Row, Cursor>,
  read: (before: Cursor | undefined) => Effect.Effect<LogPage<Row, Cursor> | undefined, E, R>,
): Effect.Effect<SpanRead<Row, Cursor> | undefined, E, R> {
  return Effect.gen(function* () {
    const oldest = stood.rows[0]?.id;
    // Note that an older page's start is the row the page above it began at, so the pages held are one more than their starts.
    const most = (stood.starts?.length ?? 0) + 1 + SPAN_PAGES_BEYOND;
    let window: LogWindow<Row, Cursor> | undefined;
    let reached = false;

    for (let pages = 0; pages < most && !reached; pages += 1) {
      const before = window?.before;
      const page = yield* read(before);

      if (page === undefined) return undefined;
      window = withPageRead(window, before, page) ?? window;
      reached = page.before === undefined || page.rows.some((row) => row.id === oldest);
    }

    if (window === undefined) return undefined;
    const fresh = new Set(window.rows.map((row) => row.id));
    const gone = reached ? stood.rows.flatMap((row) => (fresh.has(row.id) ? [] : [row.id])) : [];

    return { window, gone };
  });
}

/** The run of `window` a launch keeps: its newest pages, as far back as `room` characters of each row's JSON allow, cut where a page began. */
export function keptPages<Row extends LogRow, Cursor>(
  window: LogWindow<Row, Cursor>,
  room: number,
): LogWindow<Row, Cursor> {
  return keptRun(window, room, (row) => JSON.stringify(row).length);
}
