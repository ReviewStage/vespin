import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import {
  MESSAGES_PAGE,
  MESSAGES_PINNED,
  MESSAGES_READ,
  type MessageRow,
  THREAD_KEY,
} from "@repo/features/messages-live";
import {
  type EntityPool,
  ephemeral,
  type HeldRows,
  NOT_KEPT,
  type RowCollection,
  type RowKind,
  rowOf,
} from "@repo/sync";
import { and, createLiveQueryCollection, eq, isNull, not, or, type Ref } from "@tanstack/db";
import { Deferred, Effect, Option, Queue, Schema, Scope, Semaphore } from "effect";
import {
  type FirstRead,
  firstRead,
  followTakingRows,
  LIVE_GONE,
  type LiveFailure,
  restarting,
  type SealedRead,
  type SyncStanding,
  syncIdOf,
} from "./live-follow.js";
import { cappedOut, MESSAGE_HOME, type MessageHome } from "./message-caps.js";
import {
  cursorMoved,
  cursorOf,
  decodeMarks,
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
  type ThreadKey,
} from "./message-marks.js";
import { type HeldPins, PIN, pinsLanded } from "./message-pins.js";
import { POOL_INDEX, type POOL_KIND, type PoolKindIndex } from "./pool-rows.js";
import { SWITCHED_STORED } from "./sync-switches.js";

const MESSAGES_DRAWN = 500;

type MessagesRows = typeof MESSAGES_READ.rows.Type;

type MessagesPart = keyof typeof MESSAGES_READ.parts & string;

type MessageFile = MessagesRows["files"][number];

export type PooledMessage = MessageRow & { readonly files: readonly MessageFile[] };

export const MESSAGE: RowKind<PooledMessage, never> = {
  key: (message) => message.id,
  stored: SWITCHED_STORED.MESSAGE,
  indexed: [(message) => message.agentId, (message) => message.itemId, (message) => message.seq],
  drawn: () => undefined,
};

const KEPT_MESSAGES = { name: "messages", kind: SWITCHED_STORED.MESSAGE.name } as const;

export type MessagesAnswer = SealedRead<MessagesPart>;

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
  readonly on: () => boolean;
}

type MessagesIndex = PoolKindIndex<typeof POOL_KIND.MESSAGE>;

export interface MessagesPool {
  readonly follow: (key: ThreadKey) => Effect.Effect<void>;
  readonly drawn: (
    index: MessagesIndex,
    value: string,
    answered: (rows: readonly PooledMessage[]) => void,
  ) => Effect.Effect<void>;
  readonly older: (index: MessagesIndex, value: string) => Effect.Effect<boolean>;
  readonly forget: Effect.Effect<void>;
}

interface Stood {
  readonly collection: RowCollection<PooledMessage, string>;
  readonly rows: HeldRows<PooledMessage>;
  readonly pins: HeldPins;
  marks: MessageMarks;
  readonly heard: Set<(moved: boolean) => void>;
  landing: number;
}

function inThread(key: ThreadKey, row: MessageRow): boolean {
  switch (key.kind) {
    case THREAD_KEY.ITEM:
      return row.itemId === key.itemId;
    case THREAD_KEY.PINNED:
      return row.agentId === key.agentId && row.pinnedAt !== null;
    case THREAD_KEY.CHAT:
      if (row.agentId !== key.agentId) return false;

      return key.root === undefined
        ? row.threadRoot === null || row.broadcast
        : row.chatId === key.root || row.threadRoot === key.root;
  }
}

type MessageRefs = Ref<PooledMessage>;

function chosenBy(key: ThreadKey, message: MessageRefs) {
  switch (key.kind) {
    case THREAD_KEY.ITEM:
      return eq(message.itemId, key.itemId);
    case THREAD_KEY.PINNED:
      return and(eq(message.agentId, key.agentId), not(isNull(message.pinnedAt)));
    case THREAD_KEY.CHAT:
      return key.root === undefined
        ? and(
            eq(message.agentId, key.agentId),
            or(isNull(message.threadRoot), eq(message.broadcast, true)),
          )
        : and(
            eq(message.agentId, key.agentId),
            or(eq(message.chatId, key.root), eq(message.threadRoot, key.root)),
          );
  }
}

function drawnQuery(collection: RowCollection<PooledMessage, string>, key: ThreadKey) {
  return createLiveQueryCollection({
    query: (q) =>
      q
        .from({ message: collection })
        .where(({ message }) => chosenBy(key, message))
        .orderBy(
          ({ message }) => (key.kind === THREAD_KEY.PINNED ? message.pinnedAt : message.seq),
          "desc",
        )
        .limit(MESSAGES_DRAWN),
    startSync: true,
    gcTime: 0,
  });
}

function rootFound(
  collection: RowCollection<PooledMessage, string>,
  messageId: string,
  missing: () => void,
): Effect.Effect<ThreadKey> {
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

      const found = yield* Deferred.make<ThreadKey>();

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
  index: MessagesIndex,
  value: string,
  missing: () => void,
): Effect.Effect<ThreadKey> {
  switch (index) {
    case POOL_INDEX.ITEM:
      return Effect.succeed({ kind: THREAD_KEY.ITEM, itemId: value });
    case POOL_INDEX.CHAT:
      return Effect.succeed({ kind: THREAD_KEY.CHAT, agentId: value });
    case POOL_INDEX.PINNED:
      return Effect.succeed({ kind: THREAD_KEY.PINNED, agentId: value });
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

function windowOf(key: ThreadKey): number {
  return key.kind === THREAD_KEY.PINNED ? MESSAGES_PINNED : MESSAGES_PAGE + 1;
}

function floorOf(key: ThreadKey, answered: readonly PooledMessage[]): number {
  const window = windowOf(key);

  if (answered.length < window) return Number.NEGATIVE_INFINITY;
  const newest = answered.map((message) => message.seq).toSorted((one, other) => other - one);

  return newest[window - 1] ?? Number.NEGATIVE_INFINITY;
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

function everyQuery(collection: RowCollection<PooledMessage, string>) {
  return createLiveQueryCollection({
    query: (q) => q.from({ message: collection }),
    startSync: true,
    gcTime: 0,
  });
}

function readOnce(
  make: () => ReturnType<typeof homeQuery> | ReturnType<typeof everyQuery>,
): Effect.Effect<readonly PooledMessage[]> {
  return Effect.scoped(
    Effect.gen(function* () {
      const query = yield* Effect.acquireRelease(Effect.sync(make), (made) =>
        Effect.promise(() => made.cleanup()),
      );

      yield* Effect.promise(() => query.preload());

      return query.toArray.map((row) => rowOf<PooledMessage, object>(row));
    }),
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

interface Landing {
  readonly rows: readonly PooledMessage[];
  readonly gone: readonly string[];
  readonly gaps?: readonly MessageGap[];
}

function highestSeq(rows: readonly MessageRow[]): number | undefined {
  return rows.reduce<number | undefined>(
    (highest, row) => (highest === undefined || row.seq > highest ? row.seq : highest),
    undefined,
  );
}

function lowestSeq(rows: readonly MessageRow[]): number | undefined {
  return rows.reduce<number | undefined>(
    (lowest, row) => (lowest === undefined || row.seq < lowest ? row.seq : lowest),
    undefined,
  );
}

function wholeGaps(
  stood: Stood,
  key: ThreadKey,
  answered: readonly PooledMessage[],
  kept: readonly PooledMessage[],
  floor: number,
): readonly MessageGap[] {
  if (answered.length < windowOf(key)) return [];
  const covered = gapsCovered(gapsOf(stood.marks, key), floor, Number.POSITIVE_INFINITY);
  const keptIds = new Set(kept.map((message) => message.id));
  const carried = new Set(answered.map((message) => message.id));

  const overlaps = answered.some((message) => message.seq >= floor && keptIds.has(message.id));

  const below = highestSeq([
    ...kept.filter((message) => message.seq < floor && !carried.has(message.id)),
    ...answered.filter((message) => message.seq < floor),
  ]);

  return overlaps || below === undefined ? covered : gapAdded(covered, { below, above: floor });
}

function wholeLanding(
  stood: Stood,
  key: ThreadKey,
  answered: readonly PooledMessage[],
): Effect.Effect<Landing> {
  return Effect.map(
    readOnce(() => homeQuery(stood.collection, key)),
    (held) => {
      const floor = floorOf(key, answered);
      const carried = new Set(answered.map((message) => message.id));
      const kept = held.filter((message) => inThread(key, message));

      const left = kept.filter((message) => message.seq >= floor && !carried.has(message.id));

      if (key.kind === THREAD_KEY.PINNED) {
        const unpinned = left.map((message) => ({
          ...message,
          pinnedAt: null,
          pinnedByName: null,
        }));

        return { rows: [...answered, ...unpinned], gone: [] };
      }

      return {
        rows: answered,
        gone: left.map((message) => message.id),
        gaps: wholeGaps(stood, key, answered, kept, floor),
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
      const floor = floorOf(key, answered);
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
        gone: gone.map((message) => message.id),
        gaps: gapsCovered(gapsOf(stood.marks, key), floor, before - 1),
      };
    },
  );
}

function deltaLanding(
  stood: Stood,
  key: ThreadKey,
  answered: readonly PooledMessage[],
  files: readonly MessageFile[],
  gone: readonly string[],
): Effect.Effect<Landing> {
  const carried = new Set(answered.map((message) => message.id));

  const loose = filesByMessage(
    files.filter((file) => file.messageId === null || !carried.has(file.messageId)),
  );

  const goneSet = new Set(gone);

  if (loose.size === 0 && gone.length === 0) return Effect.succeed({ rows: answered, gone });

  return Effect.map(
    readOnce(() => homeQuery(stood.collection, key)),
    (held) => ({
      rows: [
        ...answered,
        ...filesMoved(
          held.filter((message) => !carried.has(message.id) && !goneSet.has(message.id)),
          loose,
          goneSet,
        ),
      ],
      gone,
    }),
  );
}

function pooledOf(rows: MessagesRows): readonly PooledMessage[] {
  const filesOf = filesByMessage(rows.files);

  return rows.messages.map(
    (message): PooledMessage => ({
      ...message,
      files: filesInOrder(filesOf.get(message.id) ?? []),
    }),
  );
}

const decodePage = (answer: MessagesAnswer) =>
  Schema.decodeUnknownOption(MESSAGES_READ.rows)({
    messages: answer.queries.messages.rows,
    files: answer.queries.files.rows,
  });

function aboveGap(
  key: ThreadKey,
  rows: readonly PooledMessage[],
  gap: MessageGap,
): readonly PooledMessage[] {
  const lowest = lowestSeq(rows);

  return rows.filter(
    (message) =>
      message.seq >= gap.above ||
      (key.kind === THREAD_KEY.ITEM && message.seq === lowest) ||
      (key.kind === THREAD_KEY.CHAT && key.root !== undefined && message.chatId === key.root),
  );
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

function laid(
  stood: Stood,
  key: ThreadKey,
  landing: Landing,
  standing: SyncStanding | undefined,
  whole: boolean,
): Effect.Effect<void> {
  return whileLanding(
    stood,
    Effect.gen(function* () {
      const next = standing?.next;

      if (next !== undefined && next !== "") stood.marks = cursorMoved(stood.marks, key, next);

      if (landing.gaps !== undefined) stood.marks = gapsMoved(stood.marks, key, landing.gaps);
      const at = syncIdOf(standing);

      yield* pinsLanded(stood.pins, {
        agentId: key.kind === THREAD_KEY.ITEM ? undefined : key.agentId,
        rows: landing.rows,
        gone: landing.gone,
        whole: whole && key.kind === THREAD_KEY.PINNED,
      });
      yield* stood.rows.answer(landing.rows, {
        gone: landing.gone,
        ...(at === undefined ? undefined : { at }),
        cursor: stood.marks,
      });
    }),
    landing.rows.length > 0 || landing.gone.length > 0,
  );
}

function landed(
  stood: Stood,
  key: ThreadKey,
  rows: MessagesRows,
  standing: SyncStanding | undefined,
): Effect.Effect<void> {
  return Effect.gen(function* () {
    const answered = pooledOf(rows);
    const whole = standing?.past === undefined;

    const landing = whole
      ? yield* wholeLanding(stood, key, answered)
      : yield* deltaLanding(stood, key, answered, rows.files, standing.gone);

    yield* laid(stood, key, landing, standing, whole);
  });
}

function homeOf(key: ThreadKey): MessageHome {
  return key.kind === THREAD_KEY.ITEM
    ? { kind: MESSAGE_HOME.ITEM, itemId: key.itemId }
    : { kind: MESSAGE_HOME.AGENT, agentId: key.agentId };
}

function gapsCut(
  marks: MessageMarks,
  key: ThreadKey,
  left: readonly MessageRow[],
  cut: number | undefined,
): MessageMarks {
  if (cut === undefined) return marks;
  const kept = gapsOf(marks, key).filter((gap) => gap.above > cut);

  const below = highestSeq(left.filter((message) => inThread(key, message) && message.seq < cut));

  return gapsMoved(marks, key, below === undefined ? kept : gapAdded(kept, { below, above: cut }));
}

function capped(stood: Stood, key: ThreadKey): Effect.Effect<void> {
  return Effect.gen(function* () {
    const home = homeOf(key);
    const held = yield* readOnce(() => homeQuery(stood.collection, key));
    const out = cappedOut(home, held);

    if (out.gone.length === 0) return;
    const goneIds = new Set(out.gone);
    const left = held.filter((message) => !goneIds.has(message.id));
    const agentId = key.kind === THREAD_KEY.ITEM ? undefined : key.agentId;
    const top: ThreadKey = agentId === undefined ? key : { kind: THREAD_KEY.CHAT, agentId };
    let marks = gapsCut(stood.marks, top, left, out.cut);

    if (agentId !== undefined) {
      for (const [root, cut] of out.rootCuts) {
        marks = gapsCut(marks, { kind: THREAD_KEY.CHAT, agentId, root }, left, cut);
      }

      for (const root of out.goneRoots) {
        marks = keyForgotten(marks, { kind: THREAD_KEY.CHAT, agentId, root });
      }
    }

    yield* whileLanding(
      stood,
      Effect.suspend(() => {
        stood.marks = marks;

        return stood.rows.answer([], { gone: out.gone, cursor: stood.marks });
      }),
      true,
    );
  });
}

function refused(stood: Stood, key: ThreadKey): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    const held = yield* readOnce(() => homeQuery(stood.collection, key));
    const gone = held.map((message) => message.id);

    yield* whileLanding(
      stood,
      Effect.gen(function* () {
        stood.marks = homeForgotten(stood.marks, key);

        yield* pinsLanded(stood.pins, {
          agentId: key.kind === THREAD_KEY.ITEM ? undefined : key.agentId,
          rows: [],
          gone,
          whole: false,
        });
        yield* stood.rows.answer([], { gone, cursor: stood.marks });
      }),
      gone.length > 0,
    );

    return false;
  });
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
        const pinned = yield* pool.collection(PIN);

        if (stood?.collection === collection && stood.pins.collection === pinned) return stood;

        const rows = yield* Scope.provide(scope)(
          pool.stand(MESSAGE, {
            redraw: () => Effect.void,
            confirmation: () => undefined,
            kept: KEPT_MESSAGES,
            owns: true,
          }),
        );

        const pins = yield* Scope.provide(scope)(
          pool.stand(PIN, {
            redraw: () => Effect.void,
            confirmation: () => undefined,
            kept: ephemeral(NOT_KEPT.POOL),
            owns: true,
          }),
        );

        stood = {
          collection,
          rows,
          pins: { collection: pinned, rows: pins, turns: yield* Semaphore.make(1) },
          marks: Option.getOrElse(decodeMarks(rows.stored), () => NO_MARKS),
          heard: new Set(),
          landing: 0,
        };

        return stood;
      }),
    );

    const holds = { items: new Map<string, number>(), agents: new Map<string, number>() };

    const holdsOf = (home: MessageHome) =>
      home.kind === MESSAGE_HOME.ITEM
        ? { counts: holds.items, id: home.itemId }
        : { counts: holds.agents, id: home.agentId };

    const heldHome = (key: ThreadKey) => {
      const { counts, id } = holdsOf(homeOf(key));

      return (counts.get(id) ?? 0) > 0;
    };

    const cappedUnheld = (stood: Stood, key: ThreadKey) =>
      heldHome(key) ? Effect.void : capped(stood, key);

    const holding = (key: ThreadKey) =>
      Effect.acquireRelease(
        Effect.sync(() => {
          const { counts, id } = holdsOf(homeOf(key));
          counts.set(id, (counts.get(id) ?? 0) + 1);
        }),
        () =>
          Effect.gen(function* () {
            const { counts, id } = holdsOf(homeOf(key));
            const left = (counts.get(id) ?? 1) - 1;

            if (left > 0) {
              counts.set(id, left);

              return;
            }

            counts.delete(id);
            yield* capped(yield* standing, key);
          }),
      );

    const attempt = (key: ThreadKey) =>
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
            if (gone) return yield* refused(held, key);

            return first.failure !== LIVE_SIGNED_OUT.failure;
          }

          return yield* followTakingRows(
            { poll: (after, _cursor, sync) => sealed(true, after, sync ?? "") },
            first,
            MESSAGES_READ.rows,
            (rows, said) => Effect.andThen(landed(held, key, rows, said), cappedUnheld(held, key)),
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

    const olderOf = (key: ThreadKey): Effect.Effect<boolean> =>
      Effect.gen(function* () {
        if (!dependencies.on() || key.kind === THREAD_KEY.PINNED) return false;
        const held = yield* standing;
        const gap = newestGap(gapsOf(held.marks, key));

        const kept = (yield* readOnce(() => homeQuery(held.collection, key))).filter((message) =>
          inThread(key, message),
        );

        const before = gap?.above ?? lowestSeq(kept);

        if (before === undefined) return false;

        const answer = yield* dependencies.seal({
          key,
          poll: false,
          after: undefined,
          sync: undefined,
          before: String(before),
        });

        if ("failure" in answer) return false;
        const rows = decodePage(answer);

        if (Option.isNone(rows)) return false;
        const answered = pooledOf(rows.value);
        const landing = yield* pageLanding(held, key, answered, before);
        yield* laid(held, key, landing, undefined, false);

        return answered.length >= windowOf(key) || gapsOf(held.marks, key).length > 0;
      });

    const older: MessagesPool["older"] = (index, value) =>
      Effect.scoped(
        Effect.gen(function* () {
          const collection = yield* pool.collection(MESSAGE);
          const missed = yield* Deferred.make<void>();

          const key = yield* Effect.raceFirst(
            Effect.map(
              threadOf(collection, index, value, () => Deferred.doneUnsafe(missed, Effect.void)),
              Option.some,
            ),
            Effect.as(Deferred.await(missed), Option.none<ThreadKey>()),
          );

          return Option.isNone(key) ? false : yield* olderOf(key.value);
        }),
      );

    const drawn: MessagesPool["drawn"] = (index, value, answered) =>
      Effect.scoped(
        Effect.gen(function* () {
          const collection = yield* pool.collection(MESSAGE);
          const key = yield* threadOf(collection, index, value, () => answered([]));
          const held = yield* standing;
          yield* holding(key);

          if (dependencies.on()) yield* Effect.forkScoped(follow(key));

          const query = yield* Effect.acquireRelease(
            Effect.sync(() => drawnQuery(collection, key)),
            (made) => Effect.promise(() => made.cleanup()),
          );

          const moved = yield* Deferred.make<void>();
          const prefetches = yield* Queue.sliding<void>(1);
          let prefetched: number | undefined;
          let read = false;
          let missed = false;

          const lay = () => {
            if (!read) return;

            if (held.landing > 0) {
              missed = true;

              return;
            }

            missed = false;

            if (pool.standing(MESSAGE)?.collection !== collection) {
              Deferred.doneUnsafe(moved, Effect.void);

              return;
            }

            const gap = newestGap(gapsOf(held.marks, key));
            const rows = query.toArray.map((row) => rowOf<PooledMessage, object>(row));
            answered(gap === undefined ? rows : aboveGap(key, rows, gap));

            if (gap !== undefined && gap.below !== prefetched) {
              prefetched = gap.below;
              Queue.offerUnsafe(prefetches, undefined);
            }
          };

          yield* Effect.forkScoped(
            Effect.forever(Effect.andThen(Queue.take(prefetches), olderOf(key))),
          );
          yield* Effect.acquireRelease(
            Effect.sync(() => query.subscribeChanges(lay, { includeInitialState: false })),
            (subscription) => Effect.sync(() => subscription.unsubscribe()),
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
          yield* Effect.promise(() => query.preload());
          read = true;
          lay();
          yield* Deferred.await(moved);
        }),
      );

    const forget = Effect.gen(function* () {
      const held = yield* standing;
      const gone = (yield* readOnce(() => everyQuery(held.collection))).map(({ id }) => id);
      held.marks = NO_MARKS;

      yield* held.pins.turns.withPermits(1)(held.pins.rows.answer([], { gone }));
      yield* held.rows.answer([], { gone, cursor: held.marks });
    });

    return { follow, drawn, older, forget };
  });
}
