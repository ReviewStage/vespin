import {
  type EntityPool,
  ROW_GONE,
  type RowCollection,
  type RowKind,
  rowOf,
  type StandingRows,
} from "@repo/sync";
import { Deferred, Effect, Queue, type Scope } from "effect";
import {
  MESSAGE,
  type PooledMessage,
  QUERY_START,
  type QueryStart,
  type ThreadMessages,
  type ThreadMessagesParts,
  type ThreadRootRef,
  type ThreadsWanted,
  threadMessagesHeld,
  threadMessagesOf,
  threadMessagesQuery,
  threadsWanted,
} from "./messages-pool.js";

const THREADS_PAINTED = 12;

interface LastDrawn {
  readonly threads: readonly unknown[];
  readonly pending: readonly unknown[];
}

function sameItems(one: readonly unknown[], other: readonly unknown[]): boolean {
  return one.length === other.length && one.every((item, at) => item === other[at]);
}

function pendingAmong(
  pool: EntityPool,
  roots: ReadonlySet<string>,
  drawnIds: ReadonlySet<string>,
): readonly unknown[] {
  const pending = pool.standing(MESSAGE)?.pending;

  if (pending === undefined) return [];

  return [...pending].flatMap(([id, row]) => {
    const among =
      row === ROW_GONE ? drawnIds.has(id) : roots.has(row.threadRoot ?? row.chatId ?? row.id);

    return among ? [id, row] : [];
  });
}

function drawnIdsOf(threads: readonly DrawnThread<DrawnRow>[]): ReadonlySet<string> {
  return new Set(
    threads.flatMap((thread) => [thread.root.id, ...thread.replies.map((reply) => reply.id)]),
  );
}

interface Queried extends Wanted {
  readonly query: ThreadMessagesParts;
  readonly stop: () => void;
}

function sameRoots(one: ReadonlySet<string>, other: ReadonlySet<string>): boolean {
  return one.size === other.size && [...one].every((root) => other.has(root));
}

function released(queried: Queried | undefined): undefined {
  queried?.stop();
  void queried?.query.cleanup();

  return undefined;
}

function joined<Row extends DrawnRow>(
  threads: readonly Row[],
  held: readonly PooledMessage[],
  pending: StandingRows<PooledMessage>["pending"] | undefined,
): readonly DrawnThread<Row>[] {
  const messages = threadMessagesOf(held, pending, threads);

  return threads.flatMap((thread) => {
    const laid = messages.get(thread.rootMessageId);

    return laid === undefined ? [] : [{ ...thread, ...laid }];
  });
}

interface Wanted {
  readonly collection: RowCollection<PooledMessage, string>;
  readonly threads: readonly DrawnRow[];
  readonly rootMessages: ReadonlySet<string>;
  readonly wanted: ThreadsWanted;
}

interface HeldMessages {
  readonly messages: readonly PooledMessage[];
  readonly complete: boolean;
}

interface ThreadsMessages {
  readonly messages: readonly PooledMessage[];
  readonly painted?: ReadonlySet<string>;
}

function messagesFollowed(
  pool: EntityPool,
  moved: () => void,
): Effect.Effect<
  (threads: readonly DrawnRow[]) => ThreadsMessages | undefined,
  never,
  Scope.Scope
> {
  return Effect.gen(function* () {
    let current: Queried | undefined;
    let wanted: Wanted | undefined;
    let drewWhole = false;
    const unheldThreads = new Map<string, DrawnRow["shownIds"]>();
    const asks = yield* Queue.sliding<void>(1);

    const wholeAmong = (threads: readonly DrawnRow[]): ReadonlySet<string> => {
      const whole = new Set<string>();

      for (const thread of threads) {
        if (!unheldThreads.has(thread.rootMessageId)) continue;

        if (sameItems(unheldThreads.get(thread.rootMessageId) ?? [], thread.shownIds ?? [])) {
          whole.add(thread.rootMessageId);
        } else unheldThreads.delete(thread.rootMessageId);
      }

      return whole;
    };

    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        current = released(current);
      }),
    );

    const wantedOf = (
      collection: RowCollection<PooledMessage, string>,
      threads: readonly DrawnRow[],
    ): Wanted => ({
      collection,
      threads,
      rootMessages: new Set(threads.map((thread) => thread.rootMessageId)),
      wanted: threadsWanted(threads, wholeAmong(threads)),
    });

    const sameDrawing = (asked: Wanted): boolean =>
      current?.collection === asked.collection &&
      sameRoots(current.rootMessages, asked.rootMessages) &&
      sameRoots(current.wanted.whole, asked.wanted.whole);

    const uncovered = (asked: Wanted): ReadonlySet<string> =>
      new Set([...asked.wanted.ids].filter((id) => current?.wanted.ids.has(id) !== true));

    const answers = (asked: Wanted): boolean => sameDrawing(asked) && uncovered(asked).size === 0;

    const requeried = (start: QueryStart) => {
      const standing = wanted;
      wanted = undefined;

      if (standing === undefined) return;
      const asked = wantedOf(standing.collection, standing.threads);

      if (answers(asked)) return;

      if (current !== undefined && sameDrawing(asked)) {
        const ids = uncovered(asked);
        const extending = current;

        current = {
          ...extending,
          threads: asked.threads,
          wanted: { ids: new Set([...extending.wanted.ids, ...ids]), whole: asked.wanted.whole },
        };
        void extending.query.extended(ids).then(moved, () => {
          if (current?.query === extending.query) current = released(current);
        });

        return;
      }

      released(current);
      const query = threadMessagesQuery(asked.collection, asked.wanted, start);
      const subscription = query.subscribeChanges(moved, { includeInitialState: false });

      current = { ...asked, query, stop: () => subscription.unsubscribe() };
      void query.preload().then(moved, () => {
        if (current?.query === query) current = released(current);
      });
    };

    yield* Effect.forkScoped(
      Effect.forever(
        Effect.andThen(
          Queue.take(asks),
          Effect.andThen(
            Effect.yieldNow,
            Effect.sync(() => requeried(QUERY_START.AFTER_INPUT)),
          ),
        ),
      ),
    );

    const heldOf = (queried: Queried, asked: Wanted): HeldMessages => {
      const held = threadMessagesHeld(asked.collection, asked.wanted, queried.query);

      const unheld = asked.threads.filter(
        (thread) =>
          !asked.wanted.whole.has(thread.rootId) &&
          (thread.shownIds ?? []).some((id) => held.unheld.has(id)),
      );

      for (const thread of unheld) unheldThreads.set(thread.rootMessageId, thread.shownIds);

      if (unheld.length > 0) {
        wanted ??= asked;
        Queue.offerUnsafe(asks, undefined);
      }

      return { messages: held.messages, complete: unheld.length === 0 };
    };

    const loadedOf = (asked: Wanted): readonly PooledMessage[] | undefined => {
      const wholeLoaded =
        current?.collection === asked.collection &&
        current.query.isReady() &&
        [...asked.wanted.whole].every((root) => current?.wanted.whole.has(root) === true);

      if (asked.wanted.whole.size > 0 && !wholeLoaded) return undefined;

      const held = threadMessagesHeld(asked.collection, asked.wanted, undefined);

      return held.unheld.size === 0 ? held.messages : undefined;
    };

    const paintedAmong = (asked: Wanted): boolean =>
      current?.collection === asked.collection &&
      current.rootMessages.size > 0 &&
      [...current.rootMessages].every((root) => asked.rootMessages.has(root));

    const messagesOf = (threads: readonly DrawnRow[]): ThreadsMessages | undefined => {
      const collection = pool.standing(MESSAGE)?.collection;

      if (collection === undefined) return undefined;
      const asked = wantedOf(collection, threads);

      if (answers(asked) && current?.query.isReady() === true) {
        const held = heldOf(current, asked);

        if (held.complete) return { messages: held.messages };

        return drewWhole ? undefined : { messages: held.messages, painted: asked.rootMessages };
      }

      const loaded = loadedOf(asked);

      if (answers(asked)) return loaded === undefined ? undefined : { messages: loaded };

      if (loaded !== undefined) {
        wanted = asked;
        Queue.offerUnsafe(asks, undefined);

        return { messages: loaded };
      }

      if (!drewWhole && current !== undefined && paintedAmong(asked)) {
        if (!current.query.isReady()) return undefined;

        const painted = {
          messages: heldOf(current, current).messages,
          painted: current.rootMessages,
        };

        wanted = asked;
        Queue.offerUnsafe(asks, undefined);

        return painted;
      }

      const painting = !drewWhole && (current?.rootMessages.size ?? 0) <= THREADS_PAINTED;

      wanted = painting ? wantedOf(collection, threads.slice(0, THREADS_PAINTED)) : asked;
      requeried(painting ? QUERY_START.PAINT : QUERY_START.AFTER_INPUT);

      return undefined;
    };

    return (threads) => {
      const laid = messagesOf(threads);

      if (laid !== undefined && laid.painted === undefined) drewWhole = threads.length > 0;

      return laid;
    };
  });
}

export type ThreadsAnswered<Drawn> = (rows: readonly Drawn[], painted: boolean) => void;

export interface DrawnRow extends ThreadRootRef {
  readonly id: string;
  readonly rootMessageId: string;
}

export type DrawnThread<Row extends DrawnRow> = Row & ThreadMessages;

interface DrawnRowsQuery {
  readonly toArray: readonly object[];
  readonly preload: () => Promise<void>;
  readonly cleanup: () => Promise<void>;
  readonly subscribeChanges: (
    moved: () => void,
    options: { readonly includeInitialState: boolean },
  ) => { readonly unsubscribe: () => void };
  readonly utils: {
    readonly setWindow: (window: {
      readonly offset: number;
      readonly limit: number;
    }) => true | Promise<void>;
  };
}

export interface ThreadsDrawing<Row extends DrawnRow> {
  readonly pool: EntityPool;
  readonly kind: RowKind<Row, never>;
  readonly collection: RowCollection<Row, string>;
  readonly query: Effect.Effect<DrawnRowsQuery, never, Scope.Scope>;
  readonly confirmed: (threads: readonly Row[]) => readonly Row[];
  readonly answer: ThreadsAnswered<DrawnThread<Row>>;
}

export function threadsDrawn<Row extends DrawnRow>(
  drawing: ThreadsDrawing<Row>,
): Effect.Effect<void, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { pool, kind, collection, confirmed, answer } = drawing;

    let roots: ReadonlySet<string> = new Set();
    let drawnIds: ReadonlySet<string> = new Set();
    let last: LastDrawn = { threads: [], pending: [] };
    let messagesMoved = true;

    const messagesOf = yield* messagesFollowed(pool, () => {
      messagesMoved = true;
      lay();
    });

    const query = yield* drawing.query;

    const moved = yield* Deferred.make<void>();
    let read = false;

    const lay = () => {
      if (!read) return;

      const standing = pool.standing(kind);

      if (standing?.collection !== collection) {
        Deferred.doneUnsafe(moved, Effect.void);

        return;
      }

      const threads = confirmed(
        query.toArray.flatMap((held) => {
          const row = rowOf<Row, object>(held);
          const drawn = standing.pending.get(row.id) ?? row;

          return drawn === ROW_GONE ? [] : [drawn];
        }),
      );

      roots = new Set(threads.map((thread) => thread.rootId));
      const pending = pendingAmong(pool, roots, drawnIds);

      if (!messagesMoved && sameItems(threads, last.threads) && sameItems(pending, last.pending))
        return;
      const kept = messagesOf(threads);

      if (kept === undefined) return;
      const painted = kept.painted;

      const shown =
        painted === undefined
          ? threads
          : threads.filter((thread) => painted.has(thread.rootMessageId));

      const drawn = joined(shown, kept.messages, pool.standing(MESSAGE)?.pending);

      messagesMoved = false;
      last = { threads, pending };
      drawnIds = drawnIdsOf(drawn);
      answer(drawn, painted !== undefined);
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

    yield* Effect.forkScoped(
      Effect.andThen(
        Effect.sleep(0),
        Effect.promise(async () => {
          await query.utils.setWindow({ offset: 0, limit: Number.MAX_SAFE_INTEGER });
        }),
      ),
    );

    yield* Deferred.await(moved);
  });
}
