/**
 * kept-log.ts -- a paged log a window draws, such as an agent's transcript: the rows held joined by id as each page lands, never replaced, the gaps between them, and the run of them a launch keeps.
 *
 * A log is read in pages: its newest page, the rows moved past a cursor,
 * and the older pages a reader scrolls back to, each read below a cursor the
 * page before it named. What a window holds of one (`LogWindow`) is its
 * rows, oldest first, where the page older than them is read (`before`), the
 * runs not read between rows it holds (`gaps`), and where each page laid on
 * it began (`starts`), each a place the window may be cut with a cursor
 * below it.
 *
 * Every page is laid over what is held, never in its place, by one rule: a
 * page landing after a window drew the log may update rows in place and lay
 * rows after them, but never removes, reorders, or lays a row before one
 * drawn, except one the service itself moved or let go. So a newest page is
 * joined on by id (`withNewestPage`), one that reaches none of the rows held
 * laid after them with the rows between as a gap, read as a reader reaches
 * it (`withGapPage`); an older page is laid below them (`withOlderPage`);
 * and the rows moved past a cursor are laid over them (`withRowsPage`). A
 * window whose client draws no gap (`DrawsGaps`) takes a newest page that
 * reaches none of its rows in their place, so no row goes unread between
 * those it draws.
 *
 * What a launch keeps of a log (`keptRun`) is its newest unbroken run, above
 * every gap, from the newest page told back as far as a bound allows, cut
 * where a page began, so the cut names where older than it is read.
 */

/** A row of a log, known by its id. */
export interface LogRow {
  readonly id: string;
}

/** A run of a log's rows not read: newer than the row `below` names, the newest held under it, and older than those held over it, whose next page is read below `before`. */
export interface LogGap<Cursor> {
  readonly before: Cursor;
  readonly below: string;
}

/** Where a page laid on a log begins: its oldest row, and where the page older than it is read; none where nothing older stands. */
interface LogStart<Cursor> {
  readonly from: string;
  readonly before?: Cursor;
}

/** A page of a log, oldest row first, and where the page older than it is read; none where it reaches the log's start. */
export interface LogPage<Row, Cursor> {
  readonly rows: readonly Row[];
  readonly before?: Cursor;
}

/** What a window holds of a log: its rows, oldest first, where older than them is read, its gaps, newest first, and where each page laid on it began, newest first. */
export interface LogWindow<Row, Cursor> extends LogPage<Row, Cursor> {
  readonly gaps?: readonly LogGap<Cursor>[];
  readonly starts?: readonly LogStart<Cursor>[];
}

/** How a page's rows are laid on those held: each held row it carries taking its place, keeping its identity where nothing in it changed, the rest after them, oldest first. */
export type LogApply<Row> = (held: readonly Row[], page: readonly Row[]) => readonly Row[];

/** How a newest page is joined on (`withNewestPage`). */
export interface NewestLay<Row> {
  readonly apply: LogApply<Row>;
  /** Whether rows held newer than the newest the page carries are let go, as where it was read at another rewind than the window held, or over a window a launch before kept, whose newest it stands in place of. */
  readonly dropsNewer: boolean;
  /** Whether the windows draw a log's gaps (`DrawsGaps`), so a page reaching none of the rows held is laid after them; none takes it in their place. */
  readonly drawsGaps: boolean;
}

/** `rows`, `before`, `gaps`, and `starts` as one window, each list left out where it holds none. */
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

/** `start` as its own value, its `before` left out where none stands. */
function startOf<Cursor>(from: string, before: Cursor | undefined): LogStart<Cursor> {
  return before === undefined ? { from } : { from, before };
}

/** Each of `starts` whose row still stands in `rows`, once, the newest first. */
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

/**
 * A newest page joined onto the rows held, oldest first: those held older
 * than the first the page carries, none where the page holds the log from
 * its start, then the page's, each standing as the row held under its id
 * where nothing in it changed (`apply`), so a row held keeps its place and
 * its identity; then, unless `dropsNewer`, those held newer than the newest
 * the page carries. A row held among the page's that it no longer carries is
 * let go; where the page meets none held, every one held stands before it.
 */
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

/**
 * Whether a newest page meets the rows held, so joining it leaves no gap: it
 * holds the whole log, or one of the rows held, since both run unbroken to
 * their ends.
 */
function logMeets<Row extends LogRow>(held: readonly Row[], page: LogPage<Row, unknown>): boolean {
  if (page.before === undefined) return true;
  const ids = new Set(page.rows.map((row) => row.id));

  return held.some((row) => ids.has(row.id));
}

/**
 * A newest page laid over the window held, whether this session read it or
 * a launch before kept it. Note that a newest page stands for the rows it
 * carries and those between them alone, so it lets go only the rows held
 * among them it no longer carries, as a rewind or a delete dropped, and
 * every row held older than it stands where it was drawn. One that meets
 * none held is laid after them, the rows between a gap read below the page's
 * own `before`, unless the windows draw no gap, where it takes their place.
 * Only a newest page closes a gap it reaches, since it runs unbroken to the
 * log's newest; and the window is read below where the page says only where
 * it holds nothing older, since a row held older than the page is read below
 * where the window already was. The page's start is the window's newest, and
 * every start it now covers is let go.
 */
export function withNewestPage<Row extends LogRow, Cursor>(
  stood: LogWindow<Row, Cursor> | undefined,
  page: LogPage<Row, Cursor>,
  lay: NewestLay<Row>,
): LogWindow<Row, Cursor> {
  const apart = stood !== undefined && stood.rows.length > 0 && !logMeets(stood.rows, page);
  const was = apart && !lay.drawsGaps ? undefined : stood;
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

/** The rows a page read past the window's cursor carries laid over it (`apply`), its older cursor and its starts as they stood, and every gap whose row under it still stands, since such a page may carry that row alone. */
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

/**
 * `held` with an older page read below `before` laid before its rows, those
 * it holds already left out, and the place the page older still is read
 * below; none where its rows no longer begin at `before`, as once a newer
 * page took their place, so no gap is left. Note that the row the window
 * began at becomes a start, read below `before`.
 */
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

/**
 * `held` with a page read into one of its gaps, below the gap's `before`,
 * laid inside it: after the rows under the gap, up to the one it names as
 * `below`, those the page carries that are not held, then the rest; the gap
 * closed where the page reached the rows under it or the log's start, else
 * read below where the page says. Note that no row held moves, and the
 * window's own older cursor stands, so a page read below the window never
 * lands inside a gap; and that the row the gap's top began at becomes a
 * start, read below the gap's `before`.
 */
export function withGapPage<Row extends LogRow, Cursor>(
  held: LogWindow<Row, Cursor>,
  gap: LogGap<Cursor>,
  page: LogPage<Row, Cursor>,
): LogWindow<Row, Cursor> {
  const ids = new Set(held.rows.map((row) => row.id));
  const under = held.rows.findIndex((row) => row.id === gap.below);
  // Note that only the rows the page carries newer than every one held stand inside the gap, since those older than the newest held under it stand below the window, which its own older page reads.
  const reached = page.rows.findLastIndex((row) => ids.has(row.id));
  const fill = page.rows.slice(reached + 1);
  const closes = page.before === undefined || reached >= 0;

  // Note that the page runs unbroken up to the gap, so a row held under it, from the oldest the page carries or the log's start, that the page no longer carries is one a rewind elsewhere let go.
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

/**
 * The run of `window` a launch keeps: the rows above its newest gap, from
 * the newest page told (its newest start) back as far as `room`, in what
 * `sizeOf` counts, allows, cut where a page began so the cut names where
 * older than it is read, with the starts it holds. Note that the newest page
 * is kept whole however large, since a launch that drew part of it would
 * draw older rows above those the service then answers; and that a window
 * no newest page was told over, as one a launch before kept and not read
 * again, keeps what it holds.
 */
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

  // The places the run may be cut, newest first: the newest start, each older start in the run, then the run's own bottom.
  const cuts = [
    { at: floor, before: newest.before },
    ...(window.starts ?? []).slice(1).flatMap((start) => {
      const index = at.get(start.from);

      return index === undefined || index >= floor ? [] : [{ at: index, before: start.before }];
    }),
    ...(floor > 0 ? [{ at: 0, before: gap === undefined ? window.before : gap.before }] : []),
  ];

  let cut = { at: floor, before: newest.before };
  let size = 0;
  let measured = run.length;

  for (const each of room > 0 ? cuts : []) {
    for (const row of run.slice(each.at, measured)) size += sizeOf(row);
    measured = each.at;

    if (each.at < floor && size > room) break;
    cut = each;
  }

  const rows = run.slice(cut.at);
  const starts = (window.starts ?? []).filter((start) => (at.get(start.from) ?? -1) >= cut.at);

  return windowOf(rows, cut.before, [], starts);
}
