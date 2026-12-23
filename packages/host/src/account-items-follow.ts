import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  type AccountInboxItemsLiveAnswer,
  type AccountInboxItemsLiveRows,
  INBOX_ITEMS_READ,
  inboxInOrder,
} from "@repo/features/inbox-live";
import type { InboxItem } from "@repo/features/inbox-wire";
import { liveRowsInSlices } from "@repo/features/live-read";
import { type TaskSummary, taskSummarySchema } from "@repo/features/task-wire";
import {
  type EntityPool,
  ephemeral,
  type HeldRows,
  NOT_KEPT,
  ROWS_IN_COLLECTION,
} from "@repo/sync";
import { Deferred, Effect, Option, Record, Schema } from "effect";
import { ACCOUNT_ITEMS_PAGES, followStoredItems, readOnceGone } from "./account-items-stored.js";
import type { AppInboxItems, AppInboxRead } from "./app-state.js";
import {
  type AccountWideReads,
  INBOX_ITEM,
  INBOX_KEEPING,
  INBOX_THREAD,
  type InboxChange,
  type InboxKeeping,
  itemOf,
  type PlacedInboxItem,
  placedItem,
} from "./inbox-collections.js";
import { INBOX_MESSAGE } from "./inbox-messages.js";
import { type InboxThreadRead, threadsLaid } from "./inbox-threads-laid.js";
import { KEPT_LIST } from "./kept-lists.js";
import { type KeptWords, keptWordsInMemory } from "./kept-words.js";
import {
  confirmWrite,
  droppedParts,
  firstRead,
  followTakingRows,
  type LiveFailure,
  restarting,
  type SyncStanding,
  syncIdOf,
  type TxWait,
} from "./live-follow.js";
import type { InboxAnswerer, InboxAnswers, InboxRowsCollection } from "./outbox-landed.js";

const KEPT_HOLDERS = 250;

interface HeldItem {
  readonly item: InboxItem;
  readonly taskId: string | null;
}

type Held = ReadonlyMap<string, HeldItem>;

export interface SettledPins {
  readonly held: (userId: string) => string | undefined;
  readonly drawn: (userId: string) => Effect.Effect<string | undefined>;
  readonly hold: (userId: string, settledFrom: string) => void;
  readonly missed: (userId: string) => void;
  readonly expect: (userId: string) => void;
  readonly clear: () => void;
}

export function settledPins(): SettledPins {
  const pins = new Map<string, string>();
  const waiting = new Map<string, Deferred.Deferred<string | undefined>>();
  const expected = new Set<string>();

  const awaited = (userId: string) => {
    const standing = waiting.get(userId);

    if (standing !== undefined) return Deferred.await(standing);
    const pin = Deferred.makeUnsafe<string | undefined>();
    waiting.set(userId, pin);

    return Deferred.await(pin);
  };

  const answer = (userId: string, settledFrom: string | undefined) => {
    const pin = waiting.get(userId);

    if (pin === undefined) return;
    waiting.delete(userId);
    Deferred.doneUnsafe(pin, Effect.succeed(settledFrom));
  };

  return {
    held: (userId) => pins.get(userId),
    drawn: (userId) =>
      Effect.suspend(() => {
        const pin = pins.get(userId);

        if (pin !== undefined || !expected.has(userId)) return Effect.succeed(pin);

        return awaited(userId);
      }),
    hold: (userId, settledFrom) => {
      pins.set(userId, settledFrom);
      expected.delete(userId);
      answer(userId, settledFrom);
    },
    missed: (userId) => {
      expected.delete(userId);
      answer(userId, pins.get(userId));
    },
    expect: (userId) => {
      expected.add(userId);
    },
    clear: () => {
      pins.clear();
      expected.clear();

      for (const userId of [...waiting.keys()]) answer(userId, undefined);
    },
  };
}

export interface AccountItemsDependencies {
  readonly seal: (
    userId: string,
    sync: string | undefined,
    page: string | undefined,
    settledFrom: string | undefined,
  ) => Effect.Effect<AccountInboxItemsLiveAnswer | LiveFailure>;
  readonly pins?: SettledPins;
  readonly thread?: (userId: string) => InboxThreadRead;
  readonly pool: EntityPool;
  readonly accountWide: AccountWideReads;
  readonly tasksListed?: (taskIds: readonly string[]) => readonly TaskSummary[];
  readonly dropped?: (part: AccountItemsPart, count: number) => void;
  readonly inboxKeeping?: () => InboxKeeping;
  readonly keptWords?: KeptWords;
  readonly carried?: (ids: readonly string[]) => void;
  readonly leftLive?: (userId: string, dropped: readonly PlacedInboxItem[]) => Effect.Effect<void>;
  readonly answers?: Pick<InboxAnswers, "told" | "cleared">;
}

export type AccountItemsPart = keyof typeof INBOX_ITEMS_READ.parts;

const ACCOUNT_ITEMS_PARTS: readonly AccountItemsPart[] = Record.keys(INBOX_ITEMS_READ.parts);

const INBOX_ITEMS_ROWS = liveRowsInSlices(INBOX_ITEMS_READ.parts);

type HeldAfterResult = {
  readonly held: Held;
  readonly sent: readonly PlacedInboxItem[];
  readonly placed: readonly string[];
  readonly dropped: readonly PlacedInboxItem[];
};

function heldAfter(
  held: Held,
  rows: AccountInboxItemsLiveRows,
  items: readonly InboxItem[],
  standing: SyncStanding | undefined,
): HeldAfterResult {
  const carried = new Map(items.map((item) => [item.id, item]));
  const next = new Map<string, HeldItem>(standing?.past === undefined ? [] : held);
  const placed: string[] = [];

  for (const stamp of rows.stamps) {
    const item = carried.get(stamp.id);

    if (item === undefined) continue;
    const before = held.get(stamp.id);

    if (before !== undefined && before.taskId !== stamp.taskId) placed.push(stamp.id);
    next.set(stamp.id, { item, taskId: stamp.taskId });
  }

  const gone = new Set(standing?.gone ?? []);

  for (const id of gone) next.delete(id);

  for (const id of next.keys()) if (standing?.carried?.has(id) === false) next.delete(id);

  const dropped = [...held].flatMap(([id, { item, taskId }]) =>
    next.has(id) ? [] : [placedItem(item, taskId)],
  );

  const sent = [...carried.values()].flatMap((item) => {
    const on = next.get(item.id);

    return on === undefined ? [] : [placedItem(item, on.taskId)];
  });

  return { held: next, sent, placed, dropped };
}

const keptInboxSchema = Schema.Struct({
  at: Schema.optionalKey(Schema.String),
  plans: Schema.Record(Schema.String, Schema.NullOr(Schema.String)),
  holders: Schema.optionalKey(Schema.Array(Schema.Unknown)),
});

type KeptInbox = typeof keptInboxSchema.Type;

const decodeKept = Schema.decodeUnknownOption(keptInboxSchema);

const decodeHolder = Schema.decodeUnknownOption(taskSummarySchema);

function keptHoldersOf(kept: KeptInbox | undefined): readonly TaskSummary[] {
  return (kept?.holders ?? []).flatMap((holder) => Option.toArray(decodeHolder(holder)));
}

const noneListed = (): readonly TaskSummary[] => [];

const unreadThread: InboxThreadRead = () => Effect.succeed({ failure: "no thread read" });

function holderIdsOf(held: Held): readonly string[] {
  const latest = new Map<string, number>();

  for (const { item, taskId } of held.values()) {
    if (taskId === null) continue;
    latest.set(taskId, Math.max(latest.get(taskId) ?? 0, item.updatedAt));
  }

  return [...latest]
    .sort(([, one], [, other]) => other - one)
    .slice(0, KEPT_HOLDERS)
    .map(([taskId]) => taskId);
}

function keptOf(
  held: Held,
  standing: SyncStanding | undefined,
  listed: (taskIds: readonly string[]) => readonly TaskSummary[],
  before: readonly TaskSummary[],
): KeptInbox {
  const plans = Object.fromEntries([...held].map(([id, { taskId }]) => [id, taskId]));
  const holderIds = holderIdsOf(held);
  const summaries = new Map([...before, ...listed(holderIds)].map((task) => [task.id, task]));

  const holders = holderIds.flatMap((taskId) => {
    const summary = summaries.get(taskId);

    return summary === undefined ? [] : [summary];
  });

  if (standing === undefined) return { plans, holders };

  return { at: standing.next, plans, holders };
}

function keptOfPlaced(
  rows: readonly PlacedInboxItem[],
  listed: (taskIds: readonly string[]) => readonly TaskSummary[],
): KeptInbox | undefined {
  if (rows.length === 0) return undefined;
  const held = new Map(rows.map((row) => [row.id, { item: itemOf(row), taskId: row.taskId }]));

  return keptOf(held, undefined, listed, []);
}

function heldOfKept(items: readonly InboxItem[], kept: KeptInbox): Map<string, HeldItem> {
  const held = new Map<string, HeldItem>();

  for (const item of items) {
    const taskId = kept.plans[item.id];

    if (taskId !== undefined) held.set(item.id, { item, taskId });
  }

  return held;
}

const NO_ITEMS: AppInboxItems = { [INBOX_SCOPE_KIND.TASK]: {} };

function listsItem(items: AppInboxItems, itemId: string): boolean {
  return [items[INBOX_SCOPE_KIND.TASK], items.agents ?? {}].some((lists) =>
    Object.values(lists).some((listed) => listed.some((item) => item.id === itemId)),
  );
}

function holderOf({ item, taskId }: HeldItem): { readonly agents: boolean; readonly id: string } {
  return taskId === null ? { agents: true, id: item.agentId } : { agents: false, id: taskId };
}

type HolderLists = AppInboxItems[typeof INBOX_SCOPE_KIND.TASK];

function toldOf(told: AppInboxItems, agents: boolean): HolderLists {
  return agents ? (told.agents ?? {}) : told[INBOX_SCOPE_KIND.TASK];
}

function listsPatched(
  told: HolderLists,
  touched: ReadonlySet<string>,
  agents: boolean,
  held: Held,
  drawnOf: (id: string) => InboxItem | undefined,
): HolderLists {
  const lists = new Map<string, InboxItem[]>();

  for (const [id, on] of held) {
    const holder = holderOf(on);

    if (holder.agents !== agents || !touched.has(holder.id)) continue;
    const items = lists.get(holder.id);
    const shown = drawnOf(id) ?? on.item;

    if (items === undefined) lists.set(holder.id, [shown]);
    else items.push(shown);
  }

  const next = { ...told };

  for (const id of touched) {
    const items = lists.get(id);

    if (items === undefined) Reflect.deleteProperty(next, id);
    else next[id] = inboxInOrder(items);
  }

  return next;
}

function inboxItemsPatched(
  told: AppInboxItems,
  moved: Iterable<string>,
  was: Held,
  held: Held,
  drawnOf: (id: string) => InboxItem | undefined,
): AppInboxItems {
  const touchedPlans = new Set<string>();
  const touchedAgents = new Set<string>();

  for (const id of moved) {
    for (const on of [was.get(id), held.get(id)]) {
      if (on === undefined) continue;
      const holder = holderOf(on);
      (holder.agents ? touchedAgents : touchedPlans).add(holder.id);
    }
  }

  if (touchedPlans.size === 0 && touchedAgents.size === 0) return told;

  const plans =
    touchedPlans.size === 0
      ? told[INBOX_SCOPE_KIND.TASK]
      : listsPatched(toldOf(told, false), touchedPlans, false, held, drawnOf);

  const agents =
    touchedAgents.size === 0
      ? told.agents
      : listsPatched(toldOf(told, true), touchedAgents, true, held, drawnOf);

  return agents === undefined
    ? { [INBOX_SCOPE_KIND.TASK]: plans }
    : { [INBOX_SCOPE_KIND.TASK]: plans, agents };
}

export function followAccountItems(
  dependencies: AccountItemsDependencies,
  userId: string,
  tell: (read: AppInboxRead) => Effect.Effect<void>,
): Effect.Effect<void> {
  let answered = false;
  let keptHolders: readonly TaskSummary[] = [];
  let readWhole = false;
  let boundaryMoved = false;
  const threadRead = dependencies.thread?.(userId) ?? unreadThread;

  const laidAt = (whole: boolean, standing: SyncStanding | undefined) => {
    if (standing?.past === undefined) readWhole = false;

    if (!whole) readWhole = true;

    return !readWhole;
  };

  const movedOnceLanded = (standing: SyncStanding | undefined) => {
    const landedWhole = standing?.paged !== true || standing.carried !== undefined;

    if (!landedWhole || !boundaryMoved) return false;
    boundaryMoved = false;

    return true;
  };

  const sealed = (sync: string | undefined, page?: string) =>
    Effect.gen(function* () {
      const from = readWhole ? "" : sync;
      const before = dependencies.pins?.held(userId);
      const fresh = (from ?? "") === "" && page === undefined;
      dependencies.pins?.expect(userId);
      const answer = yield* dependencies.seal(userId, from, page, fresh ? undefined : before);

      if ("failure" in answer || answer.settledSince === undefined) {
        dependencies.pins?.missed(userId);

        return answer;
      }

      const settledFrom = String(answer.settledSince);
      dependencies.pins?.hold(userId, settledFrom);

      if (before !== undefined && before !== settledFrom) boundaryMoved = true;

      return answer;
    });

  const toldInto =
    (
      into: () => InboxRowsCollection | undefined,
      told: (read: AppInboxRead) => Effect.Effect<void>,
      recorded: (collection: InboxRowsCollection) => void,
    ) =>
    (read: AppInboxRead) =>
      Effect.andThen(
        told(read),
        Effect.sync(() => {
          const collection = into();

          if (
            collection !== undefined &&
            read.rows !== undefined &&
            read.kept !== true &&
            read.failed !== true
          ) {
            recorded(collection);
          }
        }),
      );

  const itemsInto = () => dependencies.pool.standing(INBOX_ITEM)?.collection;

  const threadsInto = () => dependencies.pool.standing(INBOX_THREAD)?.collection;

  const attempt = Effect.scoped(
    Effect.gen(function* () {
      let wait: TxWait | undefined;
      let held: Held | undefined;
      let told = NO_ITEMS;
      let drawnFromStore = false;
      let published = NO_ITEMS;

      const toldAndMoved = (read: AppInboxRead) =>
        Effect.andThen(
          tell(read),
          Effect.sync(() => {
            published = read.rows ?? published;
            dependencies.accountWide.moved();
          }),
        );

      const answerer: InboxAnswerer = Symbol("inbox attempt");

      const recorded = (collection: InboxRowsCollection) =>
        dependencies.answers?.told(userId, collection, answerer);

      yield* Effect.addFinalizer(() =>
        Effect.sync(() => dependencies.answers?.cleared(userId, answerer)),
      );

      const toldNow = Effect.suspend(() => {
        if (held === undefined) return Effect.void;
        answered = true;

        return toldInto(
          itemsInto,
          toldAndMoved,
          recorded,
        )({
          rows: told,
          ...(drawnFromStore ? { kept: true } : undefined),
          ...(keptHolders.length === 0 ? undefined : { keptHolders }),
        });
      });

      const drawn = (ids: readonly string[]) =>
        Effect.suspend(() => {
          if (held !== undefined) {
            told = inboxItemsPatched(told, ids, held, held, toldRow);
          }

          return toldNow;
        });

      if (dependencies.inboxKeeping?.() === INBOX_KEEPING.LEAN) {
        const threads = yield* dependencies.pool.stand(INBOX_THREAD, {
          redraw: () => Effect.void,
          confirmation: () => {
            const handed = wait;

            return handed === undefined ? undefined : (txid) => confirmWrite(handed, txid);
          },
          kept: { ...KEPT_LIST.INBOX, row: ROWS_IN_COLLECTION },
          owns: true,
        });

        yield* dependencies.accountWide.stand({
          wait: () => wait,
          lists: (itemId) => threads.row(itemId) !== undefined,
        });

        const messages = dependencies.pool.stand(INBOX_MESSAGE, {
          kept: ephemeral(NOT_KEPT.KIND),
          owns: true,
          redraw: () => Effect.void,
          confirmation: () => undefined,
        });

        const read = yield* followStoredItems({
          seal: sealed,
          thread: threadRead,
          laidAt,
          movedOnceLanded,
          pool: dependencies.pool,
          items: threads,
          messages,
          words: dependencies.keptWords ?? keptWordsInMemory(),
          tasksListed: dependencies.tasksListed ?? noneListed,
          onTxWait: (handed) => {
            wait = handed;
          },
          decoded: (rows, read) => {
            for (const [part, count] of droppedParts(ACCOUNT_ITEMS_PARTS, read, rows)) {
              dependencies.dropped?.(part, count);
            }

            dependencies.carried?.(rows.stamps.map((stamp) => stamp.id));
          },
          readerId: userId,
          ...(dependencies.pins === undefined ? undefined : { pins: dependencies.pins }),
          ...(dependencies.leftLive === undefined
            ? undefined
            : { leftLive: (dropped) => dependencies.leftLive?.(userId, dropped) ?? Effect.void }),
          tell: (told) =>
            Effect.suspend(() => {
              answered = true;

              return toldInto(threadsInto, toldAndMoved, recorded)(told);
            }),
        });

        if (!read && !answered) yield* tell({ failed: true });

        return true;
      }

      const items: HeldRows<PlacedInboxItem, InboxChange> = yield* dependencies.pool.stand(
        INBOX_ITEM,
        {
          redraw: drawn,
          confirmation: () => {
            const handed = wait;

            return handed === undefined ? undefined : (txid) => confirmWrite(handed, txid);
          },
          kept: KEPT_LIST.INBOX,
          owns: true,
        },
      );

      yield* dependencies.accountWide.stand({
        wait: () => wait,
        lists: (itemId) => listsItem(published, itemId),
      });

      const toldRow = (id: string) => {
        const row = items.row(id);

        return row === undefined ? undefined : itemOf(row);
      };

      const taken = (
        was: Held,
        after: Held,
        sent: readonly PlacedInboxItem[],
        placed: readonly string[],
        standing: SyncStanding | undefined,
        keptAt: SyncStanding | undefined,
      ) =>
        Effect.gen(function* () {
          held = after;
          const at = syncIdOf(standing);

          const moved = yield* items.answer(sent, {
            held: inboxInOrder([...after.values()].map((each) => each.item)).map((item) => item.id),
            ...(at === undefined ? undefined : { at }),
            cursor: keptOf(after, keptAt, dependencies.tasksListed ?? noneListed, keptHolders),
          });

          told = inboxItemsPatched(told, [...moved, ...placed], was, after, toldRow);
          yield* toldNow;
        });

      dependencies.pins?.expect(userId);
      const stored = items.synced();

      const kept = items.loaded
        ? Option.getOrElse(decodeKept(items.stored), () =>
            keptOfPlaced(stored, dependencies.tasksListed ?? noneListed),
          )
        : undefined;

      if (kept !== undefined) {
        keptHolders = keptHoldersOf(kept);
        const fromStore = heldOfKept(stored.map(itemOf), kept);
        held = fromStore;
        drawnFromStore = true;
        told = inboxItemsPatched(told, fromStore.keys(), new Map(), fromStore, toldRow);
        yield* toldNow;
      }

      const every = kept !== undefined && stored.length === Object.keys(kept.plans).length;

      const pinned =
        dependencies.pins === undefined || dependencies.pins.held(userId) !== undefined;

      const from = every && pinned ? (kept.at ?? "") : "";

      const first = yield* firstRead(sealed(from));

      if ("failure" in first) {
        if (!answered) yield* tell({ failed: true });

        return true;
      }

      const landed = (decoded: AccountInboxItemsLiveRows, standing?: SyncStanding) =>
        Effect.gen(function* () {
          drawnFromStore = false;
          const was = held ?? new Map<string, HeldItem>();
          const heldThread = (id: string) => was.get(id)?.item.thread;
          const laid = yield* threadsLaid(decoded, standing, heldThread, threadRead);
          const keptAt = laidAt(laid.whole, standing) ? standing : undefined;
          const after = heldAfter(was, decoded, laid.items, standing);
          const gone = new Set(standing?.gone ?? []);

          const dropped = after.dropped.map((row) => {
            const drawn = items.row(row.id) ?? row;

            return gone.has(row.id) ? readOnceGone(drawn) : drawn;
          });

          yield* taken(was, after.held, after.sent, after.placed, standing, keptAt);

          const moved = movedOnceLanded(standing);

          if (dropped.length > 0 || moved) {
            yield* dependencies.leftLive?.(userId, dropped) ?? Effect.void;
          }
        });

      yield* followTakingRows(
        {
          poll: (_after, _cursor, sync, page) => sealed(sync, page),
          pages: ACCOUNT_ITEMS_PAGES,
          onTxWait: (handed) => {
            wait = handed;
          },
        },
        first,
        INBOX_ITEMS_ROWS,
        (decoded, standing, read) => {
          for (const [part, count] of droppedParts(ACCOUNT_ITEMS_PARTS, read, decoded)) {
            dependencies.dropped?.(part, count);
          }

          dependencies.carried?.(decoded.stamps.map((stamp) => stamp.id));

          return landed(decoded, standing);
        },
      ).pipe(Effect.catch(() => Effect.void));

      return true;
    }),
  );

  return restarting(attempt);
}
