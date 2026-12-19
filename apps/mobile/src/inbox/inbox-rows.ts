import type { InboxMessage } from "@repo/features/inbox-wire";
import { selectInboxHoldings } from "@repo/host/app-state-reads";
import {
  INBOX_REACH,
  type InboxReach,
  type InboxRowsSource,
  inboxKeptSlices,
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
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useReducer, useState, useSyncExternalStore } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useInboxRowsSource } from "../host/host-provider.js";
import { useWindow } from "../host/use-window.js";
import { noteInboxKeptStore, noteInboxThreadsKept } from "./inbox-threads-kept.js";

const NOTHING_TO_HEAR = () => undefined;

const NONE_PENDING: ReadonlyMap<string, PlacedInboxRow> = new Map();

const PLACES = new WeakMap<Collection<PlacedInboxRow, string>, number>();

const NO_PLACE = 0;

let lastPlace = NO_PLACE;

function placeOf(collection: Collection<PlacedInboxRow, string> | undefined): number {
  if (collection === undefined) return NO_PLACE;
  const given = PLACES.get(collection);

  if (given !== undefined) return given;
  lastPlace += 1;
  PLACES.set(collection, lastPlace);

  return lastPlace;
}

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

function useStanding(source: InboxRowsSource) {
  const [moves, moved] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    const stop = source.watch(moved);
    moved();

    return stop;
  }, [source]);

  const standing = useMemo(() => (moves >= 0 ? source.standing() : undefined), [source, moves]);

  useEffect(() => {
    if (standing !== undefined) noteInboxKeptStore(standing.onDisk);
  }, [standing]);

  return standing;
}

type KeptCollection = NonNullable<ReturnType<InboxRowsSource["standing"]>>["collection"];

function useKeptSlices(
  collection: KeptCollection | undefined,
  onDisk: boolean,
): readonly PlacedInboxRow[] | undefined {
  const slices = useMemo(
    () => (collection === undefined ? undefined : inboxKeptSlices(collection, Date.now())),
    [collection],
  );

  const subscribe = useCallback(
    (heard: () => void) => (slices === undefined ? NOTHING_TO_HEAR : slices.watch(heard)),
    [slices],
  );

  const read = useSyncExternalStore(subscribe, () => slices?.read());

  useEffect(() => {
    if (onDisk && read?.whole === true) noteInboxThreadsKept(read.rows.length);
  }, [onDisk, read]);

  return read?.rows;
}

export function useInboxRowsPlace(): number {
  return placeOf(useStanding(useInboxRowsSource())?.collection);
}

export function useInboxRows(reach: InboxReach | undefined): readonly PlacedInboxRow[] | undefined {
  const standing = useStanding(useInboxRowsSource());
  const collection = standing?.collection;
  const drawnSource = standing?.drawn;
  const pending = standing?.pending ?? NONE_PENDING;

  const sliced = reach?.kind === INBOX_REACH.WHOLE;

  const kept = useWindow((q) =>
    reach === undefined || sliced || collection === undefined
      ? undefined
      : rowsQuery(q, collection, reach),
  );

  const keptSlices = useKeptSlices(sliced ? collection : undefined, standing?.onDisk === true);

  const drawnRows = windowRows(
    useWindow((q) =>
      reach === undefined || drawnSource === undefined
        ? undefined
        : rowsQuery(q, drawnSource, reach),
    ),
  );

  const holdsLast = reach?.kind !== INBOX_REACH.THREAD;

  const keptRows = sliced
    ? keptSlices
    : kept.status === WINDOW_READ.ROWS && (kept.settled || holdsLast)
      ? kept.rows
      : undefined;

  return useMemo(
    () => (keptRows === undefined ? undefined : inboxRowsMerged(keptRows, drawnRows, pending)),
    [keptRows, drawnRows, pending],
  );
}

export function useInboxRow(id: string | undefined): PlacedInboxRow | undefined {
  const source = useInboxRowsSource();

  const subscribe = useCallback(
    (heard: () => void) => (id === undefined ? NOTHING_TO_HEAR : source.watch(heard)),
    [source, id],
  );

  return useSyncExternalStore(subscribe, () => (id === undefined ? undefined : source.row(id)));
}

export function useThreadMessages(
  threadId: string | undefined,
): readonly InboxMessage[] | undefined {
  const source = useInboxRowsSource();
  const standing = useStanding(source);
  const messages = standing === undefined ? undefined : source.messages();

  const kept = useWindow((q) =>
    threadId === undefined || messages === undefined
      ? undefined
      : q
          .from({ message: messages })
          .where(({ message }) => threadMessagesWhere(message, threadId)),
  );

  const rows = kept.status === WINDOW_READ.ROWS && kept.settled ? kept.rows : undefined;

  return useMemo(() => (rows === undefined ? undefined : threadOfRows(rows)), [rows]);
}

const NO_THREADS_MESSAGES: ReadonlyMap<string, readonly InboxMessage[]> = new Map();

interface ThreadsMessagesRead {
  readonly byThread: ReadonlyMap<string, readonly InboxMessage[]>;
  readonly read: boolean;
}

const NO_THREADS_READ: ThreadsMessagesRead = { byThread: NO_THREADS_MESSAGES, read: true };

const THREADS_READING: ThreadsMessagesRead = { byThread: NO_THREADS_MESSAGES, read: false };

export function useThreadsMessages(
  threadIds: readonly string[],
): ReadonlyMap<string, readonly InboxMessage[]> {
  return useThreadsMessagesRead(threadIds).byThread;
}

export function useThreadsMessagesRead(threadIds: readonly string[]): ThreadsMessagesRead {
  const source = useInboxRowsSource();
  const standing = useStanding(source);
  const messages = standing === undefined ? undefined : source.messages();
  const { data: told } = useQuery({ ...appStateQuery, select: selectInboxHoldings });
  const asked = threadIds.length > 0 && told?.stored === true;

  const kept = useWindow((q) =>
    !asked || messages === undefined
      ? undefined
      : q
          .from({ message: messages })
          .where(({ message }) => threadsMessagesWhere(message, threadIds)),
  );

  const rows = kept.status === WINDOW_READ.ROWS && kept.settled ? kept.rows : undefined;
  const failed = kept.status === WINDOW_READ.FAILED;

  return useMemo(() => {
    if (!asked || failed) return NO_THREADS_READ;

    if (rows === undefined) return THREADS_READING;
    const byThread = new Map<string, ThreadMessage[]>();

    for (const row of rows)
      byThread.set(row.threadId, [...(byThread.get(row.threadId) ?? []), row]);

    return {
      byThread: new Map(
        [...byThread].map(([threadId, held]) => [threadId, threadOfRows(held)] as const),
      ),
      read: true,
    };
  }, [asked, failed, rows]);
}

const NONE_SEARCHED: ReadonlyMap<string, readonly string[]> = new Map();

export function useSearchedWords(
  tokens: readonly string[],
): ReadonlyMap<string, readonly string[]> {
  const source = useInboxRowsSource();
  const [searched, setSearched] = useState(NONE_SEARCHED);
  const [written, wrote] = useReducer((count: number) => count + 1, 0);
  const typed = tokens.length > 0;

  useEffect(() => (typed ? source.wordsMoved(wrote) : undefined), [source, typed]);

  useEffect(() => {
    let current = true;

    if (tokens.length === 0) setSearched(NONE_SEARCHED);
    else
      source.threadsSaying(tokens).then(
        (found) => {
          if (current) setSearched(found);
        },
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
