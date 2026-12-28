import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { type InboxFields, type InboxRow, inboxItemOfRow } from "@repo/features/inbox-digest";
import { inboxInOrder } from "@repo/features/inbox-live";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import { ROW_GONE, type RowCollection, type RowKind, rowOf, type StandingRows } from "@repo/sync";
import {
  and,
  createLiveQueryCollection,
  eq,
  gte,
  type IR,
  inArray,
  isUndefined,
  lt,
  not,
  or,
  type Ref,
} from "@tanstack/db";
import type { AppInboxItems, AppInboxRead } from "./app-state.js";
import {
  type InboxHoldings,
  type InboxItemsOf,
  inboxHoldingsWithOlder,
} from "./app-state-reads.js";
import {
  INBOX_THREAD,
  itemsByHolder,
  type PlacedInboxRow,
  threadRowOf,
} from "./inbox-collections.js";
import { INBOX_MESSAGE, type ThreadMessage } from "./inbox-messages.js";
import type { HeardWords } from "./kept-words.js";

export type { PlacedInboxRow } from "./inbox-collections.js";

export { type ThreadMessage, threadOfRows } from "./inbox-messages.js";

const FIRST_SPAN_MS = 24 * 60 * 60 * 1000;

const SLICE_ROWS = 200;

const FIRST_SCREEN_ROWS = 40;

const SPAN_GROWTH = 4;

export const INBOX_REACH = {
  ATTENTION: "attention",
  AGENT: "agent",
  THREAD: "thread",
  WHOLE: "whole",
} as const;

export type InboxReach =
  | { readonly kind: typeof INBOX_REACH.ATTENTION; readonly thread?: string }
  | { readonly kind: typeof INBOX_REACH.AGENT; readonly agentId: string }
  | { readonly kind: typeof INBOX_REACH.THREAD; readonly thread: string }
  | { readonly kind: typeof INBOX_REACH.WHOLE };

export type InboxFilteredReach = Exclude<InboxReach, { readonly kind: typeof INBOX_REACH.WHOLE }>;

export const INBOX_ATTENTION: InboxReach = { kind: INBOX_REACH.ATTENTION };

export const INBOX_WHOLE: InboxReach = { kind: INBOX_REACH.WHOLE };

export interface InboxReachHoldings<Item extends InboxFields> {
  readonly counted: InboxHoldings<Item>;
  readonly listed: InboxHoldings<Item>;
}

function itemsKept<Item>(
  lists: Readonly<Record<string, readonly InboxItem[]>> | undefined,
  kept: (item: InboxItem) => boolean,
  asItem: (item: InboxItem) => Item,
): Record<string, readonly Item[]> {
  return Object.fromEntries(
    Object.entries(lists ?? {}).flatMap(([holder, items]) => {
      const left = items.filter(kept).map(asItem);

      return left.length === 0 ? [] : [[holder, left] as const];
    }),
  );
}

export function openedBy(reach: InboxReach): string | undefined {
  return reach.kind === INBOX_REACH.ATTENTION || reach.kind === INBOX_REACH.THREAD
    ? reach.thread
    : undefined;
}

function olderAt<Item>(
  reach: InboxReach,
  older: AppInboxItems,
  asItem: (item: InboxItem) => Item,
): InboxItemsOf<Item> | undefined {
  const opened = openedBy(reach);

  if (reach.kind !== INBOX_REACH.WHOLE && opened === undefined) return undefined;
  const kept = (item: InboxItem) => opened === undefined || item.id === opened;

  return {
    [INBOX_SCOPE_KIND.TASK]: itemsKept(older[INBOX_SCOPE_KIND.TASK], kept, asItem),
    agents: itemsKept(older.agents, kept, asItem),
  };
}

export function inboxHoldingsAt<
  Item extends InboxFields & Pick<InboxItem, "id" | "status" | "updatedAt">,
>(
  live: InboxHoldings<Item>,
  reach: InboxReach,
  older: AppInboxItems,
  asItem: (item: InboxItem) => Item,
): InboxReachHoldings<Item> {
  const drawn = olderAt(reach, older, asItem);
  const listed = drawn === undefined ? live : inboxHoldingsWithOlder(live, drawn);

  return { counted: live, listed };
}

export interface InboxRowsSource {
  readonly standing: () => StandingRows<PlacedInboxRow> | undefined;
  readonly messages: () => RowCollection<ThreadMessage, string> | undefined;
  readonly watch: (heard: () => void) => () => void;
  readonly moves: () => number;
  readonly row: (id: string) => PlacedInboxRow | undefined;
  readonly threadsSaying: (
    tokens: readonly string[],
  ) => Promise<ReadonlyMap<string, readonly string[]>>;
  readonly wordsMoved: (heard: () => void) => () => void;
}

export function inboxRowsSource(
  pool: {
    readonly standing: <Row extends object, Change>(
      kind: RowKind<Row, Change>,
    ) => StandingRows<Row> | undefined;
    readonly watch: (heard: () => void) => () => void;
    readonly moves: () => number;
    readonly row: <Row extends object, Change>(
      kind: RowKind<Row, Change>,
      key: string,
    ) => Row | undefined;
  },
  words: HeardWords,
): InboxRowsSource {
  return {
    standing: () => pool.standing(INBOX_THREAD),
    messages: () => pool.standing(INBOX_MESSAGE)?.collection,
    watch: pool.watch,
    moves: pool.moves,
    row: (id) => {
      const standing = pool.standing(INBOX_THREAD);
      const pending = standing?.pending.get(id);

      if (pending === undefined) return pool.row(INBOX_THREAD, id);

      return pending === ROW_GONE ? undefined : standing?.drawn.get(id);
    },
    threadsSaying: words.threadsSaying,
    wordsMoved: words.heard,
  };
}

const placedItems = new WeakMap<PlacedInboxRow, InboxItem>();

export function inboxItemOfPlaced(placed: PlacedInboxRow): InboxItem {
  const kept = placedItems.get(placed);

  if (kept !== undefined) return kept;
  const { taskId: _placed, ...row } = placed;
  const item = inboxItemOfRow(row);
  placedItems.set(placed, item);

  return item;
}

const groupedRows = new WeakMap<readonly PlacedInboxRow[], AppInboxItems>();

export function inboxItemsOfRows(rows: readonly PlacedInboxRow[]): AppInboxItems {
  const kept = groupedRows.get(rows);

  if (kept !== undefined) return kept;
  const grouped = itemsByHolder(rows, inboxItemOfPlaced);
  groupedRows.set(rows, grouped);

  return grouped;
}

export function inboxItemsOfFeed(
  feed: Pick<AppInboxRead, "rows" | "stored">,
  kept: readonly PlacedInboxRow[] | undefined,
): AppInboxItems | undefined {
  if (feed.stored !== true) return feed.rows;

  return kept === undefined ? undefined : inboxItemsOfRows(kept);
}

export function threadMessagesWhere(
  message: Ref<ThreadMessage>,
  threadId: string,
): IR.BasicExpression<boolean> {
  return eq(message.threadId, threadId);
}

export function threadsMessagesWhere(
  message: Ref<ThreadMessage>,
  threadIds: readonly string[],
): IR.BasicExpression<boolean> {
  return inArray(message.threadId, [...threadIds]);
}

export function inboxRowsWhere(
  item: Ref<PlacedInboxRow>,
  reach: InboxFilteredReach,
): IR.BasicExpression<boolean> {
  switch (reach.kind) {
    case INBOX_REACH.AGENT:
      return eq(item.agentId, reach.agentId);
    case INBOX_REACH.THREAD:
      return eq(item.id, reach.thread);
    case INBOX_REACH.ATTENTION:
      return reach.thread === undefined
        ? or(
            eq(item.status, INBOX_STATUS.OPEN),
            eq(item.unread, true),
            not(isUndefined(item.remindAt)),
          )
        : or(
            eq(item.status, INBOX_STATUS.OPEN),
            eq(item.unread, true),
            not(isUndefined(item.remindAt)),
            eq(item.id, reach.thread),
          );
  }
}

export function inboxRowAttends(row: PlacedInboxRow): boolean {
  return row.status === INBOX_STATUS.OPEN || row.unread === true || row.remindAt !== undefined;
}

function inReach(row: PlacedInboxRow, reach: InboxReach): boolean {
  switch (reach.kind) {
    case INBOX_REACH.WHOLE:
      return true;
    case INBOX_REACH.AGENT:
      return row.agentId === reach.agentId;
    case INBOX_REACH.THREAD:
      return row.id === reach.thread;
    case INBOX_REACH.ATTENTION:
      return inboxRowAttends(row) || row.id === reach.thread;
  }
}

export function inboxRowsMerged(
  kept: readonly PlacedInboxRow[],
  pending: ReadonlyMap<string, PlacedInboxRow | typeof ROW_GONE>,
  reach: InboxReach,
): readonly PlacedInboxRow[] {
  if (pending.size === 0) return kept;

  const drawn = [...pending.values()].flatMap((row) =>
    row !== ROW_GONE && inReach(row, reach) ? [row] : [],
  );

  return [...kept.filter((row) => !pending.has(row.id)), ...drawn];
}

function byHolder(rows: readonly PlacedInboxRow[], holderOf: (row: PlacedInboxRow) => string) {
  const lists = new Map<string, InboxRow[]>();

  for (const row of rows) {
    const holder = holderOf(row);
    const listed = threadRowOf(rowOf<PlacedInboxRow, PlacedInboxRow>(row));
    const list = lists.get(holder);

    if (list === undefined) lists.set(holder, [listed]);
    else list.push(listed);
  }

  return new Map([...lists].map(([holder, items]) => [holder, inboxInOrder(items)] as const));
}

export function inboxHoldingsOfRows(
  rows: readonly PlacedInboxRow[],
  told: InboxHoldings,
): InboxHoldings<InboxRow> {
  const onTasks = rows.filter((row) => row.taskId !== null);
  const read = byHolder(onTasks, (row) => row.taskId ?? row.agentId);

  const agents = byHolder(
    rows.filter((row) => row.taskId === null),
    (row) => row.agentId,
  );

  const named = told.tasks.filter(({ taskId }) => read.has(taskId));
  const namedIds = new Set(named.map(({ taskId }) => taskId));

  const others = [...read]
    .flatMap(([taskId, items]) =>
      namedIds.has(taskId)
        ? []
        : [{ taskId, updatedAt: Math.max(...items.map((item) => item.updatedAt)) }],
    )
    .sort((one, other) => other.updatedAt - one.updatedAt)
    .map(({ taskId }) => ({ taskId }));

  return {
    read,
    tasks: [...named, ...others],
    keptHolders: told.keptHolders,
    agents: Object.fromEntries(agents),
    stored: true,
  };
}

interface SliceEdges {
  readonly from: number | undefined;
  readonly below: number | undefined;
}

interface Slice {
  readonly rows: () => readonly PlacedInboxRow[];
  readonly size: () => number;
  readonly read: () => boolean;
}

interface InboxKeptRead {
  readonly rows: readonly PlacedInboxRow[];
  readonly whole: boolean;
}

export interface InboxKeptSlices {
  readonly read: () => InboxKeptRead | undefined;
  readonly watch: (heard: () => void) => () => void;
}

const sliced = new WeakMap<RowCollection<PlacedInboxRow, string>, InboxKeptSlices>();

function sliceWhere(row: Ref<PlacedInboxRow>, edges: SliceEdges): IR.BasicExpression<boolean> {
  const { from, below } = edges;

  if (from === undefined) {
    if (below === undefined) throw new Error("a slice is bounded on a side");

    return lt(row.updatedAt, below);
  }

  return below === undefined
    ? gte(row.updatedAt, from)
    : and(gte(row.updatedAt, from), lt(row.updatedAt, below));
}

function nextSpan(span: number, rows: number): number {
  const scale = Math.min(SPAN_GROWTH, Math.max(1 / SPAN_GROWTH, SLICE_ROWS / Math.max(rows, 1)));

  return Math.max(1, Math.round(span * scale));
}

function olderEdges(edges: SliceEdges, span: number): SliceEdges {
  const below = edges.from;

  if (below === undefined) throw new Error("the oldest slice has none below it");
  const from = below - span;

  return { from: from > 0 ? from : undefined, below };
}

async function readSlice(
  collection: RowCollection<PlacedInboxRow, string>,
  edges: SliceEdges,
  opened: (slice: Slice) => void,
  changed: (slice: Slice) => void,
): Promise<Slice> {
  const query = createLiveQueryCollection({
    query: (q) => q.from({ row: collection }).where(({ row }) => sliceWhere(row, edges)),
    startSync: true,
    gcTime: 0,
  });

  let read = false;
  const slice: Slice = { rows: () => query.toArray, size: () => query.size, read: () => read };
  query.subscribeChanges(() => changed(slice), { includeInitialState: false });
  opened(slice);
  await query.preload();
  read = true;

  return slice;
}

function keptSlices(
  collection: RowCollection<PlacedInboxRow, string>,
  now: number,
): InboxKeptSlices {
  const listeners = new Set<() => void>();
  const slices: Slice[] = [];
  let started = false;
  let whole = false;
  let drawn: InboxKeptRead | undefined;

  const publish = () => {
    drawn = { rows: slices.flatMap((slice) => slice.rows()), whole };

    for (const heard of listeners) heard();
  };

  const read = (edges: SliceEdges) =>
    readSlice(
      collection,
      edges,
      (slice) => slices.push(slice),
      (slice) => {
        if (slice.read() && drawn !== undefined) publish();
      },
    );

  const readAll = async () => {
    let edges: SliceEdges = { from: now - FIRST_SPAN_MS, below: undefined };
    let span = FIRST_SPAN_MS;

    while (!whole) {
      const slice = await read(edges);
      whole = edges.from === undefined;
      const held = slices.reduce((count, each) => count + each.size(), 0);

      if (whole || (drawn === undefined && held >= FIRST_SCREEN_ROWS)) publish();

      if (!whole) {
        span = nextSpan(span, slice.size());
        edges = olderEdges(edges, span);
      }
    }
  };

  return {
    read: () => drawn,
    watch: (heard) => {
      listeners.add(heard);

      if (!started) {
        started = true;
        readAll().catch(() => sliced.delete(collection));
      }

      return () => {
        listeners.delete(heard);
      };
    },
  };
}

export function inboxKeptSlices(
  collection: RowCollection<PlacedInboxRow, string>,
  now: number,
): InboxKeptSlices {
  const held = sliced.get(collection);

  if (held !== undefined) return held;
  const made = keptSlices(collection, now);
  sliced.set(collection, made);

  return made;
}
