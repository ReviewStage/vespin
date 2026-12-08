import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { MANAGER_THREADS_PAGE } from "@repo/features/manager-threads-live";
import { MANAGER_THREAD_ROWS_READ } from "@repo/features/messages-live";
import {
  type EntityPool,
  type HeldRows,
  type RowCollection,
  type RowKind,
  rowOf,
} from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/db";
import { Cause, Deferred, Effect, Exit, Option, Schema, Scope, Semaphore } from "effect";
import {
  firstRead,
  followTakingRows,
  LIVE_GONE,
  type LiveFailure,
  restarting,
  type SealedRead,
  type SyncStanding,
} from "./live-follow.js";
import type { LaidMessages } from "./messages-pool.js";
import { OLDER_PAGE, type OlderPage } from "./pool-rows.js";
import { SWITCHED_STORED } from "./sync-switches.js";

const THREADS_KEPT = 200;

const THREADS_FIRST_DRAWN = 50;

type ThreadRowsRead = typeof MANAGER_THREAD_ROWS_READ;

type ThreadRows = typeof MANAGER_THREAD_ROWS_READ.rows.Type;

type ThreadRowsPart = keyof ThreadRowsRead["parts"] & string;

type ThreadRow = ThreadRows["threads"][number];

export type PooledManagerThread = ThreadRow & { readonly id: string };

const gapSchema = Schema.Struct({ below: Schema.Number, above: Schema.Number });

type ThreadsGap = typeof gapSchema.Type;

const threadMarksSchema = Schema.Struct({
  cursor: Schema.optionalKey(Schema.String),
  gap: Schema.optionalKey(gapSchema),
  done: Schema.optionalKey(Schema.Boolean),
});

type ThreadMarks = typeof threadMarksSchema.Type;

const NO_MARKS: ThreadMarks = {};

const decodeMarks = Schema.decodeUnknownOption(threadMarksSchema);

const decodePage = Schema.decodeUnknownOption(MANAGER_THREAD_ROWS_READ.rows);

const KEPT_THREADS = { name: "managerThreads", kind: SWITCHED_STORED.MANAGER_THREAD.name } as const;

export type ManagerThreadsAnswer = SealedRead<ThreadRowsPart>;

export interface ManagerThreadsSeal {
  readonly poll: boolean;
  readonly after: string | undefined;
  readonly sync: string | undefined;
  readonly before: string | undefined;
}

export interface ManagerThreadsPoolDependencies {
  readonly pool: EntityPool;
  readonly on: () => boolean;
  readonly seal: (asked: ManagerThreadsSeal) => Effect.Effect<ManagerThreadsAnswer | LiveFailure>;
  readonly lay: (laid: LaidMessages) => Effect.Effect<void>;
}

export interface ManagerThreadsPool {
  readonly drawn: (
    answered: (rows: readonly PooledManagerThread[]) => void,
    shows?: number,
  ) => Effect.Effect<void>;
  readonly older: Effect.Effect<OlderPage>;
  readonly spared: (agentId: string) => Effect.Effect<ReadonlySet<string>>;
  readonly forget: Effect.Effect<void>;
}

interface Stood {
  readonly collection: RowCollection<PooledManagerThread, string>;
  readonly rows: HeldRows<PooledManagerThread>;
  readonly holding: Scope.Closeable;
  marks: ThreadMarks;
}

interface Landing {
  readonly gone: readonly string[];
  readonly marks: ThreadMarks;
}

function heldOf(
  collection: RowCollection<PooledManagerThread, string>,
  agentId: string | undefined,
): Effect.Effect<readonly PooledManagerThread[]> {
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

      return query.toArray.map((row) => rowOf<PooledManagerThread, object>(row));
    }),
  );
}

function drawnQuery(collection: RowCollection<PooledManagerThread, string>, shows: number) {
  return createLiveQueryCollection({
    query: (q) =>
      q
        .from({ thread: collection })
        .orderBy(({ thread }) => thread.latestSeq, "desc")
        .orderBy(({ thread }) => thread.rootMessageId, "asc")
        .limit(shows),
    startSync: true,
    gcTime: 0,
  });
}

export const MANAGER_THREAD: RowKind<PooledManagerThread, never> = {
  key: (thread) => thread.id,
  stored: SWITCHED_STORED.MANAGER_THREAD,
  indexed: [{ field: (thread) => thread.agentId, after: ["latestSeq"] }],
  first: (rows) => drawnQuery(rows, THREADS_FIRST_DRAWN),
  drawn: () => undefined,
};

function lowestOf(threads: readonly ThreadRow[]): number | undefined {
  return threads.length === 0 ? undefined : Math.min(...threads.map((thread) => thread.latestSeq));
}

function highestOf(threads: readonly ThreadRow[]): number | undefined {
  return threads.length === 0 ? undefined : Math.max(...threads.map((thread) => thread.latestSeq));
}

function aboveGap(
  threads: readonly PooledManagerThread[],
  gap: ThreadsGap | undefined,
): readonly PooledManagerThread[] {
  return gap === undefined ? threads : threads.filter((thread) => thread.latestSeq >= gap.above);
}

function fullPage(answered: readonly ThreadRow[]): boolean {
  return answered.length > MANAGER_THREADS_PAGE;
}

function doneAfterWhole(marks: ThreadMarks, floor: number, below: number | undefined): boolean {
  return floor === Number.NEGATIVE_INFINITY || (marks.done === true && below === undefined);
}

function wholeLanding(
  kept: readonly PooledManagerThread[],
  answered: readonly ThreadRow[],
  marks: ThreadMarks,
  next: string | undefined,
): Landing {
  const carried = new Set(answered.map((thread) => thread.rootMessageId));
  const floor = fullPage(answered) ? (lowestOf(answered) ?? 0) : Number.NEGATIVE_INFINITY;
  const left = kept.filter((thread) => !carried.has(thread.rootMessageId));
  const gone = left.filter((thread) => thread.latestSeq >= floor);
  const below = highestOf(left.filter((thread) => thread.latestSeq < floor));

  return {
    gone: gone.map((thread) => thread.rootMessageId),
    marks: {
      ...(next === undefined ? undefined : { cursor: next }),
      ...(below === undefined ? undefined : { gap: { below, above: floor } }),
      ...(doneAfterWhole(marks, floor, below) ? { done: true } : undefined),
    },
  };
}

function pageLanding(
  kept: readonly PooledManagerThread[],
  answered: readonly ThreadRow[],
  marks: ThreadMarks,
  before: number,
): Landing {
  const carried = new Set(answered.map((thread) => thread.rootMessageId));
  const full = fullPage(answered);
  const floor = full ? (lowestOf(answered) ?? before) : Number.NEGATIVE_INFINITY;

  const gone = kept.filter(
    (thread) =>
      thread.latestSeq >= floor && thread.latestSeq < before && !carried.has(thread.rootMessageId),
  );

  const { gap, done: _done, ...rest } = marks;

  const stillGap =
    gap !== undefined && floor > gap.below ? { below: gap.below, above: floor } : undefined;

  return {
    gone: gone.map((thread) => thread.rootMessageId),
    marks: {
      ...rest,
      ...(stillGap === undefined ? undefined : { gap: stillGap }),
      ...(full ? undefined : { done: true }),
    },
  };
}

function cappedLanding(
  kept: readonly PooledManagerThread[],
  marks: ThreadMarks,
): Landing | undefined {
  if (kept.length <= THREADS_KEPT) return undefined;
  const newest = kept.toSorted((one, other) => other.latestSeq - one.latestSeq);
  const left = newest.slice(0, THREADS_KEPT);
  const cut = lowestOf(left) ?? 0;
  const { gap, done: _done, ...rest } = marks;

  return {
    gone: newest.slice(THREADS_KEPT).map((thread) => thread.rootMessageId),
    marks: { ...rest, ...(gap !== undefined && gap.above > cut ? { gap } : undefined) },
  };
}

function pooledOf(threads: readonly ThreadRow[]): readonly PooledManagerThread[] {
  return threads.map((thread) => ({ ...thread, id: thread.rootMessageId }));
}

function laidOf(rows: ThreadRows, gone: readonly string[]): LaidMessages {
  return { messages: rows.messages, files: rows.files, gone };
}

function goneOf(read: ManagerThreadsAnswer, part: ThreadRowsPart): readonly string[] {
  return read.queries[part].gone ?? [];
}

function guarded<A>(kept: Effect.Effect<A>, failed: A): Effect.Effect<A> {
  return Effect.catchCause(kept, (cause) =>
    Cause.hasInterruptsOnly(cause)
      ? Effect.failCause(cause)
      : Effect.as(
          Effect.logWarning("Kept Manager threads could not be written", Cause.squash(cause)),
          failed,
        ),
  );
}

export function managerThreadsPool(
  dependencies: ManagerThreadsPoolDependencies,
): Effect.Effect<ManagerThreadsPool, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { pool } = dependencies;
    const scope = yield* Effect.scope;
    const turns = yield* Semaphore.make(1);
    const stands = yield* Semaphore.make(1);
    let stood: Stood | undefined;
    let holds = 0;

    const letGo = Effect.suspend(() => {
      const was = stood;
      stood = undefined;

      return was === undefined ? Effect.void : Scope.close(was.holding, Exit.void);
    });

    const standing = stands.withPermits(1)(
      Effect.uninterruptible(
        Effect.gen(function* () {
          const collection = yield* pool.collection(MANAGER_THREAD);

          if (stood?.collection === collection) return stood;
          yield* letGo;
          const holding = yield* Scope.fork(scope);

          const rows = yield* Scope.provide(holding)(
            pool.stand(MANAGER_THREAD, {
              redraw: () => Effect.void,
              confirmation: () => undefined,
              kept: KEPT_THREADS,
              owns: true,
            }),
          );

          stood = {
            collection,
            rows,
            holding,
            marks: Option.getOrElse(decodeMarks(rows.stored), () => NO_MARKS),
          };

          return stood;
        }),
      ),
    );

    const answered = (held: Stood, rows: readonly PooledManagerThread[], landing: Landing) =>
      Effect.suspend(() => {
        held.marks = landing.marks;

        return held.rows.answer(rows, { gone: landing.gone, cursor: held.marks });
      });

    const landed = (rows: ThreadRows, said: SyncStanding | undefined, read: ManagerThreadsAnswer) =>
      guarded(
        turns.withPermits(1)(
          Effect.gen(function* () {
            const held = yield* standing;
            const next = said?.next === "" ? undefined : said?.next;

            if (said?.past !== undefined && said.past !== "") {
              yield* dependencies.lay(
                laidOf(rows, [...goneOf(read, "messages"), ...goneOf(read, "files")]),
              );
              yield* answered(held, pooledOf(rows.threads), {
                gone: goneOf(read, "threads"),
                marks: { ...held.marks, ...(next === undefined ? undefined : { cursor: next }) },
              });

              return;
            }

            const kept = yield* heldOf(held.collection, undefined);
            yield* dependencies.lay(laidOf(rows, []));
            yield* answered(
              held,
              pooledOf(rows.threads),
              wholeLanding(kept, rows.threads, held.marks, next),
            );
          }),
        ),
        undefined,
      );

    const capped = guarded(
      turns.withPermits(1)(
        Effect.gen(function* () {
          if (holds > 0) return;
          const held = yield* standing;
          const landing = cappedLanding(yield* heldOf(held.collection, undefined), held.marks);

          if (landing !== undefined) yield* answered(held, [], landing);
        }),
      ),
      undefined,
    );

    const forget: ManagerThreadsPool["forget"] = guarded(
      turns.withPermits(1)(
        Effect.gen(function* () {
          const held = yield* standing;

          const gone = (yield* heldOf(held.collection, undefined)).map(
            (thread) => thread.rootMessageId,
          );

          yield* answered(held, [], { gone, marks: NO_MARKS });
          yield* letGo;
        }),
      ),
      undefined,
    );

    const attempt = Effect.gen(function* () {
      const held = yield* standing;
      let gone = false;

      const sealed = (poll: boolean, after: string | undefined, sync: string) =>
        Effect.tap(dependencies.seal({ poll, after, sync, before: undefined }), (answer) =>
          Effect.sync(() => {
            gone = "failure" in answer && answer.gone === true;
          }),
        );

      const first = yield* firstRead(sealed(false, undefined, held.marks.cursor ?? ""));

      if ("failure" in first) {
        if (gone) return yield* Effect.as(forget, false);

        return first.failure !== LIVE_SIGNED_OUT.failure;
      }

      return yield* followTakingRows(
        { poll: (after, _cursor, sync) => sealed(true, after, sync ?? "") },
        first,
        MANAGER_THREAD_ROWS_READ.rows,
        (rows, said, read) => landed(rows, said, read),
      ).pipe(
        Effect.as(true),
        Effect.catch((broken) =>
          broken.reason !== LIVE_GONE
            ? Effect.succeed(true)
            : gone
              ? Effect.as(forget, false)
              : Effect.succeed(false),
        ),
      );
    });

    const beforeOf = (held: Stood) =>
      Effect.map(heldOf(held.collection, undefined), (kept) =>
        held.marks.gap === undefined ? lowestOf(kept) : held.marks.gap.above,
      );

    const pageLanded = (before: number, answer: ManagerThreadsAnswer): Effect.Effect<OlderPage> =>
      guarded(
        turns.withPermits(1)(
          Effect.gen(function* () {
            const held = yield* standing;

            const decoded = decodePage({
              threads: answer.queries.threads.rows ?? [],
              messages: answer.queries.messages.rows ?? [],
              files: answer.queries.files.rows ?? [],
            });

            if (Option.isNone(decoded)) return OLDER_PAGE.FAILED;

            if ((yield* beforeOf(held)) !== before) return OLDER_PAGE.MORE;
            const rows = decoded.value;
            const kept = yield* heldOf(held.collection, undefined);
            const landing = pageLanding(kept, rows.threads, held.marks, before);

            yield* dependencies.lay(laidOf(rows, []));
            yield* answered(held, pooledOf(rows.threads), landing);

            return landing.marks.done === true && landing.marks.gap === undefined
              ? OLDER_PAGE.DONE
              : OLDER_PAGE.MORE;
          }),
        ),
        OLDER_PAGE.FAILED,
      );

    const older: ManagerThreadsPool["older"] = Effect.gen(function* () {
      if (!dependencies.on()) return OLDER_PAGE.DONE;
      const held = yield* standing;

      if (held.marks.done === true && held.marks.gap === undefined) return OLDER_PAGE.DONE;
      const before = yield* beforeOf(held);

      if (before === undefined) return OLDER_PAGE.DONE;

      const answer = yield* dependencies.seal({
        poll: false,
        after: undefined,
        sync: "",
        before: String(before),
      });

      if ("failure" in answer) return OLDER_PAGE.FAILED;
      const page = yield* pageLanded(before, answer);

      yield* capped;

      return page;
    });

    const spared: ManagerThreadsPool["spared"] = (agentId) =>
      guarded(
        Effect.flatMap(standing, (held) =>
          Effect.map(
            heldOf(held.collection, agentId),
            (kept): ReadonlySet<string> => new Set(kept.map((thread) => thread.rootId)),
          ),
        ),
        new Set<string>(),
      );

    const drawn: ManagerThreadsPool["drawn"] = (answer, shows) =>
      Effect.scoped(
        Effect.gen(function* () {
          const held = yield* standing;
          const { collection } = held;

          yield* Effect.acquireRelease(
            Effect.sync(() => {
              holds += 1;
            }),
            () =>
              Effect.suspend(() => {
                holds -= 1;

                return holds > 0 ? Effect.void : capped;
              }),
          );

          if (dependencies.on()) yield* Effect.forkScoped(restarting(attempt));

          const query = yield* Effect.acquireRelease(
            Effect.sync(() =>
              drawnQuery(collection, Math.min(shows ?? THREADS_FIRST_DRAWN, THREADS_KEPT)),
            ),
            (made) => Effect.promise(() => made.cleanup()),
          );

          const moved = yield* Deferred.make<void>();
          let read = false;

          const lay = () => {
            if (!read) return;

            if (pool.standing(MANAGER_THREAD)?.collection !== collection) {
              Deferred.doneUnsafe(moved, Effect.void);

              return;
            }

            answer(
              aboveGap(
                query.toArray.map((row) => rowOf<PooledManagerThread, object>(row)),
                held.marks.gap,
              ),
            );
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
        }),
      );

    return { drawn, older, spared, forget };
  });
}
