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
import { Deferred, Effect, Option, Schema, Scope, Semaphore } from "effect";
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

export type ThreadKey =
  | { readonly kind: typeof THREAD_KEY.ITEM; readonly itemId: string }
  | { readonly kind: typeof THREAD_KEY.CHAT; readonly agentId: string; readonly root?: string }
  | { readonly kind: typeof THREAD_KEY.PINNED; readonly agentId: string };

const messageCursorsSchema = Schema.Struct({
  item: Schema.Record(Schema.String, Schema.String),
  chat: Schema.Record(
    Schema.String,
    Schema.Struct({
      top: Schema.optionalKey(Schema.String),
      roots: Schema.Record(Schema.String, Schema.String),
    }),
  ),
  pinned: Schema.Record(Schema.String, Schema.String),
});

type MessageCursors = typeof messageCursorsSchema.Type;

const NO_CURSORS: MessageCursors = { item: {}, chat: {}, pinned: {} };

const decodeCursors = Schema.decodeUnknownOption(messageCursorsSchema);

const KEPT_MESSAGES = { name: "messages", kind: SWITCHED_STORED.MESSAGE.name } as const;

export type MessagesAnswer = SealedRead<MessagesPart>;

export interface MessagesSeal {
  readonly key: ThreadKey;
  readonly poll: boolean;
  readonly after: string | undefined;
  readonly sync: string;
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
  readonly forget: Effect.Effect<void>;
}

interface Stood {
  readonly collection: RowCollection<PooledMessage, string>;
  readonly rows: HeldRows<PooledMessage>;
  readonly pins: HeldPins;
  cursors: MessageCursors;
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

function cursorOf(cursors: MessageCursors, key: ThreadKey): string | undefined {
  switch (key.kind) {
    case THREAD_KEY.ITEM:
      return cursors.item[key.itemId];
    case THREAD_KEY.PINNED:
      return cursors.pinned[key.agentId];
    case THREAD_KEY.CHAT: {
      const chat = cursors.chat[key.agentId];

      return key.root === undefined ? chat?.top : chat?.roots[key.root];
    }
  }
}

function cursorsWith(cursors: MessageCursors, key: ThreadKey, next: string): MessageCursors {
  switch (key.kind) {
    case THREAD_KEY.ITEM:
      return { ...cursors, item: { ...cursors.item, [key.itemId]: next } };
    case THREAD_KEY.PINNED:
      return { ...cursors, pinned: { ...cursors.pinned, [key.agentId]: next } };
    case THREAD_KEY.CHAT: {
      const chat = cursors.chat[key.agentId] ?? { roots: {} };

      const moved =
        key.root === undefined
          ? { ...chat, top: next }
          : { ...chat, roots: { ...chat.roots, [key.root]: next } };

      return { ...cursors, chat: { ...cursors.chat, [key.agentId]: moved } };
    }
  }
}

function cursorsWithoutHome(cursors: MessageCursors, key: ThreadKey): MessageCursors {
  if (key.kind === THREAD_KEY.ITEM) {
    const { [key.itemId]: _item, ...item } = cursors.item;

    return { ...cursors, item };
  }

  const { [key.agentId]: _chat, ...chat } = cursors.chat;
  const { [key.agentId]: _pinned, ...pinned } = cursors.pinned;

  return { ...cursors, chat, pinned };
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

      const left = held.filter(
        (message) => inThread(key, message) && message.seq >= floor && !carried.has(message.id),
      );

      if (key.kind === THREAD_KEY.PINNED) {
        const unpinned = left.map((message) => ({
          ...message,
          pinnedAt: null,
          pinnedByName: null,
        }));

        return { rows: [...answered, ...unpinned], gone: [] };
      }

      return { rows: answered, gone: left.map((message) => message.id) };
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

function landed(
  stood: Stood,
  key: ThreadKey,
  rows: MessagesRows,
  standing: SyncStanding | undefined,
): Effect.Effect<void> {
  return Effect.gen(function* () {
    const filesOf = filesByMessage(rows.files);

    const answered = rows.messages.map(
      (message): PooledMessage => ({
        ...message,
        files: filesInOrder(filesOf.get(message.id) ?? []),
      }),
    );

    const whole = standing?.past === undefined;

    const landing = whole
      ? yield* wholeLanding(stood, key, answered)
      : yield* deltaLanding(stood, key, answered, rows.files, standing.gone);

    const next = standing?.next;

    if (next !== undefined && next !== "") stood.cursors = cursorsWith(stood.cursors, key, next);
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
      cursor: stood.cursors,
    });
  });
}

function refused(stood: Stood, key: ThreadKey): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    const held = yield* readOnce(() => homeQuery(stood.collection, key));
    const gone = held.map((message) => message.id);
    stood.cursors = cursorsWithoutHome(stood.cursors, key);

    yield* pinsLanded(stood.pins, {
      agentId: key.kind === THREAD_KEY.ITEM ? undefined : key.agentId,
      rows: [],
      gone,
      whole: false,
    });
    yield* stood.rows.answer([], { gone, cursor: stood.cursors });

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
          cursors: Option.getOrElse(decodeCursors(rows.stored), () => NO_CURSORS),
        };

        return stood;
      }),
    );

    const attempt = (key: ThreadKey) =>
      Effect.scoped(
        Effect.gen(function* () {
          const held = yield* standing;

          let gone = false;

          const sealed = (poll: boolean, after: string | undefined, sync: string) =>
            Effect.tap(dependencies.seal({ key, poll, after, sync }), (answer) =>
              Effect.sync(() => {
                gone = "failure" in answer && answer.gone === true;
              }),
            );

          const first: FirstRead<MessagesAnswer> | LiveFailure = yield* firstRead(
            sealed(false, undefined, cursorOf(held.cursors, key) ?? ""),
          );

          if ("failure" in first) {
            if (gone) return yield* refused(held, key);

            return first.failure !== LIVE_SIGNED_OUT.failure;
          }

          return yield* followTakingRows(
            { poll: (after, _cursor, sync) => sealed(true, after, sync ?? "") },
            first,
            MESSAGES_READ.rows,
            (rows, said) => landed(held, key, rows, said),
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

    const drawn: MessagesPool["drawn"] = (index, value, answered) =>
      Effect.scoped(
        Effect.gen(function* () {
          const collection = yield* pool.collection(MESSAGE);
          const key = yield* threadOf(collection, index, value, () => answered([]));

          if (dependencies.on()) yield* Effect.forkScoped(follow(key));

          const query = yield* Effect.acquireRelease(
            Effect.sync(() => drawnQuery(collection, key)),
            (made) => Effect.promise(() => made.cleanup()),
          );

          const moved = yield* Deferred.make<void>();
          let read = false;

          const lay = () => {
            if (!read) return;

            if (pool.standing(MESSAGE)?.collection !== collection) {
              Deferred.doneUnsafe(moved, Effect.void);

              return;
            }

            answered(query.toArray.map((row) => rowOf<PooledMessage, object>(row)));
          };

          yield* Effect.acquireRelease(
            Effect.sync(() => query.subscribeChanges(lay, { includeInitialState: false })),
            (subscription) => Effect.sync(() => subscription.unsubscribe()),
          );
          yield* Effect.acquireRelease(
            Effect.sync(() => pool.watch(lay)),
            (stop) => Effect.sync(stop),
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
      held.cursors = NO_CURSORS;

      yield* held.pins.turns.withPermits(1)(held.pins.rows.answer([], { gone }));
      yield* held.rows.answer([], { gone, cursor: held.cursors });
    });

    return { follow, drawn, forget };
  });
}
