import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { MANAGER_CHAT_PINS_SHOWN } from "@repo/features/manager-threads-live";
import { MANAGER_CHAT_PIN_ROWS_READ } from "@repo/features/messages-live";
import {
  type EntityPool,
  type HeldRows,
  type RowCollection,
  type RowKind,
  readByField,
  rowOf,
} from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/db";
import { Cause, Data, Deferred, Effect, Exit, Option, Schema, Scope, Semaphore } from "effect";
import {
  firstRead,
  followTakingRows,
  LIVE_GONE,
  type LiveFailure,
  restarting,
  type SealedRead,
  type SyncStanding,
  syncIdOf,
} from "./live-follow.js";
import type { LaidMessages, Unpinning } from "./messages-pool.js";
import { SWITCHED_STORED } from "./sync-switches.js";
import {
  type DrawnRowsQuery,
  type DrawnThread,
  type ThreadsAnswered,
  threadsDrawn,
} from "./threads-drawn.js";

const PINS_FIRST_DRAWN = 50;

const pinMarksSchema = Schema.Struct({
  cursors: Schema.Record(Schema.String, Schema.String),
});

type PinMarks = typeof pinMarksSchema.Type;

const NO_MARKS: PinMarks = { cursors: {} };

const decodeMarks = Schema.decodeUnknownOption(pinMarksSchema);

const KEPT_PINS = { name: "managerPins", kind: SWITCHED_STORED.MANAGER_PIN.name } as const;

type PinRows = typeof MANAGER_CHAT_PIN_ROWS_READ.rows.Type;

type PinRowsPart = keyof (typeof MANAGER_CHAT_PIN_ROWS_READ)["parts"] & string;

type PinRow = PinRows["threads"][number];

type Kept = RowCollection<PooledPinnedThread, string>;

interface SharedQuery {
  readonly query: DrawnRowsQuery;
  holders: number;
  orphaned: boolean;
}

function released(shared: SharedQuery): Effect.Effect<void> {
  return shared.holders === 0 && shared.orphaned
    ? Effect.promise(() => shared.query.cleanup())
    : Effect.void;
}

interface Drawing {
  readonly query: DrawnRowsQuery;
  readonly shared: SharedQuery | undefined;
}

interface Stood {
  readonly collection: Kept;
  readonly rows: HeldRows<PooledPinnedThread>;
  readonly holding: Scope.Closeable;
  readonly drawnQueries: Map<string, SharedQuery>;
  closed: boolean;
  marks: PinMarks;
}

function newestFirst(one: PooledPinnedThread, other: PooledPinnedThread): number {
  return other.pinnedAt - one.pinnedAt || other.rootSeq - one.rootSeq;
}

function pinnedQuery(collection: Kept, agentId: string, shows: number) {
  return createLiveQueryCollection({
    query: (q) =>
      q
        .from({ thread: collection })
        .where(({ thread }) => eq(thread.agentId, agentId))
        .orderBy(({ thread }) => thread.pinnedAt, "desc")
        .orderBy(({ thread }) => thread.rootSeq, "desc")
        .limit(shows),
    startSync: true,
    gcTime: 0,
  });
}

function heldOf(
  collection: Kept,
  agentId: string | undefined,
): Effect.Effect<readonly PooledPinnedThread[]> {
  return Effect.scoped(
    Effect.gen(function* () {
      const query = yield* Effect.acquireRelease(
        Effect.sync(() =>
          createLiveQueryCollection({
            query: (q) =>
              agentId === undefined
                ? q.from({ thread: collection })
                : q.from({ thread: collection }).where(({ thread }) => eq(thread.agentId, agentId)),
            startSync: true,
            gcTime: 0,
          }),
        ),
        (made) => Effect.promise(() => made.cleanup()),
      );

      yield* Effect.promise(() => query.preload());

      return query.toArray.map((row) => rowOf<PooledPinnedThread, object>(row));
    }),
  );
}

function pooledOf(agentId: string, threads: readonly PinRow[]): readonly PooledPinnedThread[] {
  return threads.flatMap((thread) =>
    thread.agentId === agentId ? [{ ...thread, id: thread.rootMessageId }] : [],
  );
}

function goneOf(read: ManagerPinsAnswer, part: PinRowsPart): readonly string[] {
  return read.queries[part].gone ?? [];
}

function laidOf(rows: PinRows, read: ManagerPinsAnswer, at: bigint | undefined): LaidMessages {
  return {
    messages: rows.messages,
    files: rows.files,
    goneMessages: goneOf(read, "messages"),
    goneFiles: goneOf(read, "files"),
    at,
  };
}

function cursorsWith(
  marks: PinMarks,
  agentId: string,
  next: string | undefined,
): PinMarks["cursors"] {
  const { [agentId]: _was, ...others } = marks.cursors;

  return next === undefined ? others : { ...others, [agentId]: next };
}

function overCap(
  kept: readonly PooledPinnedThread[],
  landed: readonly PooledPinnedThread[],
  gone: ReadonlySet<string>,
): readonly string[] {
  const standing = new Map(
    kept.flatMap((thread): [string, PooledPinnedThread][] =>
      gone.has(thread.id) ? [] : [[thread.id, thread]],
    ),
  );

  for (const thread of landed) standing.set(thread.id, thread);

  return [...standing.values()]
    .toSorted(newestFirst)
    .slice(MANAGER_CHAT_PINS_SHOWN)
    .map((thread) => thread.id);
}

function guarded<A>(kept: Effect.Effect<A>, failed: A): Effect.Effect<A> {
  return Effect.catchCause(kept, (cause) =>
    Cause.hasInterruptsOnly(cause)
      ? Effect.failCause(cause)
      : Effect.as(
          Effect.logWarning("Kept pinned threads could not be written", Cause.squash(cause)),
          failed,
        ),
  );
}

export type PooledPinnedThread = PinRow & { readonly id: string };

export type DrawnPinnedThread = DrawnThread<PooledPinnedThread>;

export const MANAGER_PIN: RowKind<PooledPinnedThread, never> = {
  key: (thread) => thread.id,
  stored: SWITCHED_STORED.MANAGER_PIN,
  byKeys: readByField<PooledPinnedThread>("id"),
  indexed: [{ field: (thread) => thread.agentId, after: ["pinnedAt"] }],
  drawn: () => undefined,
};

export type ManagerPinsAnswer = SealedRead<PinRowsPart>;

export interface ManagerPinsSeal {
  readonly agentId: string;
  readonly poll: boolean;
  readonly after: string | undefined;
  readonly sync: string;
}

class PinsUnanswered extends Data.TaggedError("PinsUnanswered")<{
  readonly agentId: string;
}> {}

export interface ManagerPinsPoolDependencies {
  readonly pool: EntityPool;
  readonly on: () => boolean;
  readonly seal: (asked: ManagerPinsSeal) => Effect.Effect<ManagerPinsAnswer | LiveFailure>;
  readonly lay: (laid: LaidMessages) => Effect.Effect<void>;
  readonly unpinned: (unpinning: Unpinning) => Effect.Effect<void>;
  readonly kept: (ids: readonly string[]) => Effect.Effect<ReadonlySet<string>>;
  readonly messagesStood: Effect.Effect<void>;
}

export interface ManagerPinsPool {
  readonly drawn: (
    agentId: string,
    answered: ThreadsAnswered<DrawnPinnedThread>,
    shows?: number,
  ) => Effect.Effect<void>;
  readonly spared: (agentId: string) => Effect.Effect<ReadonlySet<string>>;
  readonly forget: Effect.Effect<void>;
}

export function managerPinsPool(
  dependencies: ManagerPinsPoolDependencies,
): Effect.Effect<ManagerPinsPool, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { pool } = dependencies;
    const scope = yield* Effect.scope;
    const turns = yield* Semaphore.make(1);
    const stands = yield* Semaphore.make(1);
    let stood: Stood | undefined;

    const letGo = Effect.suspend(() => {
      const was = stood;
      stood = undefined;

      return was === undefined ? Effect.void : Scope.close(was.holding, Exit.void);
    });

    const standing = stands.withPermits(1)(
      Effect.uninterruptible(
        Effect.gen(function* () {
          const collection = yield* pool.collection(MANAGER_PIN);

          if (stood?.collection === collection) return stood;
          yield* letGo;
          const holding = yield* Scope.fork(scope);

          const rows = yield* Scope.provide(holding)(
            pool.stand(MANAGER_PIN, {
              redraw: () => Effect.void,
              confirmation: () => undefined,
              kept: KEPT_PINS,
              owns: true,
            }),
          );

          const drawnQueries = new Map<string, SharedQuery>();

          yield* Scope.addFinalizer(
            holding,
            Effect.suspend(() => {
              const shared = [...drawnQueries.values()];

              if (stood !== undefined && stood.drawnQueries === drawnQueries) stood.closed = true;
              drawnQueries.clear();

              for (const each of shared) each.orphaned = true;

              return Effect.forEach(shared, released, { discard: true });
            }),
          );

          stood = {
            collection,
            rows,
            holding,
            drawnQueries,
            closed: false,
            marks: Option.getOrElse(decodeMarks(rows.stored), () => NO_MARKS),
          };

          return stood;
        }),
      ),
    );

    const answered = (
      held: Stood,
      rows: readonly PooledPinnedThread[],
      gone: readonly string[],
      marks: PinMarks,
    ) =>
      Effect.andThen(
        held.rows.answer(rows, { gone, cursor: marks }),
        Effect.sync(() => {
          held.marks = marks;
        }),
      );

    const landed = (
      agentId: string,
      rows: PinRows,
      said: SyncStanding | undefined,
      read: ManagerPinsAnswer,
    ) =>
      guarded(
        turns.withPermits(1)(
          Effect.gen(function* () {
            const held = yield* standing;
            const next = said?.next === "" ? undefined : said?.next;
            const whole = said?.past === undefined || said.past === "";
            const threads = pooledOf(agentId, rows.threads);
            const carried = new Set(threads.map((thread) => thread.id));
            const kept = yield* heldOf(held.collection, agentId);

            const left = whole
              ? kept.flatMap((thread) => (carried.has(thread.id) ? [] : [thread.id]))
              : goneOf(read, "threads");

            const gone = new Set(left);
            const evicted = overCap(kept, threads, gone);
            const marks = { cursors: cursorsWith(held.marks, agentId, next) };

            yield* dependencies.lay(laidOf(rows, read, syncIdOf(said)));

            if (whole) {
              const everyPinned = threads.length < MANAGER_CHAT_PINS_SHOWN;

              const leftRoots = kept.flatMap((thread) =>
                everyPinned && !carried.has(thread.id) ? [thread.rootId] : [],
              );

              yield* dependencies.unpinned({
                agentId,
                at: syncIdOf(said),
                roots: [...threads.map((thread) => thread.rootId), ...leftRoots],
                pinned: new Set(
                  rows.messages.flatMap((message) =>
                    message.pinnedAt === null ? [] : [message.id],
                  ),
                ),
              });
            }

            yield* answered(
              held,
              threads.filter((thread) => !evicted.includes(thread.id)),
              [...gone, ...evicted],
              marks,
            );
          }),
        ),
        undefined,
      );

    const dropped = (agentId: string) =>
      guarded(
        turns.withPermits(1)(
          Effect.gen(function* () {
            const held = yield* standing;
            const gone = (yield* heldOf(held.collection, agentId)).map((thread) => thread.id);

            yield* answered(held, [], gone, {
              cursors: cursorsWith(held.marks, agentId, undefined),
            });
          }),
        ),
        undefined,
      );

    const forget: ManagerPinsPool["forget"] = guarded(
      turns.withPermits(1)(
        Effect.gen(function* () {
          const held = yield* standing;
          const gone = (yield* heldOf(held.collection, undefined)).map((thread) => thread.id);

          yield* answered(held, [], gone, NO_MARKS);
          yield* letGo;
        }),
      ),
      undefined,
    );

    const resumedFrom = (agentId: string) =>
      guarded(
        Effect.gen(function* () {
          const held = yield* standing;
          const cursor = held.marks.cursors[agentId];

          if (cursor === undefined) return "";

          const roots = (yield* heldOf(held.collection, agentId)).map(
            (thread) => thread.rootMessageId,
          );

          const kept = yield* dependencies.kept(roots);

          return roots.every((root) => kept.has(root)) ? cursor : "";
        }),
        "",
      );

    const attempt = (agentId: string, answeredFirst: Deferred.Deferred<void, PinsUnanswered>) =>
      Effect.gen(function* () {
        let gone = false;

        const sealed = (poll: boolean, after: string | undefined, sync: string) =>
          Effect.tap(dependencies.seal({ agentId, poll, after, sync }), (answer) =>
            Effect.sync(() => {
              gone = "failure" in answer && answer.gone === true;
            }),
          );

        const first = yield* firstRead(sealed(false, undefined, yield* resumedFrom(agentId)));

        if ("failure" in first) {
          const signedOut = first.failure === LIVE_SIGNED_OUT.failure;

          if (gone) yield* dropped(agentId);

          if (signedOut || gone) yield* Deferred.succeed(answeredFirst, undefined);

          return !signedOut && !gone;
        }

        return yield* followTakingRows(
          { poll: (after, _cursor, sync) => sealed(true, after, sync ?? "") },
          first,
          MANAGER_CHAT_PIN_ROWS_READ.rows,
          (rows, said, read) =>
            Effect.andThen(
              landed(agentId, rows, said, read),
              Deferred.succeed(answeredFirst, undefined),
            ),
        ).pipe(
          Effect.as(true),
          Effect.catch((broken) =>
            broken.reason !== LIVE_GONE
              ? Effect.succeed(true)
              : gone
                ? Effect.as(dropped(agentId), false)
                : Effect.succeed(false),
          ),
        );
      });

    const drawn: ManagerPinsPool["drawn"] = (agentId, answer, shows) =>
      Effect.scoped(
        Effect.gen(function* () {
          const held = yield* standing;
          const answeredFirst = yield* Deferred.make<void, PinsUnanswered>();

          if (dependencies.on()) {
            const unanswered = Deferred.fail(answeredFirst, new PinsUnanswered({ agentId }));

            yield* Effect.forkScoped(
              restarting(Effect.ensuring(attempt(agentId, answeredFirst), unanswered)),
            );

            if (held.marks.cursors[agentId] === undefined)
              yield* Effect.orDie(Deferred.await(answeredFirst));
          }

          yield* dependencies.messagesStood;
          yield* threadsDrawn({
            pool,
            kind: MANAGER_PIN,
            collection: held.collection,
            query: Effect.map(
              Effect.acquireRelease(
                Effect.sync((): Drawing => {
                  const made = () =>
                    pinnedQuery(
                      held.collection,
                      agentId,
                      Math.min(shows ?? PINS_FIRST_DRAWN, MANAGER_CHAT_PINS_SHOWN),
                    );

                  if (stood !== held || held.closed) return { query: made(), shared: undefined };

                  const shared = held.drawnQueries.get(agentId) ?? {
                    query: made(),
                    holders: 0,
                    orphaned: false,
                  };

                  held.drawnQueries.set(agentId, shared);
                  shared.holders += 1;

                  return { query: shared.query, shared };
                }),
                ({ query, shared }) =>
                  Effect.suspend(() => {
                    if (shared === undefined) return Effect.promise(() => query.cleanup());
                    shared.holders -= 1;

                    return released(shared);
                  }),
              ),
              ({ query }) => query,
            ),
            confirmed: (threads) => threads,
            answer,
          });
        }),
      );

    const spared: ManagerPinsPool["spared"] = (agentId) =>
      guarded(
        Effect.flatMap(standing, (held) =>
          Effect.map(
            heldOf(held.collection, agentId),
            (kept): ReadonlySet<string> => new Set(kept.map((thread) => thread.rootId)),
          ),
        ),
        new Set<string>(),
      );

    return { drawn, spared, forget };
  });
}
