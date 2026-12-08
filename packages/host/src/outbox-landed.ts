import { inboxDigestThread } from "@repo/features/inbox-digest";
import type { InboxMessage } from "@repo/features/inbox-wire";
import { type EntityPool, type RowCollection, rowOf } from "@repo/sync";
import { createLiveQueryCollection, eq, inArray } from "@tanstack/db";
import { Effect, Exit, Queue, Scope } from "effect";
import {
  INBOX_ITEM,
  INBOX_THREAD,
  type PlacedInboxItem,
  type PlacedInboxRow,
} from "./inbox-collections.js";
import { MESSAGE, type MessagesPool, type PooledMessage } from "./messages-pool.js";
import { UNSEQUENCED } from "./pool-rows.js";

interface OutboxLandedDependencies {
  readonly pool: EntityPool;
  readonly messages: Pick<MessagesPool, "lay">;
  readonly on: () => boolean;
}

interface Delivered {
  readonly id: string;
  readonly itemId: string;
  readonly clientKey: string;
}

interface Collections {
  readonly messages: RowCollection<PooledMessage, string>;
  readonly threads: RowCollection<PlacedInboxRow, string>;
  readonly items: RowCollection<PlacedInboxItem, string>;
}

interface Watched {
  readonly ids: ReadonlySet<string>;
  readonly scope: Scope.Closeable;
  readonly threads: () => readonly PlacedInboxRow[];
  readonly items: () => readonly PlacedInboxItem[];
}

function deliveredOf(rows: readonly PooledMessage[]): readonly Delivered[] {
  return rows.flatMap(({ id, seq, delivered, itemId, clientKey }) =>
    seq === UNSEQUENCED && delivered === true && itemId !== null && clientKey !== null
      ? [{ id, itemId, clientKey }]
      : [],
  );
}

function sameIds(was: ReadonlySet<string>, now: ReadonlySet<string>): boolean {
  return was.size === now.size && [...now].every((id) => was.has(id));
}

function heldKeys(
  threads: readonly PlacedInboxRow[],
  items: readonly PlacedInboxItem[],
): ReadonlyMap<string, ReadonlySet<string>> {
  const held = new Map<string, Set<string>>();

  const add = (itemId: string, messages: readonly InboxMessage[]) => {
    const keys = held.get(itemId) ?? new Set<string>();

    for (const { clientKey } of messages) if (clientKey !== undefined) keys.add(clientKey);
    held.set(itemId, keys);
  };

  for (const row of threads) add(row.id, inboxDigestThread(row.digest));

  for (const item of items) add(item.id, item.thread ?? []);

  return held;
}

function landedIn(
  delivered: readonly Delivered[],
  held: ReadonlyMap<string, ReadonlySet<string>>,
): readonly string[] {
  return delivered.flatMap(({ id, itemId, clientKey }) =>
    held.get(itemId)?.has(clientKey) === true ? [id] : [],
  );
}

function localsQuery(collection: RowCollection<PooledMessage, string>) {
  return createLiveQueryCollection({
    query: (q) =>
      q.from({ message: collection }).where(({ message }) => eq(message.seq, UNSEQUENCED)),
    startSync: true,
    gcTime: 0,
  });
}

function threadsQuery(collection: RowCollection<PlacedInboxRow, string>, ids: ReadonlySet<string>) {
  return createLiveQueryCollection({
    query: (q) => q.from({ row: collection }).where(({ row }) => inArray(row.id, [...ids])),
    startSync: true,
    gcTime: 0,
  });
}

function itemsQuery(collection: RowCollection<PlacedInboxItem, string>, ids: ReadonlySet<string>) {
  return createLiveQueryCollection({
    query: (q) => q.from({ row: collection }).where(({ row }) => inArray(row.id, [...ids])),
    startSync: true,
    gcTime: 0,
  });
}

interface Followed {
  readonly toArray: readonly object[];
  readonly preload: () => Promise<void>;
  readonly cleanup: () => Promise<void>;
  readonly subscribeChanges: (
    heard: () => void,
    options: { readonly includeInitialState: boolean },
  ) => { readonly unsubscribe: () => void };
}

function followed<Query extends Followed>(
  made: () => Query,
  wake: () => void,
): Effect.Effect<Query, never, Scope.Scope> {
  return Effect.gen(function* () {
    const query = yield* Effect.acquireRelease(Effect.sync(made), (held) =>
      Effect.promise(() => held.cleanup()),
    );

    yield* Effect.acquireRelease(
      Effect.sync(() => query.subscribeChanges(wake, { includeInitialState: false })),
      (subscription) => Effect.sync(() => subscription.unsubscribe()),
    );
    yield* Effect.promise(() => query.preload());

    return query;
  });
}

function watching(
  collections: Collections,
  ids: ReadonlySet<string>,
  wake: () => void,
): Effect.Effect<Watched> {
  return Effect.gen(function* () {
    const scope = yield* Scope.make();

    const [threads, items] = yield* Scope.provide(scope)(
      Effect.all([
        followed(() => threadsQuery(collections.threads, ids), wake),
        followed(() => itemsQuery(collections.items, ids), wake),
      ]),
    );

    return {
      ids,
      scope,
      threads: () => threads.toArray.map((row) => rowOf<PlacedInboxRow, object>(row)),
      items: () => items.toArray.map((row) => rowOf<PlacedInboxItem, object>(row)),
    };
  });
}

function moved(pool: EntityPool, collections: Collections): boolean {
  return (
    pool.standing(MESSAGE)?.collection !== collections.messages ||
    pool.standing(INBOX_THREAD)?.collection !== collections.threads ||
    pool.standing(INBOX_ITEM)?.collection !== collections.items
  );
}

function landingOnce(dependencies: OutboxLandedDependencies): Effect.Effect<void> {
  const { pool, messages } = dependencies;

  return Effect.scoped(
    Effect.gen(function* () {
      const collections: Collections = {
        messages: yield* pool.collection(MESSAGE),
        threads: yield* pool.collection(INBOX_THREAD),
        items: yield* pool.collection(INBOX_ITEM),
      };

      const wakes = yield* Queue.sliding<void>(1);
      const wake = () => Queue.offerUnsafe(wakes, undefined);
      const locals = yield* followed(() => localsQuery(collections.messages), wake);
      let watched: Watched | undefined;

      yield* Effect.addFinalizer(() =>
        watched === undefined ? Effect.void : Scope.close(watched.scope, Exit.void),
      );
      yield* Effect.acquireRelease(
        Effect.sync(() => pool.watch(wake)),
        (stop) => Effect.sync(stop),
      );

      const woken = Effect.andThen(
        Queue.take(wakes),
        Effect.sync(() => !moved(pool, collections)),
      );

      const pass = Effect.gen(function* () {
        const delivered = dependencies.on()
          ? deliveredOf(locals.toArray.map((row) => rowOf<PooledMessage, object>(row)))
          : [];

        const ids = new Set(delivered.map(({ itemId }) => itemId));

        if (watched === undefined || !sameIds(watched.ids, ids)) {
          const was = watched;
          watched = undefined;

          if (was !== undefined) yield* Scope.close(was.scope, Exit.void);

          if (ids.size > 0) watched = yield* watching(collections, ids, wake);
        }

        const gone =
          watched === undefined
            ? []
            : landedIn(delivered, heldKeys(watched.threads(), watched.items()));

        if (gone.length > 0) {
          yield* messages.lay({
            messages: [],
            files: [],
            goneMessages: gone,
            goneFiles: [],
            at: undefined,
          });
        }
      });

      yield* pass;

      while (yield* woken) yield* pass;
    }),
  );
}

export function outboxLanded(
  dependencies: OutboxLandedDependencies,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.asVoid(Effect.forkScoped(Effect.forever(landingOnce(dependencies))));
}
