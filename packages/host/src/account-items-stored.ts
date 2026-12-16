import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  type AccountInboxItemsLiveAnswer,
  type AccountInboxItemsLiveRows,
  INBOX_ITEMS_READ,
} from "@repo/features/inbox-live";
import type { InboxItem, InboxMessage } from "@repo/features/inbox-wire";
import { liveRowsInSlices } from "@repo/features/live-read";
import { type TaskSummary, taskSummarySchema } from "@repo/features/task-wire";
import { failureKind, reportUnexpected } from "@repo/runtime/effect";
import { type EntityPool, type HeldRows, rowOf } from "@repo/sync";
import { createLiveQueryCollection, inArray } from "@tanstack/db";
import { Effect, Option, Schema, type Scope } from "effect";
import type { SettledPins } from "./account-items-follow.js";
import type { AppInboxItems, AppInboxRead } from "./app-state.js";
import {
  INBOX_THREAD,
  type InboxChange,
  type PlacedInboxItem,
  type PlacedInboxRow,
  placedItem,
  placedRow,
  threadItemOf,
} from "./inbox-collections.js";
import {
  INBOX_MESSAGE,
  type ThreadMessage,
  threadMessagesOf,
  threadOfRows,
} from "./inbox-messages.js";
import { type InboxThreadRead, threadsLaid } from "./inbox-threads-laid.js";
import { type KeptWords, type MessageWords, messageWordsOf } from "./kept-words.js";
import {
  firstRead,
  followTakingRows,
  type LiveFailure,
  type PagedRows,
  type SyncStanding,
  syncIdOf,
  type TxWait,
} from "./live-follow.js";

const KEPT_HOLDERS = 250;

export const ACCOUNT_ITEMS_PAGES: PagedRows<AccountInboxItemsLiveRows> = {
  keysOf: (rows) => [...rows.stamps, ...rows.items].map((row) => row.id),
  join: (held, page) => ({
    stamps: [...held.stamps, ...page.stamps],
    items: [...held.items, ...page.items],
    messages: [...held.messages, ...page.messages],
    files: [...held.files, ...page.files],
  }),
};

const NO_ITEMS: AppInboxItems = { [INBOX_SCOPE_KIND.TASK]: {} };

const INBOX_ITEMS_ROWS = liveRowsInSlices(INBOX_ITEMS_READ.parts);

const storedCursorSchema = Schema.Struct({
  at: Schema.optionalKey(Schema.String),
  holders: Schema.optionalKey(Schema.Array(Schema.Unknown)),
  holderAt: Schema.optionalKey(Schema.Record(Schema.String, Schema.Number)),
});

type StoredCursor = typeof storedCursorSchema.Type;

const decodeCursor = Schema.decodeUnknownOption(storedCursorSchema);

const decodeHolder = Schema.decodeUnknownOption(taskSummarySchema);

interface Holders {
  readonly summaries: ReadonlyMap<string, TaskSummary>;
  readonly at: ReadonlyMap<string, number>;
}

function holdersOf(cursor: StoredCursor | undefined): Holders {
  const summaries = (cursor?.holders ?? []).flatMap((holder) =>
    Option.toArray(decodeHolder(holder)),
  );

  return {
    summaries: new Map(summaries.map((task) => [task.id, task])),
    at: new Map(Object.entries(cursor?.holderAt ?? {})),
  };
}

function holdersAfter(
  holders: Holders,
  items: readonly PlacedInboxRow[],
  listed: (taskIds: readonly string[]) => readonly TaskSummary[],
): Holders {
  const at = new Map(holders.at);

  for (const item of items) {
    if (item.taskId !== null)
      at.set(item.taskId, Math.max(at.get(item.taskId) ?? 0, item.updatedAt));
  }

  const latest = [...at]
    .sort(([, one], [, other]) => other - one)
    .slice(0, KEPT_HOLDERS)
    .map(([taskId]) => taskId);

  const summaries = new Map([
    ...holders.summaries,
    ...listed(latest).map((task) => [task.id, task] as const),
  ]);

  const kept = latest.flatMap((taskId) => {
    const summary = summaries.get(taskId);

    return summary === undefined ? [] : [[taskId, summary] as const];
  });

  return {
    summaries: new Map(kept),
    at: new Map(kept.map(([taskId]) => [taskId, at.get(taskId) ?? 0])),
  };
}

function cursorOf(holders: Holders, standing: SyncStanding | undefined): StoredCursor {
  const kept = {
    holders: [...holders.summaries.values()],
    holderAt: Object.fromEntries(holders.at),
  };

  if (standing === undefined) return kept;

  return { at: standing.next, ...kept };
}

function placedOf(
  rows: AccountInboxItemsLiveRows,
  items: readonly InboxItem[],
): readonly PlacedItem[] {
  const taskOf = new Map(rows.stamps.map((stamp) => [stamp.id, stamp.taskId]));

  return items.flatMap((item) => {
    const taskId = taskOf.get(item.id);

    return taskId === undefined ? [] : [{ item, taskId }];
  });
}

interface FirstPage {
  readonly keys: readonly string[];
  readonly messages: readonly ThreadMessage[];
  readonly words: readonly MessageWords[];
}

const NO_FIRST_PAGE: FirstPage = { keys: [], messages: [], words: [] };

interface PlacedItem {
  readonly item: InboxItem;
  readonly taskId: string | null;
}

function messagesOf(placed: readonly PlacedItem[]): readonly ThreadMessage[] {
  return placed.flatMap(({ item }) => threadMessagesOf(item));
}

function rowsOf(placed: readonly PlacedItem[]): readonly PlacedInboxRow[] {
  return placed.map(({ item, taskId }) => placedRow(item, taskId));
}

export function readOnceGone(row: PlacedInboxItem): PlacedInboxItem {
  return row.unread === true ? { ...row, unread: false } : row;
}

function goneThreads(
  pool: EntityPool,
  ids: readonly string[],
): Effect.Effect<readonly PlacedInboxItem[]> {
  if (ids.length === 0) return Effect.succeed([]);

  return Effect.map(pool.collection(INBOX_THREAD), (collection) =>
    ids.flatMap((id) => {
      const row = collection.get(id);

      return row === undefined ? [] : [readOnceGone(placedItem(threadItemOf(row), row.taskId))];
    }),
  );
}

function droppedThreads(
  pool: EntityPool,
  live: ReadonlySet<string>,
): Effect.Effect<readonly PlacedInboxItem[]> {
  return Effect.flatMap(pool.collection(INBOX_THREAD), (collection) =>
    Effect.promise(async () => {
      const kept = createLiveQueryCollection({
        query: (q) => q.from({ thread: collection }),
        startSync: true,
        gcTime: 0,
      });

      try {
        await kept.preload();

        return kept.toArray.flatMap((row) =>
          live.has(row.id) ? [] : [placedItem(threadItemOf(row), row.taskId)],
        );
      } finally {
        await kept.cleanup();
      }
    }),
  );
}

function threadMessageIds(
  pool: EntityPool,
  threadIds: readonly string[],
): Effect.Effect<ReadonlySet<string>> {
  if (threadIds.length === 0) return Effect.succeed(new Set());

  return Effect.flatMap(pool.collection(INBOX_MESSAGE), (collection) =>
    Effect.promise(async () => {
      const kept = createLiveQueryCollection({
        query: (q) =>
          q
            .from({ message: collection })
            .where(({ message }) => inArray(message.threadId, [...threadIds]))
            .select(({ message }) => ({ id: message.id })),
        startSync: true,
        gcTime: 0,
      });

      try {
        await kept.preload();

        return new Set(kept.toArray.map((row) => row.id));
      } finally {
        await kept.cleanup();
      }
    }),
  );
}

function keptThreads(
  pool: EntityPool,
  threadIds: readonly string[],
): Effect.Effect<ReadonlyMap<string, readonly InboxMessage[]>> {
  if (threadIds.length === 0) return Effect.succeed(new Map());

  return Effect.flatMap(pool.collection(INBOX_MESSAGE), (collection) =>
    Effect.promise(async () => {
      const kept = createLiveQueryCollection({
        query: (q) =>
          q
            .from({ message: collection })
            .where(({ message }) => inArray(message.threadId, [...threadIds])),
        startSync: true,
        gcTime: 0,
      });

      try {
        await kept.preload();
        const threads = new Map<string, ThreadMessage[]>();

        for (const stored of kept.toArray) {
          const row = rowOf<ThreadMessage, object>(stored);
          const thread = threads.get(row.threadId);

          if (thread === undefined) threads.set(row.threadId, [row]);
          else thread.push(row);
        }

        return new Map([...threads].map(([id, rows]) => [id, threadOfRows(rows)] as const));
      } finally {
        await kept.cleanup();
      }
    }),
  );
}

function movedMessages(
  pool: EntityPool,
  placed: readonly PlacedItem[],
  gone: readonly string[],
): Effect.Effect<{ readonly rows: readonly ThreadMessage[]; readonly gone: readonly string[] }> {
  const rows = messagesOf(placed);
  const carried = new Set(rows.map((row) => row.id));

  return Effect.map(
    threadMessageIds(pool, [...placed.map(({ item }) => item.id), ...gone]),
    (kept) => ({ rows, gone: [...kept].filter((id) => !carried.has(id)) }),
  );
}

const KEPT_WORDS_REPORT = "host.keptWords.writeFailed";

function wordsWritten(write: Promise<void>): Effect.Effect<void> {
  return Effect.tryPromise({ try: () => write, catch: (cause) => cause }).pipe(
    Effect.catch((cause) => reportUnexpected(KEPT_WORDS_REPORT, { cause: failureKind(cause) })),
  );
}

export interface StoredItemsFollow {
  readonly seal: (
    sync: string | undefined,
    page?: string,
  ) => Effect.Effect<AccountInboxItemsLiveAnswer | LiveFailure>;
  readonly thread: InboxThreadRead;
  readonly laidAt: (whole: boolean, standing: SyncStanding | undefined) => boolean;
  readonly movedOnceLanded: (standing: SyncStanding | undefined) => boolean;
  readonly pool: EntityPool;
  readonly items: HeldRows<PlacedInboxRow, InboxChange>;
  readonly messages: Effect.Effect<HeldRows<ThreadMessage, never>, never, Scope.Scope>;
  readonly words: KeptWords;
  readonly tasksListed: (taskIds: readonly string[]) => readonly TaskSummary[];
  readonly onTxWait: (wait: TxWait | undefined) => void;
  readonly decoded: (rows: AccountInboxItemsLiveRows, read: AccountInboxItemsLiveAnswer) => void;
  readonly tell: (read: AppInboxRead) => Effect.Effect<void>;
  readonly readerId: string;
  readonly pins?: SettledPins;
  readonly leftLive?: (dropped: readonly PlacedInboxItem[]) => Effect.Effect<void>;
}

export function followStoredItems(
  follow: StoredItemsFollow,
): Effect.Effect<boolean, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { items, pool } = follow;
    const kept = items.loaded ? Option.getOrUndefined(decodeCursor(items.stored)) : undefined;
    let holders = holdersOf(kept);

    const told = (keptOnly: boolean) =>
      follow.tell({
        rows: NO_ITEMS,
        stored: true,
        ...(keptOnly ? { kept: true } : undefined),
        ...(holders.summaries.size === 0
          ? undefined
          : { keptHolders: [...holders.summaries.values()] }),
      });

    const leftLive = follow.leftLive ?? (() => Effect.void);

    follow.pins?.expect(follow.readerId);

    if (kept !== undefined) yield* told(true);
    const messages = yield* follow.messages;

    const pinned = follow.pins === undefined || follow.pins.held(follow.readerId) !== undefined;

    const first = yield* firstRead(follow.seal(pinned ? (kept?.at ?? "") : ""));

    if ("failure" in first) return false;

    let firstPage: FirstPage = NO_FIRST_PAGE;

    const landed = (rows: AccountInboxItemsLiveRows, standing: SyncStanding | undefined) =>
      Effect.gen(function* () {
        const paged = standing?.past !== undefined;
        const ids = rows.items.map((item) => item.id);
        const held = paged ? yield* keptThreads(pool, ids) : new Map<string, never>();
        const heldThread = (id: string) => held.get(id);
        const laid = yield* threadsLaid(rows, standing, heldThread, follow.thread);
        const placed = placedOf(rows, laid.items);
        const threads = rowsOf(placed);
        holders = holdersAfter(holders, threads, follow.tasksListed);
        const at = syncIdOf(standing);
        const keptAt = follow.laidAt(laid.whole, standing) ? standing : undefined;
        const cursor = cursorOf(holders, keptAt);

        const lastPage = standing?.paged === true && standing.carried !== undefined;
        const earlier = firstPage;
        const placedIds = placed.map(({ item }) => item.id);
        const whole = standing?.past === undefined || lastPage;
        const keptKeys = lastPage ? [...earlier.keys, ...placedIds] : undefined;

        const said = placed.flatMap(({ item }) => messageWordsOf(item));
        const carried = messagesOf(placed);
        firstPage =
          standing?.paged === true && !lastPage
            ? { keys: placedIds, messages: carried, words: said }
            : NO_FIRST_PAGE;

        const live = new Set(keptKeys ?? placedIds);

        const dropped = whole
          ? yield* droppedThreads(pool, live)
          : yield* goneThreads(pool, standing.gone);

        if (whole) {
          yield* messages.answer([...earlier.messages, ...carried]);
          yield* wordsWritten(follow.words.replaced([...earlier.words, ...said]));
        } else {
          const moved = yield* movedMessages(pool, placed, standing.gone);
          yield* messages.answer(moved.rows, { gone: moved.gone });
          yield* wordsWritten(follow.words.rewritten([...placedIds, ...standing.gone], said));
        }

        yield* whole
          ? items.answer(threads, {
              ...(keptKeys === undefined ? undefined : { held: keptKeys }),
              ...(at === undefined ? undefined : { at }),
              cursor,
            })
          : items.answer(threads, {
              gone: standing.gone,
              ...(at === undefined ? undefined : { at }),
              cursor,
            });

        const moved = follow.movedOnceLanded(standing);

        if (dropped.length > 0 || moved) yield* leftLive(dropped);
        yield* told(false);
      });

    yield* followTakingRows(
      {
        poll: (_after, _cursor, sync, page) => follow.seal(sync, page),
        pages: ACCOUNT_ITEMS_PAGES,
        onTxWait: follow.onTxWait,
      },
      first,
      INBOX_ITEMS_ROWS,
      (rows, standing, read) => {
        follow.decoded(rows, read);

        return landed(rows, standing);
      },
    ).pipe(Effect.catch(() => Effect.void));

    return true;
  });
}
