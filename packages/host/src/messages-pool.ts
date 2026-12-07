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
import { createLiveQueryCollection, eq } from "@tanstack/db";
import { Effect, Option, Schema, Scope, Semaphore } from "effect";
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

type MessagesRows = typeof MESSAGES_READ.rows.Type;

type MessagesPart = keyof typeof MESSAGES_READ.parts & string;

type MessageFile = MessagesRows["files"][number];

export type PooledMessage = MessageRow & { readonly files: readonly MessageFile[] };

const MESSAGE_STORED = { name: "message", version: 1 } as const;

export const MESSAGE: RowKind<PooledMessage, never> = {
  key: (message) => message.id,
  stored: MESSAGE_STORED,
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

const KEPT_MESSAGES = { name: "messages", kind: MESSAGE_STORED.name } as const;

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
}

export interface MessagesPool {
  readonly follow: (key: ThreadKey) => Effect.Effect<void>;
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

function readOnce(
  make: () => ReturnType<typeof homeQuery>,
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
    stood.cursors = cursorsWith(stood.cursors, key, "");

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

          const sealed = (poll: boolean, after: string | undefined, sync: string) =>
            dependencies.seal({ key, poll, after, sync });

          const first: FirstRead<MessagesAnswer> | LiveFailure = yield* firstRead(
            sealed(false, undefined, cursorOf(held.cursors, key) ?? ""),
          );

          if ("failure" in first) return first.gone === true ? yield* refused(held, key) : true;

          return yield* followTakingRows(
            { poll: (after, _cursor, sync) => sealed(true, after, sync ?? "") },
            first,
            MESSAGES_READ.rows,
            (rows, said) => landed(held, key, rows, said),
          ).pipe(
            Effect.as(true),
            Effect.catch((broken) =>
              broken.reason === LIVE_GONE ? refused(held, key) : Effect.succeed(true),
            ),
          );
        }),
      );

    return { follow: (key) => restarting(attempt(key)) };
  });
}
