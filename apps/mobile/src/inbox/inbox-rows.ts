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
  type ThreadMessage,
  threadMessagesWhere,
  threadOfRows,
  threadsMessagesWhere,
} from "@repo/host/inbox-rows";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import type { Collection, InitialQueryBuilder } from "@tanstack/react-db";
import { useCallback, useEffect, useMemo, useReducer, useState, useSyncExternalStore } from "react";
import { useInboxRowsSource } from "../host/host-provider.js";
import { useWindow } from "../host/use-window.js";

/** What a reader of nothing hears: never anything. */
const NOTHING_TO_HEAR = () => undefined;

/** No write standing over any row. */
const NONE_PENDING: ReadonlyMap<string, PlacedInboxRow> = new Map();

/** The number each collection the kind's rows stood in was given as first read, kept without holding the collection. */
const PLACES = new WeakMap<Collection<PlacedInboxRow, string>, number>();

/** No collection standing yet. */
const NO_PLACE = 0;

/** The last number a collection was given. */
let lastPlace = NO_PLACE;

/** The number `collection` was given as first read, or the next one where it has none yet. */
function placeOf(collection: Collection<PlacedInboxRow, string> | undefined): number {
  if (collection === undefined) return NO_PLACE;
  const given = PLACES.get(collection);

  if (given !== undefined) return given;
  lastPlace += 1;
  PLACES.set(collection, lastPlace);

  return lastPlace;
}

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

/**
 * Which collection the kind's rows stand in now, as a number that moves each
 * time the pool makes it again, as a sign-in opens the account's database;
 * none while none stands. A reader that outlives the account's database is
 * keyed by it, because TanStack DB refuses a mounted live query that reads a
 * second collection under an id it read before
 * (`SourceCollectionIdReuseError`), and every account's database names the
 * kind's collection the same.
 */
export function useInboxRowsPlace(): number {
  return placeOf(useStanding(useInboxRowsSource())?.collection);
}

/**
 * The Inbox's items as far as `reach` reads, each a write stands over as it
 * draws it, a list's last rows held while a rebuilt read loads; none while
 * nothing reads (`reach` none) or the query has not loaded yet.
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

  // Note that a list holds its last rows while a rebuilt read loads, as a scope switched or a thread picked on the iPad rebuilds it, so it never draws a frame of nothing (`useWindow`); a thread's own read takes only a settled read's, since its screen reads them as answered (`@repo/host/inbox-thread-standing`).
  const holdsLast = reach?.kind !== INBOX_REACH.THREAD;

  const keptRows =
    kept.status === WINDOW_READ.ROWS && (kept.settled || holdsLast) ? kept.rows : undefined;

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

/** No threads' messages read, as `useThreadsMessages` answers before its query loads or where none is named. */
const NO_THREADS_MESSAGES: ReadonlyMap<string, readonly InboxMessage[]> = new Map();

/**
 * The messages of each thread `threadIds` names, oldest first, by the
 * thread, read in one query from the kind they are kept in on disk, as
 * `useThreadMessages` reads one thread's, such as a Manager's thread
 * reading its asks' whole Inbox threads; none where nothing keeps them or
 * before the query has loaded, so its reader stands on the rows' tails.
 */
export function useThreadsMessages(
  threadIds: readonly string[],
): ReadonlyMap<string, readonly InboxMessage[]> {
  const source = useInboxRowsSource();
  const standing = useStanding(source);
  const messages = standing === undefined ? undefined : source.messages();

  const kept = useWindow((q) =>
    threadIds.length === 0 || messages === undefined
      ? undefined
      : q
          .from({ message: messages })
          .where(({ message }) => threadsMessagesWhere(message, threadIds)),
  );

  const rows = kept.status === WINDOW_READ.ROWS && kept.settled ? kept.rows : undefined;

  return useMemo(() => {
    if (rows === undefined) return NO_THREADS_MESSAGES;
    const byThread = new Map<string, ThreadMessage[]>();

    for (const row of rows)
      byThread.set(row.threadId, [...(byThread.get(row.threadId) ?? []), row]);

    return new Map(
      [...byThread].map(([threadId, held]) => [threadId, threadOfRows(held)] as const),
    );
  }, [rows]);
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
