/**
 * inbox-rows.ts -- the Inbox's items as a screen reads them where they are kept on disk: a live query over the pool's kept collection, the same query over the rows a member's writes draw, and the two merged (`@repo/host/inbox-rows`).
 *
 * The kept collection loads from the account's database only what the
 * query's filter finds there, and hands the query each change as it lands,
 * so a delivery costs the rows it moved. The rows the writes standing draw
 * are few, held by the pool in one collection of their own made with the
 * kind (`StandingRows.drawn`), so the same query, declared once, runs over
 * them with the same filter, and the merge takes each key a write stands
 * over from them.
 */

import type { InboxMessage } from "@repo/features/inbox-wire";
import {
  INBOX_REACH,
  type InboxReach,
  type InboxRowsSource,
  inboxRowsMerged,
  inboxRowsWhere,
  type PlacedInboxRow,
  threadMessagesWhere,
  threadOfRows,
} from "@repo/host/inbox-rows";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import type { Collection, InitialQueryBuilder } from "@tanstack/react-db";
import { Equal } from "effect";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useInboxRowsSource } from "../host/host-provider.js";
import { useWindow } from "../host/use-window.js";

/** What a reader of nothing hears: never anything. */
const NOTHING_TO_HEAR = () => undefined;

/** No write standing over any row. */
const NONE_PENDING: ReadonlyMap<string, PlacedInboxRow> = new Map();

/** The query a screen reads `source`'s rows by, as far as `reach` reads. */
function rowsQuery(
  q: InitialQueryBuilder,
  source: Collection<PlacedInboxRow, string>,
  reach: InboxReach,
) {
  const rows = q.from({ item: source });

  return reach.kind === INBOX_REACH.WHOLE
    ? rows
    : rows.where(({ item }) => inboxRowsWhere(item, reach));
}

/** The kind's collection and the rows its writes draw as they stand, read again each time they move. */
function useStanding(source: InboxRowsSource) {
  const [moves, moved] = useReducer((count: number) => count + 1, 0);

  // Note that the rows are read again once the watch stands, since a move between the render's read and the watch is told nobody.
  useEffect(() => {
    const stop = source.watch(moved);
    moved();

    return stop;
  }, [source]);

  // Note that `moves` is read only to read the rows again each time they move.
  return useMemo(() => (moves >= 0 ? source.standing() : undefined), [source, moves]);
}

/** A row's own fields, TanStack's virtual ones (`$…`) left out, for the probe's compare. */
function ownFields(row: object): object {
  return Object.fromEntries(Object.entries(row).filter(([name]) => !name.startsWith("$")));
}

/**
 * The Inbox's items as far as `reach` reads, each a write stands over as it
 * draws it; none while nothing reads (`reach` none) or the query has not
 * loaded yet.
 */
export function useInboxRows(reach: InboxReach | undefined): readonly PlacedInboxRow[] | undefined {
  const standing = useStanding(useInboxRowsSource());
  const collection = standing?.collection;
  const drawnSource = standing?.drawn;
  const pending = standing?.pending ?? NONE_PENDING;

  const kept = useWindow((q) =>
    reach === undefined || collection === undefined ? undefined : rowsQuery(q, collection, reach),
  );

  const drawnRows = windowRows(
    useWindow((q) =>
      reach === undefined || drawnSource === undefined
        ? undefined
        : rowsQuery(q, drawnSource, reach),
    ),
  );

  // Note that only a settled read's rows stand here for now, never the last read's held over, since the thread's screen reads them as answered (`@repo/host/inbox-thread-standing`); the Inbox's screens take the window itself next.
  const keptRows = kept.status === WINDOW_READ.ROWS && kept.settled ? kept.rows : undefined;

  // Rig-only probe, never merged: of the kept rows a delivery hands back, how many are the very object, a new object reading the same, or moved.
  const probeLast = useRef(new Map<string, object>());

  useEffect(() => {
    if (keptRows === undefined) return;
    const last = probeLast.current;
    const next = new Map<string, object>();
    let same = 0;
    let rewritten = 0;
    let moved = 0;
    let fresh = 0;

    for (const row of keptRows) {
      const was = last.get(row.id);
      next.set(row.id, row);

      if (was === undefined) fresh += 1;
      else if (was === row) same += 1;
      else if (Equal.equals(ownFields(was), ownFields(row))) rewritten += 1;
      else moved += 1;
    }

    probeLast.current = next;
    (globalThis as { __vespinCountProbe?: (name: string, n: number) => void }).__vespinCountProbe?.(
      "keptRows:sameObject",
      same,
    );
    (globalThis as { __vespinCountProbe?: (name: string, n: number) => void }).__vespinCountProbe?.(
      "keptRows:rewrittenSame",
      rewritten,
    );
    (globalThis as { __vespinCountProbe?: (name: string, n: number) => void }).__vespinCountProbe?.(
      "keptRows:moved",
      moved,
    );
    (globalThis as { __vespinCountProbe?: (name: string, n: number) => void }).__vespinCountProbe?.(
      "keptRows:fresh",
      fresh,
    );
    (globalThis as { __vespinCountProbe?: (name: string, n: number) => void }).__vespinCountProbe?.(
      "keptRows:answers",
      1,
    );
  }, [keptRows]);

  return useMemo(
    () => (keptRows === undefined ? undefined : inboxRowsMerged(keptRows, drawnRows, pending)),
    [keptRows, drawnRows, pending],
  );
}

/**
 * The row of the thread `id` names as the kind's collection holds it now,
 * every write standing drawn over it (`InboxRowsSource.row`), read in the
 * render itself with no query, so a thread a list drew draws in its screen's
 * first frame, and read again as the kind or a write over it moves; none
 * where nothing is named or the collection holds no such row.
 */
export function useInboxRow(id: string | undefined): PlacedInboxRow | undefined {
  const source = useInboxRowsSource();

  const subscribe = useCallback(
    (heard: () => void) => (id === undefined ? NOTHING_TO_HEAR : source.watch(heard)),
    [source, id],
  );

  // Note that the source answers the very row until it moves, so the screen draws again only as its own row does, never as another row of the kind moves.
  return useSyncExternalStore(subscribe, () => (id === undefined ? undefined : source.row(id)));
}

/**
 * The messages of the thread `threadId` names, oldest first, read from the
 * kind they are kept in on disk as the thread opens, so a launch never reads
 * a thread it does not show; none where nothing keeps them, as where the
 * Inbox is held in memory, or before the query has loaded.
 */
export function useThreadMessages(
  threadId: string | undefined,
): readonly InboxMessage[] | undefined {
  const source = useInboxRowsSource();
  // Note that the standing is read only to hear the message kind made, which the follow stands on after the screen first draws.
  const standing = useStanding(source);
  const messages = standing === undefined ? undefined : source.messages();

  const kept = useWindow((q) =>
    threadId === undefined || messages === undefined
      ? undefined
      : q
          .from({ message: messages })
          .where(({ message }) => threadMessagesWhere(message, threadId)),
  );

  // Note that only a settled read's messages stand, never the last thread's held over while the next one's load, so a thread never draws another's messages.
  const rows = kept.status === WINDOW_READ.ROWS && kept.settled ? kept.rows : undefined;

  return useMemo(() => (rows === undefined ? undefined : threadOfRows(rows)), [rows]);
}

/** No kept message answers a search: what one reads before its query answers, or where nothing is typed. */
const NONE_SEARCHED: ReadonlyMap<string, readonly string[]> = new Map();

/**
 * Each thread whose kept messages say any of `tokens`, with those they say,
 * as the kept words find them in SQLite off the JavaScript thread
 * (`InboxRowsSource.threadsSaying`), so a keystroke waits on no read of the
 * messages. A search typed anew asks anew, as it does each time the kept
 * words are written while it stands, and the answer to one it replaced is
 * let go unheard, so typing never draws an older search's. None
 * where nothing is typed, and none found before the first answer.
 */
export function useSearchedWords(
  tokens: readonly string[],
): ReadonlyMap<string, readonly string[]> {
  const source = useInboxRowsSource();
  const [searched, setSearched] = useState(NONE_SEARCHED);
  const [written, wrote] = useReducer((count: number) => count + 1, 0);
  const typed = tokens.length > 0;

  // Note that a search standing hears each write of the kept words, so a message that lands saying a word typed brings its thread in as it lands.
  useEffect(() => (typed ? source.wordsMoved(wrote) : undefined), [source, typed]);

  useEffect(() => {
    let current = true;

    if (tokens.length === 0) setSearched(NONE_SEARCHED);
    else
      source.threadsSaying(tokens).then(
        (found) => {
          if (current) setSearched(found);
        },
        // Note that a search the database would not answer finds by each row's own words alone.
        () => {
          if (current) setSearched(NONE_SEARCHED);
        },
      );

    return () => {
      current = false;
    };
  }, [source, tokens, written]);

  return tokens.length === 0 ? NONE_SEARCHED : searched;
}
