import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { type InboxFields, type InboxRow, inboxItemOfRow } from "@repo/features/inbox-digest";
import { inboxInOrder } from "@repo/features/inbox-live";
import { INBOX_STATUS, type InboxItem } from "@repo/features/inbox-wire";
import {
  type EntityPool,
  ROW_GONE,
  type RowCollection,
  rowOf,
  type StandingRows,
} from "@repo/sync";
import { eq, type IR, inArray, isUndefined, not, or, type Ref } from "@tanstack/db";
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
import { type InboxWholePool, type InboxWholeRows, inboxWholeRows } from "./inbox-whole-rows.js";
import type { HeardWords } from "./kept-words.js";
import type { InboxThreadsPage } from "./local-database.js";

export type { PlacedInboxRow } from "./inbox-collections.js";

export { type ThreadMessage, threadOfRows } from "./inbox-messages.js";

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
  readonly whole: () => InboxWholeRows | undefined;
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
  pool: InboxWholePool & Pick<EntityPool, "watch" | "moves">,
  words: HeardWords,
  threadsPage: () => InboxThreadsPage | undefined,
): InboxRowsSource {
  const made = new WeakMap<RowCollection<PlacedInboxRow, string>, InboxWholeRows>();

  const whole = () => {
    const collection = pool.standing(INBOX_THREAD)?.collection;

    if (collection === undefined) return undefined;
    const held = made.get(collection);

    if (held !== undefined) return held;

    const read = inboxWholeRows(pool, collection, threadsPage());
    made.set(collection, read);

    return read;
  };

  return {
    whole,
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
