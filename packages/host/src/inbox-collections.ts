import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { type InboxRow, inboxRowDrawn, inboxRowOf } from "@repo/features/inbox-digest";
import { inboxInOrder } from "@repo/features/inbox-live";
import { INBOX_STATUS, type InboxItem, inboxItemSchema } from "@repo/features/inbox-wire";
import type { Refused, RowKind, Written } from "@repo/sync";
import { readByField } from "@repo/sync";
import { Deferred, Effect, Option, Schema, type Scope } from "effect";
import { DEVICE_STORED } from "./device-stored.js";
import { confirmWrite, TX_WAIT_TIMEOUT, type TxWait } from "./live-follow.js";

export const INBOX_CHANGE = {
  SETTLED: "settled",
  REOPENED: "reopened",
  MARKED: "marked",
  REPLIED: "replied",
  REMINDED: "reminded",
  ANSWERED: "answered",
} as const;

export type InboxChange =
  | {
      readonly kind: typeof INBOX_CHANGE.SETTLED;
      readonly itemId: string;
      readonly item: (item: InboxItem) => InboxItem | undefined;
    }
  | {
      readonly kind: typeof INBOX_CHANGE.REOPENED;
      readonly itemId: string;
      readonly item: (item: InboxItem) => InboxItem;
    }
  | {
      readonly kind: typeof INBOX_CHANGE.REPLIED;
      readonly itemId: string;
      readonly item: (item: InboxItem) => InboxItem;
    }
  | {
      readonly kind: typeof INBOX_CHANGE.MARKED;
      readonly itemIds: ReadonlySet<string>;
      readonly unread: boolean;
      readonly readThrough?: number | undefined;
    }
  | {
      readonly kind: typeof INBOX_CHANGE.REMINDED;
      readonly itemId: string;
      readonly until: number | null;
      readonly messageId?: string | undefined;
      readonly dueAt?: number | undefined;
    }
  | { readonly kind: typeof INBOX_CHANGE.ANSWERED; readonly item: InboxItem };

export interface InboxWritten {
  readonly txid: string | undefined;
  readonly item: InboxItem | undefined;
  readonly kept: boolean;
}

export function remindPassesOver(
  change: Extract<InboxChange, { readonly kind: typeof INBOX_CHANGE.REMINDED }>,
  remindAt: number | null | undefined,
): boolean {
  return change.until === null && change.dueAt !== undefined && remindAt !== change.dueAt;
}

function remindedItem(
  item: InboxItem,
  change: Extract<InboxChange, { readonly kind: typeof INBOX_CHANGE.REMINDED }>,
): InboxItem | undefined {
  if (remindPassesOver(change, item.remindAt)) return undefined;
  const until = change.until ?? undefined;
  const messageId = until === undefined ? undefined : change.messageId;

  if (item.remindAt === until && item.remindMessageId === messageId) return undefined;
  const { remindAt: _was, remindMessageId: _wasOn, ...rest } = item;

  if (until === undefined) return rest;

  return messageId === undefined
    ? { ...rest, remindAt: until }
    : { ...rest, remindAt: until, remindMessageId: messageId };
}

function markedItem(
  item: InboxItem,
  change: Extract<InboxChange, { readonly kind: typeof INBOX_CHANGE.MARKED }>,
): InboxItem | undefined {
  const readThrough = change.unread
    ? (change.readThrough ?? item.readThrough)
    : Math.max(item.readThrough ?? item.updatedAt, item.updatedAt);

  if (
    (item.unread === true) === change.unread &&
    (item.markedUnread === true) === change.unread &&
    item.readThrough === readThrough
  ) {
    return undefined;
  }

  const marked = { ...item, unread: change.unread, markedUnread: change.unread };

  return readThrough === undefined ? marked : { ...marked, readThrough };
}

function changedItem(change: InboxChange, item: InboxItem): InboxItem | undefined {
  switch (change.kind) {
    case INBOX_CHANGE.SETTLED:
      return item.id === change.itemId && item.status === INBOX_STATUS.OPEN
        ? change.item(item)
        : undefined;
    case INBOX_CHANGE.REOPENED:
      return item.id === change.itemId && item.status !== INBOX_STATUS.OPEN
        ? change.item(item)
        : undefined;
    case INBOX_CHANGE.REPLIED:
      return item.id === change.itemId ? change.item(item) : undefined;
    case INBOX_CHANGE.MARKED:
      return change.itemIds.has(item.id) ? markedItem(item, change) : undefined;
    case INBOX_CHANGE.REMINDED:
      return item.id === change.itemId ? remindedItem(item, change) : undefined;
    case INBOX_CHANGE.ANSWERED:
      return item.id === change.item.id && item.updatedAt <= change.item.updatedAt
        ? change.item
        : undefined;
  }
}

export function changedIds(change: InboxChange): readonly string[] {
  switch (change.kind) {
    case INBOX_CHANGE.SETTLED:
    case INBOX_CHANGE.REOPENED:
    case INBOX_CHANGE.REPLIED:
      return [change.itemId];
    case INBOX_CHANGE.MARKED:
      return [...change.itemIds];
    case INBOX_CHANGE.REMINDED:
      return [change.itemId];
    case INBOX_CHANGE.ANSWERED:
      return [change.item.id];
  }
}

export const placedInboxItemSchema = Schema.Struct({
  ...inboxItemSchema.fields,
  taskId: Schema.NullOr(Schema.String),
});

export type PlacedInboxItem = typeof placedInboxItemSchema.Type;

export function placedItem(item: InboxItem, taskId: string | null): PlacedInboxItem {
  return { ...item, taskId };
}

const itemsOf = new WeakMap<PlacedInboxItem, InboxItem>();

export function itemOf(row: PlacedInboxItem): InboxItem {
  const read = itemsOf.get(row);

  if (read !== undefined) return read;
  const { taskId: _placed, ...item } = row;
  itemsOf.set(row, item);

  return item;
}

export const INBOX_ITEM: RowKind<PlacedInboxItem, InboxChange> = {
  key: (item) => item.id,
  drawn: (change, item) => {
    const changed = item === undefined ? undefined : changedItem(change, item);

    return changed === undefined || item === undefined
      ? undefined
      : placedItem(changed, item.taskId);
  },
};

export type PlacedInboxRow = InboxRow & { readonly taskId: string | null };

export function placedRow(item: InboxItem, taskId: string | null): PlacedInboxRow {
  return { ...inboxRowOf(item), taskId };
}

function drawnRow(change: InboxChange, row: PlacedInboxRow): PlacedInboxRow | undefined {
  if (change.kind === INBOX_CHANGE.ANSWERED) {
    return row.id === change.item.id && row.updatedAt <= change.item.updatedAt
      ? placedRow(change.item, row.taskId)
      : undefined;
  }

  const drawn = inboxRowDrawn(threadRowOf(row), (item) => changedItem(change, item));

  return drawn === undefined ? undefined : { ...drawn, taskId: row.taskId };
}

const threadItems = new WeakMap<PlacedInboxRow, InboxItem>();

export function threadItemOf(row: PlacedInboxRow): InboxItem {
  const read = threadItems.get(row);

  if (read !== undefined) return read;
  const { digest: _digest, taskId: _placed, thread: _none, ...item } = row;
  threadItems.set(row, item);

  return item;
}

const threadRows = new WeakMap<PlacedInboxRow, InboxRow>();

export function threadRowOf(row: PlacedInboxRow): InboxRow {
  const read = threadRows.get(row);

  if (read !== undefined) return read;
  const { taskId: _placed, ...listed } = row;
  threadRows.set(row, listed);

  return listed;
}

export const INBOX_KEEPING = {
  WHOLE: "whole",
  LEAN: "lean",
} as const;

export type InboxKeeping = (typeof INBOX_KEEPING)[keyof typeof INBOX_KEEPING];

export type PlacedInboxFields = Omit<InboxItem, "thread"> & { readonly taskId: string | null };

export const INBOX_THREADS_SCOPE = "threads";

export const INBOX_THREAD: RowKind<PlacedInboxRow, InboxChange> = {
  key: (row) => row.id,
  stored: DEVICE_STORED.INBOX_THREAD,
  scopesOf: () => [INBOX_THREADS_SCOPE],
  byKeys: readByField<PlacedInboxRow>("id"),
  indexed: [
    { field: (row) => row.id, later: true },
    { field: (row) => row.agentId, later: true },
  ],
  drawn: (change, row) => (row === undefined ? undefined : drawnRow(change, row)),
};

export function inboxSent<Answer>(
  answer: Answer,
  written: InboxWritten,
): Written<InboxChange, Answer> | Refused<Answer, InboxChange> {
  const named: InboxChange | undefined =
    written.item === undefined ? undefined : { kind: INBOX_CHANGE.ANSWERED, item: written.item };

  if (!written.kept)
    return named === undefined ? { refused: answer } : { refused: answer, taken: named };
  const { txid } = written;

  return named === undefined ? { answer, txid } : { answer, txid, taken: named, standsAs: named };
}

export function settles(change: InboxChange): boolean {
  if (change.kind === INBOX_CHANGE.SETTLED) return true;

  return change.kind === INBOX_CHANGE.ANSWERED && change.item.status !== INBOX_STATUS.OPEN;
}

interface AccountWideRead {
  readonly wait: () => TxWait | undefined;
  readonly lists?: (itemId: string) => boolean;
}

export interface AccountWideReads {
  readonly stand: (read: AccountWideRead) => Effect.Effect<void, never, Scope.Scope>;
  readonly moved: () => void;
  readonly confirm: (txid: string | undefined) => Effect.Effect<void>;
  readonly held: (itemId: string) => Effect.Effect<void>;
}

export function accountWideReads(): AccountWideReads {
  const standing = new Set<AccountWideRead>();
  const watching = new Set<() => void>();

  const moved = () => {
    for (const heard of watching) heard();
  };

  const listedEverywhere = (itemId: string) =>
    [...standing].every((read) => read.lists?.(itemId) ?? true);

  return {
    stand: (read) =>
      Effect.asVoid(
        Effect.acquireRelease(
          Effect.sync(() => standing.add(read)),
          () => Effect.sync(() => standing.delete(read)),
        ),
      ),
    moved,
    confirm: (txid) =>
      Effect.forEach([...standing], (read) => confirmWrite(read.wait(), txid), {
        concurrency: "unbounded",
        discard: true,
      }),
    held: (itemId) =>
      Effect.suspend(() => {
        if (listedEverywhere(itemId)) return Effect.void;
        const listed = Deferred.makeUnsafe<void>();

        const heard = () => {
          if (listedEverywhere(itemId)) Deferred.doneUnsafe(listed, Effect.void);
        };

        watching.add(heard);

        return Deferred.await(listed).pipe(
          Effect.timeoutOption(TX_WAIT_TIMEOUT),
          Effect.flatMap((listed) =>
            Option.isSome(listed)
              ? Effect.void
              : Effect.logWarning("inbox-collections: no Inbox read listed a new item in time"),
          ),
          Effect.ensuring(Effect.sync(() => watching.delete(heard))),
        );
      }),
  };
}

export function itemsByHolder<Row extends Pick<PlacedInboxItem, "agentId" | "taskId">>(
  rows: Iterable<Row>,
  itemFrom: (row: Row) => InboxItem,
) {
  const plans = new Map<string, InboxItem[]>();
  const agents = new Map<string, InboxItem[]>();

  for (const row of rows) {
    const [lists, holder] = row.taskId === null ? [agents, row.agentId] : [plans, row.taskId];
    const list = lists.get(holder) ?? [];
    list.push(itemFrom(row));
    lists.set(holder, list);
  }

  const ordered = (lists: ReadonlyMap<string, readonly InboxItem[]>) =>
    Object.fromEntries([...lists].map(([holder, items]) => [holder, inboxInOrder(items)]));

  return { [INBOX_SCOPE_KIND.TASK]: ordered(plans), agents: ordered(agents) };
}
