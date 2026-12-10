import type { InboxItem } from "@repo/features/inbox-wire";
import { type EntityPool, ROW_GONE, type RowCollection, type RowKind, rowOf } from "@repo/sync";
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

type Heard = (moved: () => void) => () => void;

type ItemTouched = Pick<InboxItem, "id" | "touched">;

export type InboxRowsCollection =
  | RowCollection<PlacedInboxRow, string>
  | RowCollection<PlacedInboxItem, string>;

interface OutboxLandedDependencies {
  readonly pool: EntityPool;
  readonly messages: Pick<MessagesPool, "lay" | "itemHeld" | "heldMoved">;
  readonly on: () => boolean;
  readonly answeredInto: () => InboxRowsCollection | undefined;
  readonly moved: readonly Heard[];
}

export interface OutboxShown {
  readonly shown: (rows: readonly PooledMessage[]) => readonly PooledMessage[];
  readonly heard: Heard;
}

export interface OutboxLanded {
  readonly follow: Effect.Effect<OutboxShown, never, Scope.Scope>;
}

export type InboxAnswerer = symbol;

export interface InboxAnswers {
  readonly told: (userId: string, into: InboxRowsCollection, by: InboxAnswerer) => void;
  readonly cleared: (userId: string, by: InboxAnswerer) => void;
  readonly answeredInto: (userId: string | undefined) => InboxRowsCollection | undefined;
  readonly heard: Heard;
}

interface Hearing {
  readonly heard: Heard;
  readonly told: () => void;
}

interface Left {
  current: ReadonlySet<string>;
}

interface Delivered {
  readonly id: string;
  readonly itemId: string;
  readonly takenAt: number | undefined;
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

interface KindStanding {
  readonly collection: object;
  readonly pending: () => ReadonlyMap<string, ItemTouched | typeof ROW_GONE> | undefined;
  readonly query: (ids: ReadonlySet<string>) => Followed;
}

interface KindWatched {
  readonly standing: KindStanding;
  readonly rows: () => readonly ItemTouched[];
}

interface Watched {
  readonly ids: ReadonlySet<string>;
  readonly scope: Scope.Closeable;
  readonly kinds: readonly KindWatched[];
}

function heardSet(): Hearing {
  const hearing = new Set<() => void>();

  return {
    heard: (moved) => {
      hearing.add(moved);

      return () => {
        hearing.delete(moved);
      };
    },
    told: () => {
      for (const moved of hearing) moved();
    },
  };
}

function deliveredOf(rows: readonly PooledMessage[]): readonly Delivered[] {
  return rows.flatMap(({ id, seq, delivered, itemId, takenAt }) =>
    seq === UNSEQUENCED && delivered === true && itemId !== null ? [{ id, itemId, takenAt }] : [],
  );
}

function sameIds(was: ReadonlySet<string>, now: ReadonlySet<string>): boolean {
  return was.size === now.size && [...now].every((id) => was.has(id));
}

function landed(
  delivered: Delivered,
  rows: readonly ItemTouched[],
  answered: boolean,
  wasLeft: boolean,
): boolean {
  const { takenAt } = delivered;

  if (rows.length === 0) return answered || wasLeft;

  return (
    takenAt !== undefined && rows.some(({ touched }) => touched !== undefined && touched >= takenAt)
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

function kindStanding<Row extends ItemTouched, Change>(
  pool: EntityPool,
  kind: RowKind<Row, Change>,
  query: (collection: RowCollection<Row, string>, ids: ReadonlySet<string>) => Followed,
): readonly KindStanding[] {
  const standing = pool.standing(kind);

  return standing === undefined
    ? []
    : [
        {
          collection: standing.collection,
          pending: () => pool.standing(kind)?.pending,
          query: (ids) => query(standing.collection, ids),
        },
      ];
}

function standingKinds(pool: EntityPool): readonly KindStanding[] {
  return [
    ...kindStanding(pool, INBOX_THREAD, threadsQuery),
    ...kindStanding(pool, INBOX_ITEM, itemsQuery),
  ];
}

function sameKinds(watched: readonly KindWatched[], standing: readonly KindStanding[]): boolean {
  return (
    watched.length === standing.length &&
    watched.every((each, at) => standing[at]?.collection === each.standing.collection)
  );
}

function watching(
  parent: Scope.Scope,
  standing: readonly KindStanding[],
  ids: ReadonlySet<string>,
  wake: () => void,
): Effect.Effect<Watched> {
  return Effect.gen(function* () {
    const scope = yield* Scope.fork(parent);

    const kinds = yield* Scope.provide(scope)(
      Effect.forEach(standing, (kind) =>
        Effect.map(
          followed(() => kind.query(ids), wake),
          (query): KindWatched => ({
            standing: kind,
            rows: () => query.toArray.map((row) => rowOf<ItemTouched, object>(row)),
          }),
        ),
      ),
    );

    return { ids, scope, kinds };
  });
}

function itemRows(watched: Watched | undefined) {
  const byItem = new Map<string, ItemTouched[]>();

  for (const { standing, rows } of watched?.kinds ?? []) {
    const pending = standing.pending();
    const held = new Map(rows().map((row) => [row.id, row]));

    for (const [id, row] of pending ?? []) {
      if (!watched?.ids.has(id)) continue;

      if (row === ROW_GONE) held.delete(id);
      else held.set(id, row);
    }

    for (const [id, row] of held) byItem.set(id, [...(byItem.get(id) ?? []), row]);
  }

  return byItem;
}

function landingOnce(
  dependencies: OutboxLandedDependencies,
  left: Left,
  told: () => void,
): Effect.Effect<void> {
  const { pool, messages } = dependencies;

  return Effect.scoped(
    Effect.gen(function* () {
      const scope = yield* Effect.scope;
      const collection = yield* pool.collection(MESSAGE);
      const wakes = yield* Queue.sliding<void>(1);
      const wake = () => Queue.offerUnsafe(wakes, undefined);
      const locals = yield* followed(() => localsQuery(collection), wake);
      let watched: Watched | undefined;

      for (const heard of [pool.watch, messages.heldMoved, ...dependencies.moved]) {
        yield* Effect.acquireRelease(
          Effect.sync(() => heard(wake)),
          (stop) => Effect.sync(stop),
        );
      }

      const woken = Effect.andThen(
        Queue.take(wakes),
        Effect.sync(() => pool.standing(MESSAGE)?.collection === collection),
      );

      const pass = Effect.gen(function* () {
        const delivered = dependencies.on()
          ? deliveredOf(locals.toArray.map((row) => rowOf<PooledMessage, object>(row)))
          : [];

        const ids = new Set(delivered.map(({ itemId }) => itemId));
        const standing = standingKinds(pool);

        if (
          watched === undefined ||
          !sameIds(watched.ids, ids) ||
          !sameKinds(watched.kinds, standing)
        ) {
          const was = watched;
          watched = undefined;

          if (was !== undefined) yield* Scope.close(was.scope, Exit.void);

          if (ids.size > 0) watched = yield* watching(scope, standing, ids, wake);
        }

        const byItem = itemRows(watched);
        const into = dependencies.answeredInto();

        const answered =
          into !== undefined && standing.some(({ collection }) => collection === into);

        const leaving = new Set(
          delivered.flatMap((each) =>
            landed(each, byItem.get(each.itemId) ?? [], answered, left.current.has(each.id))
              ? [each.id]
              : [],
          ),
        );

        if (!sameIds(left.current, leaving)) {
          left.current = leaving;
          told();
        }

        const gone = delivered.flatMap(({ id, itemId, takenAt }) =>
          !messages.itemHeld(itemId) && (takenAt === undefined || leaving.has(id)) ? [id] : [],
        );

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

export function inboxAnswers(): InboxAnswers {
  const { heard, told } = heardSet();

  const answered = new Map<
    string,
    { readonly into: InboxRowsCollection; readonly by: InboxAnswerer }
  >();

  return {
    told: (userId, into, by) => {
      const was = answered.get(userId)?.into;
      answered.set(userId, { into, by });

      if (was !== into) told();
    },
    cleared: (userId, by) => {
      if (answered.get(userId)?.by !== by) return;
      answered.delete(userId);
      told();
    },
    answeredInto: (userId) => (userId === undefined ? undefined : answered.get(userId)?.into),
    heard,
  };
}

export function outboxLanded(dependencies: OutboxLandedDependencies): OutboxLanded {
  const { heard, told } = heardSet();
  const left: Left = { current: new Set() };

  const shown: OutboxShown = {
    shown: (rows) =>
      left.current.size === 0 ? rows : rows.filter(({ id }) => !left.current.has(id)),
    heard,
  };

  return {
    follow: Effect.as(
      Effect.forkScoped(Effect.forever(landingOnce(dependencies, left, told))),
      shown,
    ),
  };
}
