import type { AgentInboxMessagedView, ManagerChatRefusal } from "@repo/features/agent-view";
import type { UploadedAttachment } from "@repo/features/agent-wire";
import type { FailureFacts } from "@repo/features/failure-facts";
import { INBOX_BOUNDS } from "@repo/features/inbox-wire";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import { LIVE_SIGNED_OUT, type SealedLiveQueryWire } from "@repo/features/live-wire";
import {
  MESSAGES_PAGE,
  MESSAGES_PINNED,
  MESSAGES_READ,
  MESSAGES_REPLIES,
  type MessageRow,
  THREAD_KEY,
} from "@repo/features/messages-live";
import {
  type EntityPool,
  type FieldChange,
  fieldKind,
  type HeldRows,
  ROW_GONE,
  ROWS_IN_COLLECTION,
  type RowCollection,
  type RowKind,
  type RowWindow,
  readByField,
  rowOf,
  type StandingRows,
} from "@repo/sync";
import { and, createLiveQueryCollection, eq, inArray, type Ref } from "@tanstack/db";
import {
  Array as Arr,
  Data,
  Deferred,
  Effect,
  Equal,
  Option,
  Predicate,
  Queue,
  Schema,
  Scope,
  Semaphore,
} from "effect";
import { CHAT_KEPT_READ, DEVICE_STORED } from "./device-stored.js";
import {
  brokenBy,
  type FirstRead,
  firstRead,
  followTakingRows,
  LIVE_GONE,
  type LiveFailure,
  liveFailureFacts,
  ROW_UNDECODED,
  restarting,
  type SealedRead,
  type SyncStanding,
  syncIdOf,
} from "./live-follow.js";
import { cappedOut, MESSAGE_HOME, type MessageHome, pinnedRootsOf } from "./message-caps.js";
import {
  cursorMoved,
  cursorOf,
  decodeMarks,
  floorIn,
  floorMoved,
  gapAdded,
  gapsCovered,
  gapsMoved,
  gapsOf,
  homeForgotten,
  keyForgotten,
  type MessageGap,
  type MessageMarks,
  NO_MARKS,
  newestGap,
  readDownTo,
  type ThreadKey,
} from "./message-marks.js";
import {
  type MessagesIndex,
  OLDER_PAGE,
  type OlderPage,
  POOL_INDEX,
  type PoolThreadKey,
  UNSEQUENCED,
} from "./pool-rows.js";
import { preloadedRows, rowsNow } from "./pooled-kept.js";

const MESSAGES_DRAWN = 500;

const MESSAGES_FIRST_DRAWN = 50;

const PART_IDS = 200;

const PART_WHOLE = 10;

const WARMED_CHAT: WindowKey = { kind: THREAD_KEY.CHAT, agentId: "" };

type MessagesRows = typeof MESSAGES_READ.rows.Type;

type MessagesPart = Exclude<keyof typeof MESSAGES_READ.parts & string, "asks" | "replies">;

type MessageFile = MessagesRows["files"][number];

export type MessageRefusal =
  | ManagerChatRefusal
  | Extract<AgentInboxMessagedView, { readonly failure: unknown }>;

interface StartedFrom {
  readonly itemId: string;
  readonly taskId: string | null;
}

export type PooledMessage = MessageRow & {
  readonly files: readonly MessageFile[];
  readonly topLevel: boolean;
  readonly refused?: MessageRefusal | undefined;
  readonly delivered?: true | undefined;
  readonly takenAt?: number | undefined;
  readonly startedFrom?: StartedFrom | undefined;
  readonly uploads?: readonly UploadedAttachment[] | undefined;
};

interface SentChange {
  readonly sent: PooledMessage;
}

export type MessageChange = FieldChange<PooledMessage> | SentChange;

const MESSAGE_FIELDS = fieldKind<PooledMessage>((message) => message.id);

function turnedDown({ refused }: Pick<PooledMessage, "refused">): boolean {
  return refused !== undefined && writeUntakenOf(refused.cause) === WRITE_UNTAKEN.REFUSED;
}

function sentOver(sent: PooledMessage, row: PooledMessage | undefined) {
  if (row === undefined) return sent;
  const local = row.seq === UNSEQUENCED;

  if (!local && turnedDown(sent)) return sent;
  const delivered = local ? sent.delivered : row.delivered;
  const takenAt = local ? sent.takenAt : row.takenAt;

  return Equal.equals(row.refused, sent.refused) &&
    row.delivered === delivered &&
    row.takenAt === takenAt
    ? undefined
    : { ...row, refused: sent.refused, delivered, takenAt };
}

export const MESSAGE: RowKind<PooledMessage, MessageChange> = {
  key: MESSAGE_FIELDS.key,
  drawn: (change, row) =>
    Predicate.isFunction(change) || "made" in change
      ? MESSAGE_FIELDS.drawn(change, row)
      : sentOver(change.sent, row),
  stored: DEVICE_STORED.MESSAGE,
  byKeys: readByField<PooledMessage>("id"),
  indexed: [
    { field: (message) => message.agentId, after: ["topLevel", "seq"] },
    { field: (message) => message.itemId, after: ["seq"] },
    { field: (message) => message.threadRoot, after: ["agentId", "seq"] },
    { field: (message) => message.chatId, after: ["agentId", "seq"] },
    { field: (message) => message.id, later: true },
    { field: (message) => message.item?.agentId, later: true },
    { field: (message) => message.seq, later: true },
  ],
  first: (rows) => drawnQueries(rows, WARMED_CHAT, MESSAGES_FIRST_DRAWN).window,
};

const KEPT_MESSAGES = {
  name: CHAT_KEPT_READ.MESSAGES,
  kind: DEVICE_STORED.MESSAGE.name,
  row: ROWS_IN_COLLECTION,
} as const;

export type MessagesAnswer = SealedRead<MessagesPart> & {
  readonly queries: {
    readonly asks?: SealedLiveQueryWire;
    readonly replies?: SealedLiveQueryWire;
  };
};

export interface MessagesSeal {
  readonly key: ThreadKey;
  readonly poll: boolean;
  readonly after: string | undefined;
  readonly sync: string | undefined;
  readonly before: string | undefined;
}

export interface MessagesPoolDependencies {
  readonly pool: EntityPool;
  readonly seal: (asked: MessagesSeal) => Effect.Effect<MessagesAnswer | LiveFailure>;
  readonly spared?: (agentId: string) => Effect.Effect<ReadonlySet<string>>;
}

class PinnedUnanswered extends Data.TaggedError("PinnedUnanswered")<{
  readonly agentId: string;
}> {}

export interface LaidMessages {
  readonly messages: readonly MessageRow[];
  readonly files: readonly MessageFile[];
  readonly goneMessages: readonly string[];
  readonly goneFiles: readonly string[];
  readonly at: bigint | undefined;
}

type ChatOf = Omit<Extract<ThreadKey, { readonly kind: typeof THREAD_KEY.CHAT }>, "kind">;

type DrawnRows = (rows: readonly PooledMessage[], painted?: boolean) => void;

export interface MessagesPool {
  readonly follow: (key: ThreadKey) => Effect.Effect<void>;
  readonly drawn: (
    index: MessagesIndex,
    value: string,
    answered: DrawnRows,
    shows?: number,
  ) => Effect.Effect<void>;
  readonly drawnThread: (thread: PoolThreadKey, answered: DrawnRows) => Effect.Effect<void>;
  readonly now: (
    chat: ChatOf,
    shows?: number,
  ) => Effect.Effect<readonly PooledMessage[] | undefined>;
  readonly drawnReplies: (
    agentId: string,
    answered: (threads: ReadonlyMap<string, readonly PooledMessage[]>) => void,
  ) => Effect.Effect<void>;
  readonly older: (index: MessagesIndex, value: string) => Effect.Effect<OlderPage>;
  readonly olderThread: (thread: PoolThreadKey) => Effect.Effect<OlderPage>;
  readonly lay: (laid: LaidMessages) => Effect.Effect<void>;
  readonly stood: Effect.Effect<void>;
  readonly forget: Effect.Effect<void>;
  readonly dropLocals: (ids: readonly string[]) => Effect.Effect<void>;
  readonly heldMoved: (heard: () => void) => () => void;
}

interface ByHome {
  readonly items: Map<string, number>;
  readonly agents: Map<string, number>;
}

interface DrawnAt {
  floor: number | undefined;
  lowest: number | undefined;
}

type Pending = ReadonlyMap<string, PooledMessage | typeof ROW_GONE>;

interface LaidWindow {
  readonly byId: ReadonlyMap<string, PooledMessage>;
  readonly pending: Pending;
  readonly above: number;
  readonly landed: ReadonlyMap<string, MessageRow>;
  readonly startsAt: number | undefined;
  readonly lowest: number | undefined;
  readonly shown: readonly PooledMessage[];
  readonly shownLowest: number | undefined;
}

interface DrawnWindow {
  readonly key: ThreadKey;
  readonly reaches: (rows: readonly PooledMessage[]) => boolean;
  readonly grow: () => void;
  readonly revealed: Effect.Effect<boolean>;
}

interface Stood {
  readonly pool: EntityPool;
  readonly collection: RowCollection<PooledMessage, string>;
  readonly rows: HeldRows<PooledMessage>;
  marks: MessageMarks;
  readonly heard: Set<(moved: boolean) => void>;
  readonly drawns: Set<DrawnWindow>;
  landing: number;
  readonly commits: Semaphore.Semaphore;
  readonly generations: ByHome;
  readonly owed: ByHome;
}

function byHome(): ByHome {
  return { items: new Map(), agents: new Map() };
}

function homeCounts(counts: ByHome, key: ThreadKey) {
  return key.kind === THREAD_KEY.ITEM
    ? { counts: counts.items, id: key.itemId }
    : { counts: counts.agents, id: key.agentId };
}

function countOf(counts: ByHome, key: ThreadKey): number {
  const { counts: byId, id } = homeCounts(counts, key);

  return byId.get(id) ?? 0;
}

function counted(counts: ByHome, key: ThreadKey, by: number): number {
  const { counts: byId, id } = homeCounts(counts, key);
  const next = (byId.get(id) ?? 0) + by;

  if (next === 0) byId.delete(id);
  else byId.set(id, next);

  return next;
}

type PinnedKey = Extract<ThreadKey, { readonly kind: typeof THREAD_KEY.PINNED }>;

type WindowKey = Exclude<ThreadKey, PinnedKey>;

function inThread(key: ThreadKey, row: MessageRow): boolean {
  switch (key.kind) {
    case THREAD_KEY.ITEM:
      return row.itemId === key.itemId;
    case THREAD_KEY.PINNED:
      return row.agentId === key.agentId;
    case THREAD_KEY.CHAT:
      if (row.agentId !== key.agentId) return false;

      return key.root === undefined
        ? row.threadRoot === null || row.broadcast
        : row.chatId === key.root || row.threadRoot === key.root;
  }
}

type MessageRefs = Ref<PooledMessage>;

function chosenBy(key: WindowKey, message: MessageRefs) {
  switch (key.kind) {
    case THREAD_KEY.ITEM:
      return eq(message.itemId, key.itemId);
    case THREAD_KEY.CHAT:
      return key.root === undefined
        ? and(eq(message.agentId, key.agentId), eq(message.topLevel, true))
        : and(eq(message.agentId, key.agentId), eq(message.threadRoot, key.root));
  }
}

function anchorOf(key: WindowKey) {
  if (key.kind === THREAD_KEY.ITEM) {
    const { itemId } = key;

    return (message: MessageRefs) => eq(message.itemId, itemId);
  }

  if (key.root === undefined) return undefined;
  const { agentId, root } = key;

  return (message: MessageRefs) => and(eq(message.agentId, agentId), eq(message.chatId, root));
}

function drawnQueries(
  collection: RowCollection<PooledMessage, string>,
  key: WindowKey,
  shows: number,
) {
  const window = createLiveQueryCollection({
    query: (q) =>
      q
        .from({ message: collection })
        .where(({ message }) => chosenBy(key, message))
        .orderBy(({ message }) => message.seq, "desc")
        .limit(shows),
    startSync: true,
    gcTime: 0,
  });

  const anchored = anchorOf(key);

  if (anchored === undefined) return { window, queries: [window] };

  const anchor = createLiveQueryCollection({
    query: (q) =>
      q
        .from({ message: collection })
        .where(({ message }) => anchored(message))
        .orderBy(({ message }) => message.seq, "asc")
        .limit(1),
    startSync: true,
    gcTime: 0,
  });

  return { window, queries: [window, anchor] };
}

function firstDrawn(shows: number | undefined): number {
  return Math.min(shows ?? MESSAGES_FIRST_DRAWN, MESSAGES_DRAWN);
}

function windowsNow(
  { agentId, root }: ChatOf,
  limit: number,
): readonly RowWindow<keyof PooledMessage>[] {
  const newest = { by: "seq", limit } as const;

  return root === undefined
    ? [{ where: { agentId, topLevel: true }, newest }]
    : [{ where: { agentId, threadRoot: root }, newest }, { where: { agentId, chatId: root } }];
}

function repliesQuery(collection: RowCollection<PooledMessage, string>, agentId: string) {
  return createLiveQueryCollection({
    query: (q) => {
      const root = q
        .from({ top: collection })
        .where(({ top }) => chosenBy({ kind: THREAD_KEY.CHAT, agentId }, top))
        .orderBy(({ top }) => top.seq, "desc")
        .limit(MESSAGES_PAGE)
        .select(({ top }) => ({ chatId: top.chatId }));

      return q
        .from({ message: collection })
        .innerJoin({ root }, ({ message, root }) => eq(message.threadRoot, root.chatId))
        .where(({ message }) => and(eq(message.agentId, agentId), eq(message.topLevel, false)))
        .orderBy(({ message }) => message.seq, "desc")
        .limit(MESSAGES_REPLIES)
        .select(({ message }) => message);
    },
    startSync: true,
    gcTime: 0,
  });
}

function rootFound(
  collection: RowCollection<PooledMessage, string>,
  messageId: string,
  missing: () => void,
): Effect.Effect<WindowKey> {
  return Effect.scoped(
    Effect.gen(function* () {
      const query = yield* Effect.acquireRelease(
        Effect.sync(() =>
          createLiveQueryCollection({
            query: (q) =>
              q.from({ message: collection }).where(({ message }) => eq(message.id, messageId)),
            startSync: true,
            gcTime: 0,
          }),
        ),
        (made) => Effect.promise(() => made.cleanup()),
      );

      const found = yield* Deferred.make<WindowKey>();

      const look = () => {
        const [row] = query.toArray;

        if (row === undefined || row.agentId === null || row.chatId === null) return;
        Deferred.doneUnsafe(
          found,
          Effect.succeed({ kind: THREAD_KEY.CHAT, agentId: row.agentId, root: row.chatId }),
        );
      };

      yield* Effect.acquireRelease(
        Effect.sync(() => query.subscribeChanges(look, { includeInitialState: false })),
        (subscription) => Effect.sync(() => subscription.unsubscribe()),
      );
      yield* Effect.promise(() => query.preload());
      look();

      if (!(yield* Deferred.isDone(found))) missing();

      return yield* Deferred.await(found);
    }),
  );
}

function threadOf(
  collection: RowCollection<PooledMessage, string>,
  index: Exclude<MessagesIndex, typeof POOL_INDEX.PINNED>,
  value: string,
  missing: () => void,
): Effect.Effect<WindowKey> {
  switch (index) {
    case POOL_INDEX.ITEM:
      return Effect.succeed({ kind: THREAD_KEY.ITEM, itemId: value });
    case POOL_INDEX.CHAT:
      return Effect.succeed({ kind: THREAD_KEY.CHAT, agentId: value });
    case POOL_INDEX.THREAD:
      return rootFound(collection, value, missing);
  }
}

export function messagesParams(key: ThreadKey) {
  switch (key.kind) {
    case THREAD_KEY.ITEM:
      return { kind: key.kind, id: key.itemId };
    case THREAD_KEY.PINNED:
      return { kind: key.kind, id: key.agentId };
    case THREAD_KEY.CHAT:
      return {
        kind: key.kind,
        id: key.agentId,
        ...(key.root === undefined ? undefined : { root: key.root }),
      };
  }
}

const WHOLE_WINDOW = MESSAGES_PAGE + 1;

const FROM_FIRST = 0;

function floorOf(answered: readonly PooledMessage[]): number {
  if (answered.length < WHOLE_WINDOW) return FROM_FIRST;
  const newest = answered.map((message) => message.seq).toSorted((one, other) => other - one);

  return newest[WHOLE_WINDOW - 1] ?? FROM_FIRST;
}

function filesInOrder(files: readonly MessageFile[]): readonly MessageFile[] {
  return files.toSorted((one, other) => (one.position ?? Infinity) - (other.position ?? Infinity));
}

function filesByMessage(files: readonly MessageFile[]): ReadonlyMap<string, MessageFile[]> {
  const grouped = new Map<string, MessageFile[]>();

  for (const file of files) {
    const { messageId } = file;

    if (messageId === null) continue;
    const held = grouped.get(messageId);

    if (held === undefined) grouped.set(messageId, [file]);
    else held.push(file);
  }

  return grouped;
}

function homeQuery(collection: RowCollection<PooledMessage, string>, key: ThreadKey) {
  return createLiveQueryCollection({
    query: (q) =>
      q
        .from({ message: collection })
        .where(({ message }) =>
          key.kind === THREAD_KEY.ITEM
            ? eq(message.itemId, key.itemId)
            : eq(message.agentId, key.agentId),
        ),
    startSync: true,
    gcTime: 0,
  });
}

function askedRowsQuery(collection: RowCollection<PooledMessage, string>, agentId: string) {
  return createLiveQueryCollection({
    query: (q) => {
      const asked = q
        .from({ ask: collection })
        .where(({ ask }) => eq(ask.item?.agentId, agentId))
        .select(({ ask }) => ({ itemId: ask.itemId }))
        .distinct();

      return q
        .from({ message: collection })
        .innerJoin({ asked }, ({ message, asked }) => eq(message.itemId, asked.itemId))
        .select(({ message }) => message);
    },
    startSync: true,
    gcTime: 0,
  });
}

function askedIn(
  thread: readonly PooledMessage[],
  itemRows: readonly PooledMessage[],
): readonly PooledMessage[] {
  const chatIds = new Set(thread.flatMap((message) => message.chatId ?? []));
  const shown = new Set(thread.map((message) => message.id));

  const itemIds = new Set(
    itemRows.flatMap((message) =>
      message.item != null && message.itemId !== null && chatIds.has(message.item.key)
        ? [message.itemId]
        : [],
    ),
  );

  return itemIds.size === 0
    ? []
    : itemRows.filter(
        (message) =>
          message.itemId !== null && itemIds.has(message.itemId) && !shown.has(message.id),
      );
}

function everyQuery(collection: RowCollection<PooledMessage, string>) {
  return createLiveQueryCollection({
    query: (q) => q.from({ message: collection }),
    startSync: true,
    gcTime: 0,
  });
}

interface ReadQuery {
  readonly toArray: readonly object[];
  readonly preload: () => Promise<void>;
  readonly cleanup: () => Promise<void>;
}

function readOnce(make: () => ReadQuery): Effect.Effect<readonly PooledMessage[]> {
  return Effect.map(preloadedRows(make), (rows) =>
    rows.map((row) => rowOf<PooledMessage, object>(row)),
  );
}

function filesMoved(
  held: readonly PooledMessage[],
  moved: ReadonlyMap<string, readonly MessageFile[]>,
  gone: ReadonlySet<string>,
): readonly PooledMessage[] {
  return held.flatMap((message) => {
    const carried = moved.get(message.id) ?? [];
    const named = new Set(carried.map((file) => file.attachmentId));

    const left = message.files.filter(
      (file) => !named.has(file.attachmentId) && !gone.has(file.attachmentId),
    );

    if (carried.length === 0 && left.length === message.files.length) return [];

    return [{ ...message, files: filesInOrder([...left, ...carried]) }];
  });
}

function looseFiles(
  files: readonly MessageFile[],
  carried: ReadonlySet<string>,
): ReadonlyMap<string, readonly MessageFile[]> {
  return filesByMessage(
    files.filter((file) => file.messageId === null || !carried.has(file.messageId)),
  );
}

function laidRows(stood: Stood, laid: LaidMessages): Effect.Effect<readonly PooledMessage[]> {
  const carried = new Set(laid.messages.map((message) => message.id));
  const answered = pooledOf(laid);
  const loose = looseFiles(laid.files, carried);

  if (loose.size === 0 && laid.goneFiles.length === 0) return Effect.succeed(answered);

  return Effect.map(
    readOnce(() => everyQuery(stood.collection)),
    (held) => [
      ...answered,
      ...filesMoved(
        held.filter((message) => !carried.has(message.id)),
        loose,
        new Set(laid.goneFiles),
      ),
    ],
  );
}

const ASKED_HOW = { WHOLE: "whole", DELTA: "delta", PAGE: "page" } as const;

type AskedHow = (typeof ASKED_HOW)[keyof typeof ASKED_HOW];

interface Landing {
  readonly rows: readonly PooledMessage[];
  readonly gone: readonly string[];
  readonly read?: ReadRange;
}

interface ReadRange {
  readonly gaps: readonly MessageGap[];
  readonly floor: number | undefined;
}

function highestSeq(rows: readonly MessageRow[]): number | undefined {
  return rows.reduce<number | undefined>(
    (highest, row) => (highest === undefined || row.seq > highest ? row.seq : highest),
    undefined,
  );
}

function lowestOf(seqs: readonly (number | undefined)[]): number | undefined {
  return seqs.reduce<number | undefined>(
    (lowest, seq) => (seq === undefined || (lowest !== undefined && lowest <= seq) ? lowest : seq),
    undefined,
  );
}

function lowestSeq(rows: readonly MessageRow[]): number | undefined {
  return lowestOf(rows.map((row) => row.seq));
}

function wholeRead(
  marks: MessageMarks,
  key: ThreadKey,
  answered: readonly PooledMessage[],
  kept: readonly PooledMessage[],
  floor: number,
): ReadRange {
  const was = floorIn(marks, key);
  const start = lowestSeq(answered.filter((message) => message.seq < floor));

  const alone =
    start === undefined
      ? { gaps: [], floor }
      : { gaps: gapAdded([], { below: start, above: floor }), floor: start };

  if (was === undefined || floor <= was) return alone;
  const covered = gapsCovered(gapsOf(marks, key), floor, Number.POSITIVE_INFINITY);
  const run = kept.filter((message) => message.seq >= was);
  const ofThread = key.kind === THREAD_KEY.CHAT && key.root !== undefined;

  if (!ofThread && run.some((message) => message.seq >= floor)) {
    return { gaps: covered, floor: was };
  }

  const below = highestSeq(run.filter((message) => message.seq < floor));

  return below === undefined
    ? alone
    : { gaps: gapAdded(covered, { below, above: floor }), floor: was };
}

function local(message: MessageRow): boolean {
  return message.seq === UNSEQUENCED;
}

function landedOf(rows: readonly MessageRow[]): ReadonlyMap<string, MessageRow> {
  return new Map(
    rows.flatMap((message) =>
      local(message) || message.clientKey === null ? [] : [[message.clientKey, message] as const],
    ),
  );
}

function replacedIn(landed: ReadonlyMap<string, MessageRow>, message: MessageRow): boolean {
  const over = message.clientKey === null ? undefined : landed.get(message.clientKey);

  return (
    local(message) &&
    over !== undefined &&
    over.agentId === message.agentId &&
    (message.itemId === null || over.itemId === message.itemId)
  );
}

function landedLocals(rows: readonly MessageRow[]): ReadonlySet<string> {
  const landed = landedOf(rows);

  return new Set(
    rows.flatMap((message) =>
      replacedIn(landed, message) && landed.get(message.clientKey ?? "")?.id !== message.id
        ? [message.id]
        : [],
    ),
  );
}

function threadOfRow(row: MessageRow): string | null {
  return row.threadRoot ?? row.chatId;
}

function repliesLeft(
  held: readonly PooledMessage[],
  answered: readonly PooledMessage[],
  replies: readonly PooledMessage[],
): readonly PooledMessage[] {
  const roots = new Set(
    answered.flatMap((message) => (message.threadRoot === null ? [message.chatId] : [])),
  );

  const carried = new Set(replies.map((reply) => reply.id));

  const floor =
    replies.length > MESSAGES_REPLIES
      ? (lowestSeq(replies) ?? Number.NEGATIVE_INFINITY)
      : Number.NEGATIVE_INFINITY;

  return held.filter(
    (message) =>
      !local(message) &&
      !message.topLevel &&
      roots.has(message.threadRoot) &&
      message.seq >= floor &&
      !carried.has(message.id),
  );
}

interface AnsweredRows {
  readonly whole: boolean;
  readonly rows: readonly PooledMessage[];
  readonly replies: readonly PooledMessage[] | undefined;
  readonly loose: ReadonlyMap<string, readonly MessageFile[]>;
  readonly gone: readonly string[];
}

function answeredRows(
  key: ThreadKey,
  read: MessagesRows,
  standing: SyncStanding | undefined,
): AnsweredRows {
  const rows = pooledOf(read);

  return {
    whole: standing?.past === undefined,
    rows,
    replies: repliesOf(key, read),
    loose: looseFiles(read.files, new Set(rows.map((message) => message.id))),
    gone: standing?.gone ?? [],
  };
}

function wholeLanding(
  marks: MessageMarks,
  key: ThreadKey,
  held: readonly PooledMessage[],
  { rows: answered, replies }: AnsweredRows,
): Landing {
  const floor = floorOf(answered);
  const carried = new Set(answered.map((message) => message.id));

  const homed = held.filter((message) => inThread(key, message));
  const kept = homed.filter((message) => !local(message));
  const left = kept.filter((message) => message.seq >= floor && !carried.has(message.id));

  const gone = replies === undefined ? left : [...left, ...repliesLeft(held, answered, replies)];

  const leftIds = new Set(gone.map((message) => message.id));
  const standing = held.filter((message) => !leftIds.has(message.id));
  const rows = [...answered, ...(replies ?? []).filter((reply) => !carried.has(reply.id))];

  return {
    rows,
    gone: [...leftIds, ...landedLocals([...rows, ...standing])],
    read: wholeRead(marks, key, answered, kept, floor),
  };
}

function pinnedLanding(
  stood: Stood,
  key: PinnedKey,
  answered: readonly PooledMessage[],
): Effect.Effect<Landing> {
  return Effect.map(
    readOnce(() => homeQuery(stood.collection, key)),
    (held) => {
      const carried = new Set(answered.map((message) => message.id));
      const roots = pinnedRootsOf(answered);
      const everyPinned = roots.size < MESSAGES_PINNED;

      const unpinned = held.flatMap((message) => {
        if (message.pinnedAt === null || carried.has(message.id)) return [];
        const root = threadOfRow(message);

        return everyPinned || (root !== null && roots.has(root))
          ? [{ ...message, pinnedAt: null, pinnedByName: null, pinnedById: null }]
          : [];
      });

      return {
        rows: [...answered, ...unpinned],
        gone: [...landedLocals([...answered, ...held])],
      };
    },
  );
}

function pageLanding(
  stood: Stood,
  key: ThreadKey,
  answered: readonly PooledMessage[],
  before: number,
): Effect.Effect<Landing> {
  return Effect.map(
    readOnce(() => homeQuery(stood.collection, key)),
    (held) => {
      const floor = floorOf(answered);
      const was = floorIn(stood.marks, key);
      const carried = new Set(answered.map((message) => message.id));

      const gone = held.filter(
        (message) =>
          inThread(key, message) &&
          message.seq >= floor &&
          message.seq < before &&
          !carried.has(message.id),
      );

      return {
        rows: answered,
        gone: [...gone.map((message) => message.id), ...landedLocals([...answered, ...held])],
        read: {
          gaps: gapsCovered(gapsOf(stood.marks, key), floor, before - 1),
          floor: was === undefined ? undefined : Math.min(was, floor),
        },
      };
    },
  );
}

function deltaLanding(
  held: readonly PooledMessage[],
  { rows: answered, loose, gone }: AnsweredRows,
): Landing {
  const carried = new Set(answered.map((message) => message.id));
  const left = new Set(gone);
  const standing = held.filter((message) => !left.has(message.id));
  const goneSet = new Set([...left, ...landedLocals([...answered, ...standing])]);

  return {
    rows: [
      ...answered,
      ...filesMoved(
        held.filter((message) => !carried.has(message.id) && !goneSet.has(message.id)),
        loose,
        goneSet,
      ),
    ],
    gone: [...goneSet],
  };
}

function landingOver(
  marks: MessageMarks,
  key: ThreadKey,
  held: readonly PooledMessage[],
  answered: AnsweredRows,
): Landing {
  return answered.whole ? wholeLanding(marks, key, held, answered) : deltaLanding(held, answered);
}

function matching(
  collection: RowCollection<PooledMessage, string>,
  matches: (message: MessageRefs) => ReturnType<typeof eq>,
): Effect.Effect<readonly PooledMessage[]> {
  return readOnce(() =>
    createLiveQueryCollection({
      query: (q) => q.from({ message: collection }).where(({ message }) => matches(message)),
      startSync: true,
      gcTime: 0,
    }),
  );
}

function threadRead(
  collection: RowCollection<PooledMessage, string>,
  key: WindowKey,
): Effect.Effect<readonly PooledMessage[]> {
  const anchored = anchorOf(key);
  const chosen = matching(collection, (message) => chosenBy(key, message));

  return anchored === undefined || key.kind === THREAD_KEY.ITEM
    ? chosen
    : Effect.zipWith(chosen, matching(collection, anchored), (rows, roots) => [...rows, ...roots], {
        concurrent: true,
      });
}

function localsLandedBy(
  collection: RowCollection<PooledMessage, string>,
  { rows, replies = [] }: AnsweredRows,
): Effect.Effect<readonly PooledMessage[]> {
  const localIds = new Set([...rows, ...replies].flatMap(({ clientKey }) => clientKey ?? []));

  return localIds.size === 0
    ? Effect.succeed([])
    : Effect.map(
        readOnce(() => idsQuery(collection, [...localIds])),
        (held) => held.filter(local),
      );
}

function repliesHeld(
  collection: RowCollection<PooledMessage, string>,
  key: WindowKey,
  { rows, replies }: AnsweredRows,
): Effect.Effect<readonly PooledMessage[]> {
  const roots = rows.flatMap((message) =>
    message.threadRoot === null ? (message.chatId ?? []) : [],
  );

  if (key.kind === THREAD_KEY.ITEM || replies === undefined || roots.length === 0) {
    return Effect.succeed([]);
  }

  return matching(collection, (message) =>
    and(eq(message.agentId, key.agentId), inArray(message.threadRoot, roots)),
  );
}

function heldUnder(
  { collection }: Stood,
  key: ThreadKey,
  answered: AnsweredRows,
): Effect.Effect<readonly PooledMessage[]> {
  const { whole, loose, gone } = answered;
  const locals = localsLandedBy(collection, answered);

  if (!whole && loose.size === 0 && gone.length === 0) return locals;
  const ofThread = key.kind === THREAD_KEY.CHAT && key.root !== undefined;

  const read =
    key.kind !== THREAD_KEY.PINNED && (whole || ofThread)
      ? [threadRead(collection, key), repliesHeld(collection, key, answered)]
      : [readOnce(() => homeQuery(collection, key))];

  return Effect.map(Effect.all([...read, locals], { concurrency: "unbounded" }), (each) => [
    ...new Map(each.flat().map((message) => [message.id, message])).values(),
  ]);
}

export function chatMessage(
  pool: EntityPool,
  agentId: string,
  chatId: string,
): Effect.Effect<PooledMessage | undefined> {
  const laid = pool.row(MESSAGE, chatId);

  if (laid?.agentId === agentId && laid.chatId === chatId) return Effect.succeed(laid);
  const collection = pool.standing(MESSAGE)?.collection;

  if (collection === undefined) return Effect.succeed(undefined);

  return Effect.map(
    readOnce(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ message: collection })
            .where(({ message }) => and(eq(message.agentId, agentId), eq(message.chatId, chatId)))
            .orderBy(({ message }) => message.seq, "asc")
            .limit(1),
        startSync: true,
        gcTime: 0,
      }),
    ),
    ([found]) => (found === undefined ? undefined : pool.row(MESSAGE, found.id)),
  );
}

export function chatThreadMessages(
  pool: EntityPool,
  agentId: string,
  root: string,
): Effect.Effect<readonly PooledMessage[]> {
  const collection = pool.standing(MESSAGE)?.collection;

  if (collection === undefined) return Effect.succeed([]);

  return Effect.zipWith(
    chatMessage(pool, agentId, root),
    readOnce(() =>
      createLiveQueryCollection({
        query: (q) =>
          q
            .from({ message: collection })
            .where(({ message }) =>
              and(eq(message.agentId, agentId), eq(message.threadRoot, root)),
            ),
        startSync: true,
        gcTime: 0,
      }),
    ),
    (rootRow, replies) => [
      ...(rootRow === undefined ? [] : [rootRow]),
      ...replies.flatMap(({ id }) => pool.row(MESSAGE, id) ?? []),
    ],
  );
}

export function pooled(message: MessageRow, files: readonly MessageFile[]): PooledMessage {
  return {
    ...message,
    files: filesInOrder(files),
    topLevel: message.threadRoot === null || message.broadcast,
  };
}

function pooledOf(rows: Pick<MessagesRows, "messages" | "files">): readonly PooledMessage[] {
  const filesOf = filesByMessage(rows.files);

  return rows.messages.map((message) => pooled(message, filesOf.get(message.id) ?? []));
}

function askedOf(rows: MessagesRows): readonly PooledMessage[] {
  return pooledOf({ messages: rows.asks ?? [], files: rows.files });
}

function repliesOf(key: ThreadKey, rows: MessagesRows): readonly PooledMessage[] | undefined {
  return key.kind !== THREAD_KEY.CHAT || key.root !== undefined || rows.replies === undefined
    ? undefined
    : pooledOf({ messages: rows.replies, files: rows.files });
}

function itemsQuery(collection: RowCollection<PooledMessage, string>, itemIds: readonly string[]) {
  return createLiveQueryCollection({
    query: (q) =>
      q.from({ message: collection }).where(({ message }) => inArray(message.itemId, [...itemIds])),
    startSync: true,
    gcTime: 0,
  });
}

function idsQuery(collection: RowCollection<PooledMessage, string>, ids: readonly string[]) {
  return createLiveQueryCollection({
    query: (q) =>
      q.from({ message: collection }).where(({ message }) => inArray(message.id, [...ids])),
    startSync: true,
    gcTime: 0,
  });
}

function itemIdsOf(rows: readonly PooledMessage[]): readonly string[] {
  return [...new Set(rows.flatMap((message) => (message.itemId === null ? [] : [message.itemId])))];
}

function askedFloors(asked: readonly PooledMessage[]): ReadonlyMap<string, number> {
  const byItem = new Map<string, number[]>();

  for (const message of asked) {
    if (message.itemId === null) continue;
    byItem.set(message.itemId, [...(byItem.get(message.itemId) ?? []), message.seq]);
  }

  return new Map(
    [...byItem].flatMap(([itemId, seqs]) => {
      const newest = seqs.toSorted((one, other) => other - one);

      const floor =
        newest.length < INBOX_BOUNDS.MAX_MESSAGES_READ
          ? Number.NEGATIVE_INFINITY
          : newest[INBOX_BOUNDS.MAX_MESSAGES_READ - 1];

      return floor === undefined ? [] : [[itemId, floor] as const];
    }),
  );
}

function itemKept(message: PooledMessage, standing: PooledMessage | undefined): PooledMessage {
  return message.item == null && standing?.item != null
    ? { ...message, item: standing.item }
    : message;
}

function askedLanding(
  stood: Stood,
  landing: Landing,
  asked: readonly PooledMessage[],
  how: AskedHow,
): Effect.Effect<Landing> {
  const itemIds = itemIdsOf([...landing.rows, ...asked]);

  if (itemIds.length === 0) return Effect.succeed(landing);

  return Effect.map(
    readOnce(() => itemsQuery(stood.collection, itemIds)),
    (held) => {
      const heldById = new Map(held.map((message) => [message.id, message]));
      const carried = new Set(asked.map((message) => message.id));
      const floors = how === ASKED_HOW.WHOLE ? askedFloors(asked) : new Map<string, number>();

      const stale = held.filter((message) => {
        const floor = message.itemId === null ? undefined : floors.get(message.itemId);

        return (
          floor !== undefined && message.seq >= floor && !carried.has(message.id) && !local(message)
        );
      });

      const standingKept = landing.rows.map((message) =>
        itemKept(message, heldById.get(message.id)),
      );

      const landed =
        how === ASKED_HOW.PAGE
          ? asked.filter((message) => {
              const standing = heldById.get(message.id);

              return standing === undefined || (standing.item == null && message.item != null);
            })
          : asked;

      return {
        ...landing,
        rows: [...standingKept, ...landed],
        gone: [...landing.gone, ...stale.map((message) => message.id)],
      };
    },
  );
}

const decodePage = (answer: MessagesAnswer) =>
  Schema.decodeUnknownOption(MESSAGES_READ.rows)({
    messages: answer.queries.messages.rows,
    asks: answer.queries.asks?.rows ?? [],
    files: answer.queries.files.rows,
  });

function aboveGap(
  key: ThreadKey,
  rows: readonly PooledMessage[],
  above: number,
): readonly PooledMessage[] {
  const lowest = lowestSeq(rows);

  return rows.filter(
    (message) =>
      message.seq >= above ||
      (key.kind === THREAD_KEY.ITEM && message.seq === lowest) ||
      (key.kind === THREAD_KEY.CHAT && key.root !== undefined && message.chatId === key.root),
  );
}

function newestFirst(one: PooledMessage, other: PooledMessage): number {
  return other.seq - one.seq || other.createdAt - one.createdAt;
}

function pendingLaid(
  key: ThreadKey,
  rows: readonly PooledMessage[],
  pending: ReadonlyMap<string, PooledMessage | typeof ROW_GONE> | undefined,
): readonly PooledMessage[] {
  if (pending === undefined || pending.size === 0) return rows;
  const placed = new Set<string>();

  const laid = rows.flatMap((row) => {
    placed.add(row.id);
    const drawn = pending.get(row.id) ?? row;

    return drawn === ROW_GONE || !inThread(key, drawn) ? [] : [drawn];
  });

  const added = [...pending].flatMap(([id, drawn]) =>
    placed.has(id) || drawn === ROW_GONE || !inThread(key, drawn) ? [] : [drawn],
  );

  return added.length === 0 ? laid : [...added, ...laid].toSorted(newestFirst);
}

function unreplaced(rows: readonly PooledMessage[]): readonly PooledMessage[] {
  const replaced = landedLocals(rows);

  return replaced.size === 0 ? rows : rows.filter((row) => !replaced.has(row.id));
}

function startOf(rows: readonly PooledMessage[], above: number): number | undefined {
  if (above <= FROM_FIRST) return undefined;
  const lowest = lowestSeq(rows.filter((row) => row.seq >= above && !local(row)));

  return rows.find((row) => row.seq === lowest)?.createdAt;
}

function takenBefore(startsAt: number | undefined, row: PooledMessage): boolean {
  return startsAt !== undefined && local(row) && row.delivered === true && row.createdAt < startsAt;
}

function shownAbove(
  key: ThreadKey,
  rows: readonly PooledMessage[],
  above: number,
): readonly PooledMessage[] {
  const startsAt = startOf(rows, above);

  return aboveGap(key, rows, above).filter((row) => !takenBefore(startsAt, row));
}

function queriedRows(queries: readonly { readonly toArray: readonly object[] }[]) {
  return new Map(
    queries
      .flatMap((query) => query.toArray)
      .map((row) => rowOf<PooledMessage, object>(row))
      .map((row) => [row.id, row]),
  );
}

function pinnedLaid(
  key: PinnedKey,
  held: readonly PooledMessage[],
  pending: Pending,
): readonly PooledMessage[] {
  const rows = unreplaced(pendingLaid(key, held, pending));
  const roots = pinnedRootsOf(rows);

  return rows.filter((row) => {
    const root = threadOfRow(row);

    return root !== null && roots.has(root);
  });
}

function windowLaid(
  key: ThreadKey,
  byId: ReadonlyMap<string, PooledMessage>,
  pending: Pending,
  above: number,
): LaidWindow {
  const rows = unreplaced(pendingLaid(key, [...byId.values()], pending).toSorted(newestFirst));
  const shown = above === Number.NEGATIVE_INFINITY ? rows : shownAbove(key, rows, above);

  return {
    byId,
    pending,
    above,
    landed: landedOf(rows),
    startsAt: startOf(rows, above),
    lowest: lowestSeq(rows),
    shown,
    shownLowest: lowestSeq(shown),
  };
}

function repliedThreads(
  marks: MessageMarks,
  agentId: string,
  held: readonly PooledMessage[],
  pending: Pending,
): ReadonlyMap<string, readonly PooledMessage[]> {
  const rows = unreplaced(pendingLaid({ kind: THREAD_KEY.PINNED, agentId }, held, pending));
  const replied = new Set(rows.flatMap((row) => row.threadRoot ?? []));

  const roots = new Set(
    rows.flatMap((row) => (row.chatId !== null && replied.has(row.chatId) ? [row.chatId] : [])),
  );

  return new Map(
    [...rowsByRoot(rows.toSorted(newestFirst), roots)].map(([root, thread]) => {
      const key: ThreadKey = { kind: THREAD_KEY.CHAT, agentId, root };
      const from = readDownTo(marks, key);

      return [root, from === undefined ? thread : shownAbove(key, thread, from)];
    }),
  );
}

function drawnIn(
  key: ThreadKey,
  byId: ReadonlyMap<string, PooledMessage>,
  pending: Pending,
  id: string,
): PooledMessage | undefined {
  if (!pending.has(id)) return byId.get(id);
  const drawn = pending.get(id);

  return drawn === undefined || drawn === ROW_GONE || !inThread(key, drawn) ? undefined : drawn;
}

function sameLanding(one: MessageRow | undefined, other: MessageRow | undefined): boolean {
  const lands = (row: MessageRow | undefined) =>
    row !== undefined && !local(row) && row.clientKey !== null;

  if (!lands(one) && !lands(other)) return true;

  return (
    one !== undefined &&
    other !== undefined &&
    local(one) === local(other) &&
    one.clientKey === other.clientKey &&
    one.agentId === other.agentId &&
    one.itemId === other.itemId
  );
}

function aboveLowest(laid: LaidWindow, row: MessageRow | undefined): boolean {
  if (row === undefined) return true;
  const { lowest, shownLowest } = laid;

  return (
    lowest !== undefined && shownLowest !== undefined && row.seq > lowest && row.seq > shownLowest
  );
}

function shownIn(key: ThreadKey, laid: LaidWindow, row: PooledMessage | undefined): boolean {
  if (row === undefined || replacedIn(laid.landed, row) || takenBefore(laid.startsAt, row)) {
    return false;
  }

  return (
    row.seq >= laid.above ||
    (key.kind === THREAD_KEY.CHAT && key.root !== undefined && row.chatId === key.root)
  );
}

function placeOf(shown: readonly PooledMessage[], row: PooledMessage): number {
  let low = 0;
  let high = shown.length;

  while (low < high) {
    const middle = (low + high) >>> 1;
    const at = shown[middle];

    if (at !== undefined && newestFirst(at, row) < 0) low = middle + 1;
    else high = middle;
  }

  return low;
}

function tiedAt(shown: readonly PooledMessage[], at: number, row: PooledMessage): boolean {
  const there = shown[at];

  return there !== undefined && newestFirst(there, row) === 0;
}

function withoutRow(
  shown: readonly PooledMessage[],
  row: PooledMessage,
): readonly PooledMessage[] | undefined {
  for (let at = placeOf(shown, row); tiedAt(shown, at, row); at += 1) {
    if (shown[at]?.id === row.id) return shown.toSpliced(at, 1);
  }

  return undefined;
}

function withRow(
  shown: readonly PooledMessage[],
  row: PooledMessage,
): readonly PooledMessage[] | undefined {
  const at = placeOf(shown, row);

  return tiedAt(shown, at, row) ? undefined : shown.toSpliced(at, 0, row);
}

function rowMoved(
  key: ThreadKey,
  laid: LaidWindow,
  shown: readonly PooledMessage[],
  was: PooledMessage | undefined,
  now: PooledMessage | undefined,
): readonly PooledMessage[] | undefined {
  if (!sameLanding(was, now) || !aboveLowest(laid, was) || !aboveLowest(laid, now)) {
    return undefined;
  }

  const left = was !== undefined && shownIn(key, laid, was) ? withoutRow(shown, was) : shown;

  if (left === undefined || now === undefined || !shownIn(key, laid, now)) return left;

  return withRow(left, now);
}

function windowMoved(
  key: ThreadKey,
  laid: LaidWindow,
  pending: Pending,
  above: number,
): LaidWindow | undefined {
  if (above !== laid.above) return undefined;
  let shown: readonly PooledMessage[] | undefined = laid.shown;

  for (const id of new Set([...laid.pending.keys(), ...pending.keys()])) {
    const was = drawnIn(key, laid.byId, laid.pending, id);
    const now = drawnIn(key, laid.byId, pending, id);

    if (was === now || (was !== undefined && now !== undefined && Equal.equals(was, now))) {
      continue;
    }

    shown = rowMoved(key, laid, shown, was, now);

    if (shown === undefined) return undefined;
  }

  return { ...laid, pending, shown };
}

function told(stood: Stood, moved: boolean): void {
  for (const hear of stood.heard) hear(moved);
}

function whileLanding<A>(stood: Stood, laying: Effect.Effect<A>, moved: boolean): Effect.Effect<A> {
  return Effect.acquireUseRelease(
    Effect.sync(() => {
      stood.landing += 1;
    }),
    () => laying,
    () =>
      Effect.sync(() => {
        stood.landing -= 1;
        told(stood, moved);
      }),
  );
}

function readMoved(marks: MessageMarks, key: ThreadKey, read: ReadRange): MessageMarks {
  const moved = gapsMoved(marks, key, read.gaps);

  return read.floor === undefined ? moved : floorMoved(moved, key, read.floor);
}

function marksRead(
  marks: MessageMarks,
  key: ThreadKey,
  read: ReadRange | undefined,
  next?: string,
): MessageMarks {
  const moved = next === undefined || next === "" ? marks : cursorMoved(marks, key, next);

  return read === undefined ? moved : readMoved(moved, key, read);
}

interface Laying {
  readonly asked?: readonly PooledMessage[];
  readonly how?: AskedHow;
  readonly at?: LaidMessages["at"];
  readonly marks?: MessageMarks;
}

function placed(
  stood: Stood,
  { rows, gone }: Landing,
  { at, marks = stood.marks }: Pick<Laying, "at" | "marks"> = {},
): Effect.Effect<void> {
  return whileLanding(
    stood,
    Effect.suspend(() => {
      stood.marks = marks;

      return stood.rows.answer(rows, {
        gone,
        ...(at === undefined ? undefined : { at }),
        cursor: marks,
      });
    }),
    rows.length > 0 || gone.length > 0,
  );
}

function keepsRefused(stood: Stood, held: PooledMessage): boolean {
  const message = stood.pool.row(MESSAGE, held.id) ?? held;

  return local(message) && turnedDown(message);
}

function refusedKept(stood: Stood, landing: Landing): Effect.Effect<Landing> {
  const { rows, gone } = landing;
  const ids = [...gone, ...rows.flatMap(({ id, clientKey }) => (id === clientKey ? [id] : []))];

  if (ids.length === 0) return Effect.succeed(landing);

  return Effect.map(
    readOnce(() => idsQuery(stood.collection, ids)),
    (held) => {
      const refused = new Set(
        held.flatMap((message) => (keepsRefused(stood, message) ? [message.id] : [])),
      );

      return refused.size === 0
        ? landing
        : {
            ...landing,
            rows: rows.filter(({ id }) => !refused.has(id)),
            gone: gone.filter((id) => !refused.has(id)),
          };
    },
  );
}

function laid(
  stood: Stood,
  landing: Landing,
  { asked = [], how = ASKED_HOW.DELTA, ...laying }: Laying = {},
): Effect.Effect<Landing> {
  return askedLanding(stood, landing, asked, how).pipe(
    Effect.flatMap((answered) => refusedKept(stood, answered)),
    Effect.tap((kept) => placed(stood, kept, laying)),
  );
}

function drawnAhead(
  stood: Stood,
  key: WindowKey,
  byId: ReadonlyMap<string, PooledMessage>,
  pending: Pending,
  ahead: readonly AnsweredRows[],
  floor: number | undefined,
): readonly PooledMessage[] {
  const over = new Map(byId);
  let { marks } = stood;

  const refused = (id: string) => {
    const held = byId.get(id);

    return held !== undefined && keepsRefused(stood, held);
  };

  for (const answered of ahead) {
    const landing = landingOver(marks, key, [...over.values()], answered);

    for (const id of landing.gone) if (!refused(id)) over.delete(id);

    for (const row of landing.rows) {
      if (inThread(key, row) && !refused(row.id)) over.set(row.id, itemKept(row, over.get(row.id)));
    }

    marks = marksRead(marks, key, landing.read);
  }

  const above = Math.max(
    readDownTo(marks, key) ?? Number.NEGATIVE_INFINITY,
    floor ?? Number.NEGATIVE_INFINITY,
  );

  return windowLaid(key, over, pending, above).shown;
}

function landedAfter(earlier: Landing | undefined, later: Landing): Landing {
  if (earlier === undefined) return later;
  const moved = new Set([...later.gone, ...later.rows.map((row) => row.id)]);

  return {
    rows: [...earlier.rows.filter((row) => !moved.has(row.id)), ...later.rows],
    gone: [...earlier.gone.filter((id) => !moved.has(id)), ...later.gone],
  };
}

function askedShown(
  askedBy: string,
  byId: ReadonlyMap<string, PooledMessage>,
  { rows, gone }: Landing,
): boolean {
  const left = new Set(gone);
  const landed = new Map(rows.flatMap((row) => (left.has(row.id) ? [] : [[row.id, row]])));

  const itemIds = new Set(
    itemIdsOf(
      [...landed.values(), ...byId.values()].filter((row) => row.item?.agentId === askedBy),
    ),
  );

  return (
    gone.every((id) => !byId.has(id)) &&
    [...landed.values()].every(
      (row) =>
        row.itemId === null ||
        !itemIds.has(row.itemId) ||
        Equal.equals(byId.get(row.id), rowOf<PooledMessage, PooledMessage>(row)),
    )
  );
}

function landingShown(
  key: WindowKey,
  byId: ReadonlyMap<string, PooledMessage>,
  { rows, gone }: Landing,
  shows: number,
): boolean {
  const left = new Set(gone);

  const own = [...new Map(rows.map((row) => [row.id, row])).values()].filter(
    (row) => inThread(key, row) && !left.has(row.id),
  );

  const anchors = (row: PooledMessage) =>
    key.kind === THREAD_KEY.CHAT && key.root !== undefined && row.chatId === key.root;

  const newest = own
    .filter((row) => !anchors(row))
    .toSorted(newestFirst)
    .slice(0, shows);

  return (
    gone.every((id) => !byId.has(id)) &&
    [...own.filter(anchors), ...newest].every((row) =>
      Equal.equals(byId.get(row.id), rowOf<PooledMessage, PooledMessage>(row)),
    )
  );
}

function owe(stood: Stood, key: ThreadKey): void {
  const { counts, id } = homeCounts(stood.owed, key);

  counts.set(id, 1);
}

function committed<A>(stood: Stood, committing: Effect.Effect<A>): Effect.Effect<A> {
  return stood.commits.withPermits(1)(committing);
}

function landed(
  stood: Stood,
  key: ThreadKey,
  rows: MessagesRows,
  standing: SyncStanding | undefined,
): Effect.Effect<Landing> {
  return committed(
    stood,
    Effect.gen(function* () {
      counted(stood.generations, key, 1);
      owe(stood, key);
      const answered = answeredRows(key, rows, standing);

      const landing =
        key.kind === THREAD_KEY.PINNED && answered.whole
          ? yield* pinnedLanding(stood, key, answered.rows)
          : landingOver(stood.marks, key, yield* heldUnder(stood, key, answered), answered);

      return yield* laid(stood, landing, {
        asked: askedOf(rows),
        how: answered.whole ? ASKED_HOW.WHOLE : ASKED_HOW.DELTA,
        at: syncIdOf(standing),
        marks: marksRead(stood.marks, key, landing.read, standing?.next),
      });
    }),
  );
}

function homeOf(key: ThreadKey): MessageHome {
  return key.kind === THREAD_KEY.ITEM
    ? { kind: MESSAGE_HOME.ITEM, itemId: key.itemId }
    : { kind: MESSAGE_HOME.AGENT, agentId: key.agentId };
}

function readCut(marks: MessageMarks, key: ThreadKey, cut: number | undefined): MessageMarks {
  if (cut === undefined) return marks;

  return readMoved(marks, key, {
    gaps: gapsOf(marks, key).filter((gap) => gap.above > cut),
    floor: Math.max(floorIn(marks, key) ?? FROM_FIRST, cut),
  });
}

const NONE_SPARED: ReadonlySet<string> = new Set();

function capped(
  stood: Stood,
  key: ThreadKey,
  held: () => boolean,
  spared: (agentId: string) => Effect.Effect<ReadonlySet<string>>,
): Effect.Effect<void> {
  return committed(
    stood,
    Effect.gen(function* () {
      if (held()) return;
      const { counts: owed, id } = homeCounts(stood.owed, key);
      const home = homeOf(key);
      const rows = yield* readOnce(() => homeQuery(stood.collection, key));

      const out = cappedOut(
        home,
        rows.filter((message) => !local(message)),
        home.kind === MESSAGE_HOME.AGENT ? yield* spared(home.agentId) : NONE_SPARED,
      );

      if (out.gone.length === 0) {
        owed.delete(id);

        return;
      }

      const agentId = key.kind === THREAD_KEY.ITEM ? undefined : key.agentId;
      const top: ThreadKey = agentId === undefined ? key : { kind: THREAD_KEY.CHAT, agentId };
      let marks = readCut(stood.marks, top, out.cut);

      if (agentId !== undefined) {
        for (const [root, cut] of out.rootCuts) {
          marks = readCut(marks, { kind: THREAD_KEY.CHAT, agentId, root }, cut);
        }

        for (const root of out.goneRoots) {
          marks = keyForgotten(marks, { kind: THREAD_KEY.CHAT, agentId, root });
        }
      }

      yield* placed(stood, { rows: [], gone: out.gone }, { marks });
      owed.delete(id);
    }),
  );
}

function refused(stood: Stood, key: ThreadKey): Effect.Effect<boolean> {
  return committed(
    stood,
    Effect.gen(function* () {
      counted(stood.generations, key, 1);
      const held = yield* readOnce(() => homeQuery(stood.collection, key));
      const gone = held.map((message) => message.id);

      yield* placed(stood, { rows: [], gone }, { marks: homeForgotten(stood.marks, key) });

      return false;
    }),
  );
}

function pageBefore(stood: Stood, key: ThreadKey): Effect.Effect<number | undefined> {
  const from = readDownTo(stood.marks, key);

  if (from !== undefined && from !== FROM_FIRST) return Effect.succeed(from);

  return Effect.map(
    readOnce(() => homeQuery(stood.collection, key)),
    (held) => lowestSeq(held.filter((message) => inThread(key, message))),
  );
}

const PAGE = { ...OLDER_PAGE, STALE: "stale" } as const;

type Page = OlderPage | typeof PAGE.STALE;

function pageLanded(
  stood: Stood,
  key: ThreadKey,
  answer: MessagesAnswer | LiveFailure,
  before: number,
  generation: number,
): Effect.Effect<Page> {
  const failed = (unread: FailureFacts) =>
    committed(
      stood,
      Effect.sync(
        (): Page => (countOf(stood.generations, key) === generation ? { unread } : PAGE.STALE),
      ),
    );

  if ("failure" in answer)
    return answer.gone === true
      ? Effect.as(refused(stood, key), PAGE.DONE)
      : failed(liveFailureFacts(answer));
  const rows = decodePage(answer);

  if (Option.isNone(rows)) return failed(brokenBy(ROW_UNDECODED));
  const answered = pooledOf(rows.value);

  return committed(
    stood,
    Effect.suspend((): Effect.Effect<Page> => {
      if (countOf(stood.generations, key) !== generation) return Effect.succeed(PAGE.STALE);
      owe(stood, key);
      const reached = [...stood.drawns].filter((drawn) => drawn.reaches(answered));

      return Effect.map(
        Effect.flatMap(pageLanding(stood, key, answered, before), (landing) =>
          laid(stood, landing, {
            asked: askedOf(rows.value),
            how: ASKED_HOW.PAGE,
            marks: marksRead(stood.marks, key, landing.read),
          }),
        ),
        () => {
          for (const drawn of reached) drawn.grow();

          return answered.length >= WHOLE_WINDOW || gapsOf(stood.marks, key).length > 0
            ? PAGE.MORE
            : PAGE.DONE;
        },
      );
    }),
  );
}

function sameThread(one: ThreadKey, other: ThreadKey): boolean {
  switch (one.kind) {
    case THREAD_KEY.ITEM:
      return other.kind === THREAD_KEY.ITEM && other.itemId === one.itemId;
    case THREAD_KEY.PINNED:
      return other.kind === THREAD_KEY.PINNED && other.agentId === one.agentId;
    case THREAD_KEY.CHAT:
      return (
        other.kind === THREAD_KEY.CHAT && other.agentId === one.agentId && other.root === one.root
      );
  }
}

function drawnWidening(
  stood: Stood,
  key: ThreadKey,
  window: ReturnType<typeof drawnQueries>["window"],
  first: number,
  grows: Queue.Queue<void>,
  at: DrawnAt,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.gen(function* () {
    let limit = first;

    const widened = (to: number) =>
      Effect.promise(async () => {
        if (to <= limit) return;
        limit = to;
        await window.utils.setWindow({ offset: 0, limit });
      });

    const threadRows = Effect.map(
      readOnce(() => homeQuery(stood.collection, key)),
      (held) => held.filter((row) => inThread(key, row)),
    );

    const regrown = Effect.suspend(() => {
      const from = at.floor;

      if (from === undefined) return Effect.void;

      return Effect.flatMap(threadRows, (rows) =>
        widened(rows.filter((row) => row.seq >= from).length + MESSAGES_PAGE),
      );
    });

    const lowered = (to: number) => {
      if (at.floor !== undefined && at.floor <= to) return false;
      at.floor = to;

      return true;
    };

    const revealed = Effect.gen(function* () {
      const drawnFrom = at.lowest;

      if (drawnFrom === undefined) return false;

      const from = readDownTo(stood.marks, key) ?? FROM_FIRST;

      const below = (yield* threadRows)
        .filter((row) => row.seq < drawnFrom && row.seq >= from)
        .toSorted((one, other) => other.seq - one.seq);

      const to = (below[MESSAGES_PAGE - 1] ?? below.at(-1))?.seq;

      if (to === undefined || !lowered(to)) return false;
      yield* regrown;

      return true;
    });

    const drawn: DrawnWindow = {
      key,
      reaches: (rows) => {
        const lowest = lowestSeq(rows.filter((row) => inThread(key, row)));

        return lowest !== undefined && lowered(lowest);
      },
      grow: () => void Queue.offerUnsafe(grows, undefined),
      revealed,
    };

    yield* Effect.acquireRelease(
      Effect.sync(() => stood.drawns.add(drawn)),
      () => Effect.sync(() => stood.drawns.delete(drawn)),
    );
    yield* Effect.forkScoped(Effect.forever(Effect.andThen(Queue.take(grows), regrown)));
    yield* Effect.forkScoped(Effect.andThen(Effect.sleep(0), widened(MESSAGES_DRAWN)));
  });
}

function olderPage(
  seal: MessagesPoolDependencies["seal"],
  stood: Stood,
  key: ThreadKey,
): Effect.Effect<Page> {
  return Effect.gen(function* () {
    const before = yield* pageBefore(stood, key);

    if (before === undefined) return PAGE.DONE;
    const generation = countOf(stood.generations, key);

    const answer = yield* seal({
      key,
      poll: false,
      after: undefined,
      sync: undefined,
      before: String(before),
    });

    return yield* pageLanded(stood, key, answer, before, generation);
  });
}

function oldestFirst(one: PooledMessage, other: PooledMessage): number {
  return one.seq - other.seq || one.createdAt - other.createdAt;
}

function rowsByRoot(
  held: readonly PooledMessage[],
  roots: ReadonlySet<string>,
): ReadonlyMap<string, readonly PooledMessage[]> {
  const byRoot = new Map<string, PooledMessage[]>();

  for (const message of held) {
    const root = threadOfRow(message);

    if (root === null || !roots.has(root)) continue;
    const rows = byRoot.get(root) ?? [];

    rows.push(message);
    byRoot.set(root, rows);
  }

  return byRoot;
}

function threadLaid(
  pending: StandingRows<PooledMessage>["pending"] | undefined,
  thread: ThreadRootRef,
  held: readonly PooledMessage[],
): ThreadMessages | undefined {
  const key: ThreadKey = { kind: THREAD_KEY.CHAT, agentId: thread.agentId, root: thread.rootId };
  const own = held.filter((row) => row.agentId === thread.agentId);
  const rows = unreplaced(pendingLaid(key, own, pending));
  const root = rows.find((row) => row.id === thread.rootMessageId);

  if (root === undefined) return undefined;

  return {
    root,
    replies: rows
      .filter((row) => row !== root && row.threadRoot === thread.rootId)
      .toSorted(oldestFirst),
  };
}

export interface ThreadRootRef {
  readonly agentId: string;
  readonly rootId: string;
  readonly rootMessageId: string;
  readonly shownIds?: readonly string[];
}

export interface ThreadsWanted {
  readonly ids: ReadonlySet<string>;
  readonly whole: ReadonlySet<string>;
}

const THREADS_PART = { IDS: "ids", WHOLE: "whole" } as const;

interface ThreadsPart {
  readonly field: (typeof THREADS_PART)[keyof typeof THREADS_PART];
  readonly values: readonly string[];
}

export interface ThreadsHeld {
  readonly messages: readonly PooledMessage[];
  readonly unheld: ReadonlySet<string>;
}

export interface ThreadMessages {
  readonly root: PooledMessage;
  readonly replies: readonly PooledMessage[];
}

interface HeardQuery extends ReadQuery {
  readonly subscribeChanges: (
    heard: () => void,
    options: { readonly includeInitialState: boolean },
  ) => { readonly unsubscribe: () => void };
}

export interface ThreadMessagesQuery extends HeardQuery {
  readonly isReady: () => boolean;
}

export function threadsWanted(
  threads: readonly ThreadRootRef[],
  whole: ReadonlySet<string>,
): ThreadsWanted {
  const ids = new Set<string>();
  const wholeRoots = new Set<string>();

  for (const thread of threads) {
    ids.add(thread.rootMessageId);

    if (thread.shownIds === undefined || whole.has(thread.rootMessageId)) {
      wholeRoots.add(thread.rootId);
      continue;
    }

    for (const id of thread.shownIds) ids.add(id);
  }

  return { ids, whole: wholeRoots };
}

function partQuery(
  collection: RowCollection<PooledMessage, string>,
  part: ThreadsPart,
): ThreadMessagesQuery {
  return createLiveQueryCollection({
    query: (q) =>
      q
        .from({ message: collection })
        .where(({ message }) =>
          part.field === THREADS_PART.IDS
            ? inArray(message.id, [...part.values])
            : inArray(message.threadRoot, [...part.values]),
        ),
    startSync: true,
    gcTime: 0,
  });
}

function partWarmed(
  collection: RowCollection<PooledMessage, string>,
  part: ThreadsPart,
  query: ThreadMessagesQuery,
): void {
  if (part.field === THREADS_PART.WHOLE) {
    for (const row of query.toArray) rowOf<PooledMessage, object>(row);

    return;
  }

  for (const id of part.values) {
    const row = collection.get(id);

    if (row !== undefined) rowOf<PooledMessage, object>(row);
  }
}

export function inputYielded(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export const QUERY_START = { PAINT: "paint", AFTER_INPUT: "after-input" } as const;

export type QueryStart = (typeof QUERY_START)[keyof typeof QUERY_START];

export interface ThreadMessagesParts extends ThreadMessagesQuery {
  readonly extended: (ids: ReadonlySet<string>) => Promise<void>;
}

export function threadMessagesQuery(
  collection: RowCollection<PooledMessage, string>,
  wanted: ThreadsWanted,
  start: QueryStart,
): ThreadMessagesParts {
  const painting = start === QUERY_START.PAINT;

  const idParts = (ids: ReadonlySet<string>): readonly ThreadsPart[] =>
    Arr.chunksOf(ids, painting ? ids.size : PART_IDS).map((values) => ({
      field: THREADS_PART.IDS,
      values,
    }));

  const parts: ThreadsPart[] = [
    ...idParts(wanted.ids),
    ...Arr.chunksOf(wanted.whole, painting ? wanted.whole.size : PART_WHOLE).map((values) => ({
      field: THREADS_PART.WHOLE,
      values,
    })),
  ];

  const made: ThreadMessagesQuery[] = [];
  const subscriptions: { readonly unsubscribe: () => void }[] = [];
  const heard = new Set<() => void>();
  let loading: Promise<void> | undefined;
  let stopped = false;
  let loaded = false;

  const isReady = () =>
    (loaded || (painting && made.length === parts.length)) &&
    made.every((query) => query.isReady());

  const partMade = async (part: ThreadsPart) => {
    const query = partQuery(collection, part);

    made.push(query);
    subscriptions.push(
      query.subscribeChanges(
        () => {
          if (isReady()) for (const listener of heard) listener();
        },
        { includeInitialState: false },
      ),
    );
    await query.preload();

    if (!painting) partWarmed(collection, part, query);
  };

  const load = async () => {
    await Promise.resolve();

    try {
      while (!stopped && !loaded) {
        if (!painting) await inputYielded();

        const part = parts[made.length];

        if (part === undefined) loaded = !stopped;
        else if (!stopped) await partMade(part);
      }
    } finally {
      loading = undefined;
    }
  };

  const preload = () => {
    loading ??= load();

    return loading;
  };

  return {
    get toArray() {
      return made.flatMap((query) => query.toArray);
    },
    isReady,
    preload,
    extended: (ids) => {
      parts.push(...idParts(ids));
      loaded = false;

      return preload();
    },
    cleanup: async () => {
      stopped = true;

      for (const subscription of subscriptions) subscription.unsubscribe();
      await Promise.all(made.map((query) => query.cleanup()));
    },
    subscribeChanges: (listener) => {
      heard.add(listener);

      return { unsubscribe: () => heard.delete(listener) };
    },
  };
}

function wholeHeld(rows: Iterable<object>, wanted: ThreadsWanted, held: PooledMessage[]): void {
  if (wanted.whole.size === 0) return;

  for (const row of rows) {
    const message = rowOf<PooledMessage, object>(row);

    if (
      message.threadRoot !== null &&
      wanted.whole.has(message.threadRoot) &&
      !wanted.ids.has(message.id)
    ) {
      held.push(message);
    }
  }
}

export function threadMessagesHeld(
  collection: RowCollection<PooledMessage, string>,
  wanted: ThreadsWanted,
  query: ThreadMessagesQuery | undefined,
): ThreadsHeld {
  const messages: PooledMessage[] = [];
  const unheld = new Set<string>();

  for (const id of wanted.ids) {
    const row = collection.get(id);

    if (row === undefined) unheld.add(id);
    else messages.push(rowOf<PooledMessage, object>(row));
  }

  wholeHeld(query === undefined ? collection.values() : query.toArray, wanted, messages);

  return { messages, unheld };
}

export function threadMessagesOf(
  held: readonly PooledMessage[],
  pending: StandingRows<PooledMessage>["pending"] | undefined,
  threads: readonly ThreadRootRef[],
): ReadonlyMap<string, ThreadMessages> {
  const byRoot = rowsByRoot(held, new Set(threads.map((thread) => thread.rootId)));

  return new Map(
    threads.flatMap((thread) => {
      const laid = threadLaid(pending, thread, byRoot.get(thread.rootId) ?? []);

      return laid === undefined ? [] : [[thread.rootMessageId, laid] as const];
    }),
  );
}

export function messagesPool(
  dependencies: MessagesPoolDependencies,
): Effect.Effect<MessagesPool, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { pool } = dependencies;
    const scope = yield* Effect.scope;
    const turns = yield* Semaphore.make(1);
    let stood: Stood | undefined;

    const standing = turns.withPermits(1)(
      Effect.gen(function* () {
        const collection = yield* pool.collection(MESSAGE);

        if (stood?.collection === collection) return stood;

        const rows = yield* Scope.provide(scope)(
          pool.stand(MESSAGE, {
            redraw: () => Effect.void,
            confirmation: () => undefined,
            kept: KEPT_MESSAGES,
            owns: true,
          }),
        );

        stood = {
          pool,
          collection,
          rows,
          marks: Option.getOrElse(decodeMarks(rows.stored), () => NO_MARKS),
          heard: new Set(),
          drawns: new Set(),
          landing: 0,
          commits: yield* Semaphore.make(1),
          generations: byHome(),
          owed: byHome(),
        };

        return stood;
      }),
    );

    const holds = byHome();
    const holdsHeard = new Set<() => void>();
    const heldHome = (key: ThreadKey) => () => countOf(holds, key) > 0;

    const holdsMoved = () => {
      for (const heard of holdsHeard) heard();
    };

    const spared = dependencies.spared ?? (() => Effect.succeed(NONE_SPARED));

    const cappedUnheld = (stood: Stood, key: ThreadKey) =>
      capped(stood, key, heldHome(key), spared);

    const holding = (key: ThreadKey) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          if (counted(holds, key, 1) === 1) holdsMoved();
        }),
        () => {
          if (counted(holds, key, -1) > 0) return Effect.void;
          holdsMoved();

          return Effect.flatMap(standing, (held) =>
            countOf(held.owed, key) > 0 ? cappedUnheld(held, key) : Effect.void,
          );
        },
      );

    const attempt = (
      key: ThreadKey,
      answered: (landing?: Landing) => Effect.Effect<unknown> = () => Effect.void,
      heard: (rows: MessagesRows, said: SyncStanding | undefined) => void = () => undefined,
    ) =>
      Effect.scoped(
        Effect.gen(function* () {
          const held = yield* standing;

          let gone = false;

          const sealed = (poll: boolean, after: string | undefined, sync: string) =>
            Effect.tap(dependencies.seal({ key, poll, after, sync, before: undefined }), (answer) =>
              Effect.sync(() => {
                gone = "failure" in answer && answer.gone === true;
              }),
            );

          const first: FirstRead<MessagesAnswer> | LiveFailure = yield* firstRead(
            sealed(false, undefined, cursorOf(held.marks, key) ?? ""),
          );

          if ("failure" in first) {
            const signedOut = first.failure === LIVE_SIGNED_OUT.failure;

            if (gone) yield* refused(held, key);

            if (gone || signedOut) yield* answered();

            return !gone && !signedOut;
          }

          return yield* followTakingRows(
            { poll: (after, _cursor, sync) => sealed(true, after, sync ?? "") },
            first,
            MESSAGES_READ.rows,
            (rows, said) =>
              Effect.gen(function* () {
                heard(rows, said);
                yield* answered(yield* landed(held, key, rows, said));
                yield* cappedUnheld(held, key);
              }),
          ).pipe(
            Effect.as(true),
            Effect.catch((broken) =>
              broken.reason !== LIVE_GONE
                ? Effect.succeed(true)
                : gone
                  ? refused(held, key)
                  : Effect.succeed(false),
            ),
          );
        }),
      );

    const follow = (key: ThreadKey) => restarting(attempt(key));

    const olderOf = (key: ThreadKey): Effect.Effect<OlderPage> =>
      Effect.gen(function* () {
        const held = yield* standing;
        let page: Page = PAGE.STALE;

        while (page === PAGE.STALE) page = yield* olderPage(dependencies.seal, held, key);

        yield* cappedUnheld(held, key);

        return page;
      });

    const revealedOf = (key: ThreadKey) =>
      Effect.flatMap(standing, (held) => {
        if (gapsOf(held.marks, key).length > 0) return Effect.succeed(false);
        const drawns = [...held.drawns].filter((drawn) => sameThread(drawn.key, key));

        return Effect.map(
          Effect.forEach(drawns, (drawn) => drawn.revealed),
          (each) => each.includes(true),
        );
      });

    const olderShown = (key: ThreadKey): Effect.Effect<OlderPage> =>
      Effect.flatMap(revealedOf(key), (revealed) =>
        revealed ? Effect.succeed(PAGE.MORE) : olderOf(key),
      );

    const older: MessagesPool["older"] = (index, value) => {
      if (index === POOL_INDEX.PINNED) return Effect.succeed(PAGE.DONE);

      return Effect.scoped(
        Effect.gen(function* () {
          const collection = yield* pool.collection(MESSAGE);
          const missed = yield* Deferred.make<void>();

          const key = yield* Effect.raceFirst(
            Effect.map(
              threadOf(collection, index, value, () => Deferred.doneUnsafe(missed, Effect.void)),
              Option.some,
            ),
            Effect.as(Deferred.await(missed), Option.none<WindowKey>()),
          );

          return Option.isNone(key) ? PAGE.DONE : yield* olderShown(key.value);
        }),
      );
    };

    const drawnAt = (
      collection: RowCollection<PooledMessage, string>,
      key: WindowKey,
      answered: DrawnRows,
      shows: number | undefined,
      askedBy?: string,
    ) =>
      Effect.gen(function* () {
        const held = yield* standing;
        const drawing = yield* Effect.scope;
        yield* holding(key);
        const first = firstDrawn(shows);

        const { window, queries: drawnRows } = yield* Effect.acquireRelease(
          Effect.sync(() => drawnQueries(collection, key, first)),
          (made) => Effect.promise(() => Promise.all(made.queries.map((query) => query.cleanup()))),
        );

        const asks =
          askedBy !== undefined
            ? yield* Effect.acquireRelease(
                Effect.sync(() => askedRowsQuery(collection, askedBy)),
                (made) => Effect.promise(() => made.cleanup()),
              )
            : undefined;

        const queries = asks === undefined ? drawnRows : [...drawnRows, asks];

        const moved = yield* Deferred.make<void>();
        const prefetches = yield* Queue.sliding<void>(1);
        const grows = yield* Queue.sliding<void>(1);
        const at: DrawnAt = { floor: undefined, lowest: undefined };
        let prefetched: number | undefined;
        let read = false;
        let missed = false;
        let laid: LaidWindow | undefined;
        let queried = true;
        let painted = key.kind === THREAD_KEY.CHAT;
        let accepted = false;
        let ahead: readonly AnsweredRows[] = [];
        let landing: Landing | undefined;
        let landedAhead: Landing | undefined;
        let drewPainted = painted;

        const draw = () => {
          if (!read) return;
          missed = false;
          const standing = pool.standing(MESSAGE);

          if (standing?.collection !== collection) {
            Deferred.doneUnsafe(moved, Effect.void);

            return;
          }

          const gap = newestGap(gapsOf(held.marks, key));

          const above = Math.max(
            readDownTo(held.marks, key) ?? Number.NEGATIVE_INFINITY,
            at.floor ?? Number.NEGATIVE_INFINITY,
          );

          const was = laid;

          const stepped =
            queried || asks !== undefined || was === undefined
              ? undefined
              : windowMoved(key, was, standing.pending, above);

          laid = stepped ?? windowLaid(key, queriedRows(drawnRows), standing.pending, above);
          queried = false;
          at.lowest = laid.shownLowest;

          if (painted) {
            const loading = queries.some((query) => query.isLoadingSubset);

            const shows =
              landing !== undefined &&
              laid.shown.length > 0 &&
              landingShown(key, laid.byId, landing, first) &&
              (asks === undefined ||
                askedBy === undefined ||
                askedShown(askedBy, queriedRows([asks]), landing));

            if (shows || (accepted && !loading)) painted = false;
          }

          const over = painted && ahead.length > 0 ? ahead : undefined;

          const shown =
            over === undefined
              ? laid.shown
              : drawnAhead(held, key, laid.byId, standing.pending, over, at.floor);

          if (over !== undefined && shown.length === 0) return;

          if (gap !== undefined && gap.above !== prefetched) {
            prefetched = gap.above;
            Queue.offerUnsafe(prefetches, undefined);
          }

          if (
            laid.shown === was?.shown &&
            asks === undefined &&
            over === undefined &&
            painted === drewPainted
          )
            return;
          drewPainted = painted;

          answered(
            asks === undefined
              ? shown
              : [
                  ...shown,
                  ...askedIn(
                    shown,
                    asks.toArray.map((row) => rowOf<PooledMessage, object>(row)),
                  ),
                ],
            painted,
          );

          if (stepped === undefined) Queue.offerUnsafe(grows, undefined);
        };

        const lay = () => {
          if (held.landing > 0) missed = true;
          else draw();
        };

        const acceptedOnce = (waited: readonly AnsweredRows[]) =>
          Effect.gen(function* () {
            yield* held.rows.accepted;

            if (!painted || ahead !== waited) return;
            accepted = true;
            lay();
          });

        const confirmed = (answer?: Landing) =>
          Effect.gen(function* () {
            if (painted && answer !== undefined) landedAhead = landedAfter(landedAhead, answer);
            landing = answer === undefined ? undefined : landedAhead;
            lay();

            if (painted) yield* Effect.forkIn(acceptedOnce(ahead), drawing);
          });

        const heardAhead = (rows: MessagesRows, said: SyncStanding | undefined) => {
          if (!painted) return;
          landing = undefined;
          accepted = false;
          ahead = [...ahead, answeredRows(key, rows, said)];
          draw();
        };

        yield* Effect.forkScoped(restarting(attempt(key, confirmed, heardAhead)));

        yield* Effect.forkScoped(
          Effect.forever(Effect.andThen(Queue.take(prefetches), olderOf(key))),
        );
        yield* Effect.acquireRelease(
          Effect.sync(() =>
            queries.map((query) =>
              query.subscribeChanges(
                () => {
                  queried = true;
                  lay();
                },
                { includeInitialState: false },
              ),
            ),
          ),
          (subscriptions) =>
            Effect.sync(() => {
              for (const subscription of subscriptions) subscription.unsubscribe();
            }),
        );
        yield* Effect.acquireRelease(
          Effect.sync(() => queries.map((query) => query.on("loadingSubset:change", lay))),
          (stops) =>
            Effect.sync(() => {
              for (const stop of stops) stop();
            }),
        );
        yield* Effect.acquireRelease(
          Effect.sync(() => pool.watch(lay)),
          (stop) => Effect.sync(stop),
        );

        const heard = (moved: boolean) => {
          if (!moved || missed) lay();
        };

        yield* Effect.acquireRelease(
          Effect.sync(() => held.heard.add(heard)),
          () => Effect.sync(() => held.heard.delete(heard)),
        );
        yield* Effect.promise(() => Promise.all(queries.map((query) => query.preload())));
        read = true;

        if (ahead.length === 0) lay();
        else draw();
        yield* drawnWidening(held, key, window, first, grows, at);
        yield* Deferred.await(moved);
      });

    const pinnedFollowed = (key: PinnedKey, first: Deferred.Deferred<void, PinnedUnanswered>) =>
      restarting(
        Effect.ensuring(
          attempt(key, () => Deferred.succeed(first, undefined)),
          Deferred.fail(first, new PinnedUnanswered({ agentId: key.agentId })),
        ),
      );

    const heardBy = (held: Stood, queries: readonly HeardQuery[], lay: () => void) =>
      Effect.gen(function* () {
        for (const query of queries) {
          yield* Effect.acquireRelease(
            Effect.sync(() => query.subscribeChanges(lay, { includeInitialState: false })),
            (subscription) => Effect.sync(() => subscription.unsubscribe()),
          );
        }

        yield* Effect.acquireRelease(
          Effect.sync(() => pool.watch(lay)),
          (stop) => Effect.sync(stop),
        );
        yield* Effect.acquireRelease(
          Effect.sync(() => held.heard.add(lay)),
          () => Effect.sync(() => held.heard.delete(lay)),
        );
        yield* Effect.promise(() => Promise.all(queries.map((query) => query.preload())));
      });

    const drawnPinned = (
      collection: RowCollection<PooledMessage, string>,
      key: PinnedKey,
      answered: (rows: readonly PooledMessage[]) => void,
    ) =>
      Effect.gen(function* () {
        const held = yield* standing;
        yield* holding(key);
        const first = yield* Deferred.make<void, PinnedUnanswered>();
        const moved = yield* Deferred.make<void>();
        let whole = cursorOf(held.marks, key) !== undefined;
        let drew = false;
        let read = false;

        const query = yield* Effect.acquireRelease(
          Effect.sync(() => homeQuery(collection, key)),
          (made) => Effect.promise(() => made.cleanup()),
        );

        const lay = () => {
          if (!read || held.landing > 0) return;
          const standing = pool.standing(MESSAGE);

          if (standing?.collection !== collection) {
            Deferred.doneUnsafe(moved, Effect.void);

            return;
          }

          const kept = query.toArray.map((row) => rowOf<PooledMessage, object>(row));
          const rows = pinnedLaid(key, kept, standing.pending);

          if (rows.length === 0 && !whole && !drew) return;
          drew = true;
          answered(rows);
        };

        yield* heardBy(held, [query], lay);
        read = true;
        lay();

        yield* Effect.forkScoped(pinnedFollowed(key, first));

        if (!whole) {
          yield* Effect.catch(Deferred.await(first), (unanswered) =>
            drew ? Effect.void : Effect.die(unanswered),
          );
          whole = true;
          lay();
        }

        yield* Deferred.await(moved);
      });

    const drawn: MessagesPool["drawn"] = (index, value, answered, shows) =>
      Effect.scoped(
        Effect.gen(function* () {
          const collection = yield* pool.collection(MESSAGE);

          if (index === POOL_INDEX.PINNED) {
            const pinned = { kind: THREAD_KEY.PINNED, agentId: value } as const;

            return yield* drawnPinned(collection, pinned, answered);
          }

          const key = yield* threadOf(collection, index, value, () => answered([]));

          return yield* drawnAt(collection, key, answered, shows);
        }),
      );

    const drawnThread: MessagesPool["drawnThread"] = ({ agentId, root }, answered) =>
      Effect.scoped(
        Effect.flatMap(pool.collection(MESSAGE), (collection) =>
          drawnAt(
            collection,
            { kind: THREAD_KEY.CHAT, agentId, root },
            answered,
            undefined,
            agentId,
          ),
        ),
      );

    const now: MessagesPool["now"] = (chat, shows) =>
      Effect.gen(function* () {
        const held = yield* standing;

        if (held.landing > 0) return undefined;
        const key: ThreadKey = { kind: THREAD_KEY.CHAT, ...chat };
        const byId = new Map<string, PooledMessage>();

        for (const window of windowsNow(chat, firstDrawn(shows))) {
          const rows = yield* rowsNow(pool, MESSAGE, window);

          if (rows === undefined) return undefined;

          for (const row of rows) byId.set(row.id, row);
        }

        const pending = pool.standing(MESSAGE)?.pending;

        if (pending === undefined) return undefined;
        const from = readDownTo(held.marks, key) ?? Number.NEGATIVE_INFINITY;

        return windowLaid(key, byId, pending, from).shown;
      });

    const drawnReplies: MessagesPool["drawnReplies"] = (agentId, answered) =>
      Effect.scoped(
        Effect.gen(function* () {
          const collection = yield* pool.collection(MESSAGE);
          const held = yield* standing;
          const moved = yield* Deferred.make<void>();
          let read = false;

          const queries = yield* Effect.acquireRelease(
            Effect.sync(() => [
              drawnQueries(collection, { kind: THREAD_KEY.CHAT, agentId }, MESSAGES_PAGE).window,
              repliesQuery(collection, agentId),
            ]),
            (made) => Effect.promise(() => Promise.all(made.map((query) => query.cleanup()))),
          );

          const lay = () => {
            if (!read || held.landing > 0) return;
            const standing = pool.standing(MESSAGE);

            if (standing?.collection !== collection) {
              Deferred.doneUnsafe(moved, Effect.void);

              return;
            }

            const rows = [...queriedRows(queries).values()];

            answered(repliedThreads(held.marks, agentId, rows, standing.pending));
          };

          yield* heardBy(held, queries, lay);
          read = true;
          lay();
          yield* Deferred.await(moved);
        }),
      );

    const olderThread: MessagesPool["olderThread"] = ({ agentId, root }) =>
      olderShown({ kind: THREAD_KEY.CHAT, agentId, root });

    const lay: MessagesPool["lay"] = (answer) =>
      Effect.flatMap(standing, (held) =>
        committed(
          held,
          Effect.flatMap(laidRows(held, answer), (rows) =>
            Effect.asVoid(laid(held, { rows, gone: answer.goneMessages }, { at: answer.at })),
          ),
        ),
      );

    const dropLocals: MessagesPool["dropLocals"] = (ids) =>
      Effect.flatMap(standing, (held) =>
        committed(
          held,
          Effect.gen(function* () {
            const rows = yield* readOnce(() => idsQuery(held.collection, ids));

            const gone = rows.flatMap((message) =>
              local(message) && (message.itemId === null || !holds.items.has(message.itemId))
                ? [message.id]
                : [],
            );

            if (gone.length > 0) yield* placed(held, { rows: [], gone });
          }),
        ),
      );

    const forget = Effect.flatMap(standing, (held) =>
      committed(
        held,
        Effect.gen(function* () {
          const gone = (yield* readOnce(() => everyQuery(held.collection))).map(({ id }) => id);

          yield* placed(held, { rows: [], gone }, { marks: NO_MARKS });
        }),
      ),
    );

    return {
      follow,
      drawn,
      drawnThread,
      now,
      drawnReplies,
      older,
      olderThread,
      lay,
      stood: Effect.asVoid(standing),
      forget,
      dropLocals,
      heldMoved: (heard) => {
        holdsHeard.add(heard);

        return () => {
          holdsHeard.delete(heard);
        };
      },
    };
  });
}
