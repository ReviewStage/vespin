import { LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import { MANAGER_THREADS_PAGE, threadClaimsReader } from "@repo/features/manager-threads-live";
import { MANAGER_THREAD_ROWS_READ } from "@repo/features/messages-live";
import {
  type EntityPool,
  type HeldRows,
  type ROW_GONE,
  ROWS_IN_COLLECTION,
  type RowCollection,
  type RowKind,
  readByField,
  rowOf,
} from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/db";
import { Cause, Deferred, Effect, Exit, Option, Schema, Scope, Semaphore } from "effect";
import { CHAT_KEPT_READ, DEVICE_STORED } from "./device-stored.js";
import {
  brokenBy,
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
import type { LaidMessages } from "./messages-pool.js";
import { OLDER_PAGE, type OlderPage, PAGE_UNKEPT } from "./pool-rows.js";
import { preloadedRows } from "./pooled-kept.js";
import { type DrawnThread, type ThreadsAnswered, threadsDrawn } from "./threads-drawn.js";

const THREADS_KEPT = 200;

const THREADS_FIRST_DRAWN = 50;

const SYNC_ID = /^\d+$/u;

const threadMarksSchema = Schema.Struct({
  cursor: Schema.optionalKey(Schema.String),
  floor: Schema.optionalKey(Schema.Number),
  done: Schema.optionalKey(Schema.Boolean),
});

type ThreadMarks = typeof threadMarksSchema.Type;

const NO_MARKS: ThreadMarks = {};

const decodeMarks = Schema.decodeUnknownOption(threadMarksSchema);

const decodePage = Schema.decodeUnknownOption(MANAGER_THREAD_ROWS_READ.rows);

const KEPT_THREADS = {
  name: CHAT_KEPT_READ.MANAGER_THREADS,
  kind: DEVICE_STORED.MANAGER_THREAD.name,
  row: ROWS_IN_COLLECTION,
} as const;

type ThreadRows = typeof MANAGER_THREAD_ROWS_READ.rows.Type;

type ThreadRowsPart = keyof (typeof MANAGER_THREAD_ROWS_READ)["parts"] & string;

type ThreadRow = ThreadRows["threads"][number];

type Kept = RowCollection<PooledManagerThread, string>;

interface Stood {
  readonly collection: Kept;
  readonly rows: HeldRows<PooledManagerThread>;
  readonly holding: Scope.Closeable;
  marks: ThreadMarks;
}

interface Landing {
  readonly gone: readonly string[];
  readonly marks: ThreadMarks;
}

function heldOf(
  collection: Kept,
  agentId: string | undefined,
): Effect.Effect<readonly PooledManagerThread[]> {
  return Effect.map(
    preloadedRows(() =>
      createLiveQueryCollection({
        query: (q) =>
          agentId === undefined
            ? q.from({ thread: collection })
            : q.from({ thread: collection }).where(({ thread }) => eq(thread.agentId, agentId)),
        startSync: true,
        gcTime: 0,
      }),
    ),
    (rows) => rows.map((row) => rowOf<PooledManagerThread, object>(row)),
  );
}

function drawnQuery(collection: Kept, shows: number) {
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

function lowestOf(threads: readonly ThreadRow[]): number | undefined {
  return threads.length === 0 ? undefined : Math.min(...threads.map((thread) => thread.latestSeq));
}

function confirmed(
  threads: readonly PooledManagerThread[],
  marks: ThreadMarks,
  claimed: Set<string>,
): readonly PooledManagerThread[] {
  const { floor } = marks;

  for (const thread of threads) if (threadClaimsReader(thread)) claimed.add(thread.id);

  return marks.done === true || floor === undefined
    ? threads
    : threads.filter((thread) => thread.latestSeq >= floor || claimed.has(thread.id));
}

function fullPage(answered: readonly ThreadRow[]): boolean {
  return answered.length > MANAGER_THREADS_PAGE;
}

function pagedFloorOf(answered: readonly ThreadRow[]): number | undefined {
  const newest = answered.toSorted((one, other) => other.latestSeq - one.latestSeq);

  return lowestOf(
    newest.filter((thread, rank) => rank <= MANAGER_THREADS_PAGE || !threadClaimsReader(thread)),
  );
}

function idsOf(threads: readonly ThreadRow[]): readonly string[] {
  return threads.map((thread) => thread.rootMessageId);
}

function wholeLanding(
  kept: readonly PooledManagerThread[],
  answered: readonly ThreadRow[],
  next: string | undefined,
): Landing {
  const carried = new Set(idsOf(answered));
  const floor = fullPage(answered) ? pagedFloorOf(answered) : undefined;
  const left = kept.filter((thread) => !carried.has(thread.rootMessageId));
  const cursor = next === undefined ? undefined : { cursor: next };

  if (floor === undefined) return { gone: idsOf(left), marks: { ...cursor, done: true } };

  return {
    gone: idsOf(left.filter((thread) => thread.latestSeq >= floor || threadClaimsReader(thread))),
    marks: { ...cursor, floor },
  };
}

function pageLanding(
  kept: readonly PooledManagerThread[],
  answered: readonly ThreadRow[],
  marks: ThreadMarks,
  before: number,
): Landing {
  const carried = new Set(idsOf(answered));
  const floor = fullPage(answered) ? lowestOf(answered) : undefined;
  const cursor = marks.cursor === undefined ? undefined : { cursor: marks.cursor };

  const below = kept.filter(
    (thread) => thread.latestSeq < before && !carried.has(thread.rootMessageId),
  );

  if (floor === undefined) return { gone: idsOf(below), marks: { ...cursor, done: true } };

  return {
    gone: idsOf(below.filter((thread) => thread.latestSeq >= floor)),
    marks: { ...cursor, floor },
  };
}

function cappedLanding(
  kept: readonly PooledManagerThread[],
  marks: ThreadMarks,
): Landing | undefined {
  if (kept.length <= THREADS_KEPT) return undefined;
  const newest = kept.toSorted((one, other) => other.latestSeq - one.latestSeq);
  const cut = lowestOf(newest.slice(0, THREADS_KEPT)) ?? 0;
  const cursor = marks.cursor === undefined ? undefined : { cursor: marks.cursor };

  return {
    gone: idsOf(newest.slice(THREADS_KEPT).filter((thread) => !threadClaimsReader(thread))),
    marks: { ...cursor, floor: Math.max(marks.floor ?? cut, cut) },
  };
}

function pooledOf(threads: readonly ThreadRow[]): readonly PooledManagerThread[] {
  return threads.map((thread) => ({ ...thread, id: thread.rootMessageId }));
}

function goneOf(read: ManagerThreadsAnswer, part: ThreadRowsPart): readonly string[] {
  return read.queries[part].gone ?? [];
}

function pageAtOf(read: ManagerThreadsAnswer): bigint | undefined {
  const next = read.queries.threads.sync?.next;

  return next !== undefined && SYNC_ID.test(next) ? BigInt(next) : undefined;
}

function laidOf(
  rows: ThreadRows,
  read: ManagerThreadsAnswer | undefined,
  at: bigint | undefined,
): LaidMessages {
  return {
    messages: rows.messages,
    files: rows.files,
    goneMessages: read === undefined ? [] : goneOf(read, "messages"),
    goneFiles: read === undefined ? [] : goneOf(read, "files"),
    at,
  };
}

function decodedPage(answer: ManagerThreadsAnswer): Option.Option<ThreadRows> {
  return decodePage({
    threads: answer.queries.threads.rows ?? [],
    messages: answer.queries.messages.rows ?? [],
    files: answer.queries.files.rows ?? [],
  });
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

export type PooledManagerThread = ThreadRow & { readonly id: string };

export type DrawnManagerThread = DrawnThread<PooledManagerThread>;

export type ManagerThreadChange = (
  thread: PooledManagerThread,
) => PooledManagerThread | typeof ROW_GONE;

export const MANAGER_THREAD: RowKind<PooledManagerThread, ManagerThreadChange> = {
  key: (thread) => thread.id,
  stored: DEVICE_STORED.MANAGER_THREAD,
  byKeys: readByField<PooledManagerThread>("id"),
  indexed: [{ field: (thread) => thread.agentId, after: ["latestSeq"] }],
  first: (rows) => drawnQuery(rows, THREADS_FIRST_DRAWN),
  drawn: (change, thread) => (thread === undefined ? undefined : change(thread)),
};

export function pooledThread(
  pool: EntityPool,
  agentId: string,
  rootId: string,
): PooledManagerThread | undefined {
  return pool
    .standing(MANAGER_THREAD)
    ?.collection.toArray.find((thread) => thread.agentId === agentId && thread.rootId === rootId);
}

export type ManagerThreadsAnswer = SealedRead<ThreadRowsPart>;

export interface ManagerThreadsSeal {
  readonly poll: boolean;
  readonly after: string | undefined;
  readonly sync: string | undefined;
  readonly before: string | undefined;
}

export interface ManagerThreadsPoolDependencies {
  readonly pool: EntityPool;
  readonly seal: (asked: ManagerThreadsSeal) => Effect.Effect<ManagerThreadsAnswer | LiveFailure>;
  readonly lay: (laid: LaidMessages) => Effect.Effect<void>;
  readonly messagesStood: Effect.Effect<void>;
}

export interface ManagerThreadsPool {
  readonly drawn: (
    answered: ThreadsAnswered<DrawnManagerThread>,
    shows?: number,
  ) => Effect.Effect<void>;
  readonly older: Effect.Effect<OlderPage>;
  readonly spared: (agentId: string) => Effect.Effect<ReadonlySet<string>>;
  readonly forget: Effect.Effect<void>;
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
    let generation = 0;
    let firstWhole = yield* Deferred.make<boolean>();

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
            yield* dependencies.lay(laidOf(rows, read, syncIdOf(said)));

            if (said?.past !== undefined && said.past !== "") {
              yield* answered(held, pooledOf(rows.threads), {
                gone: goneOf(read, "threads"),
                marks: { ...held.marks, ...(next === undefined ? undefined : { cursor: next }) },
              });

              return;
            }

            generation += 1;
            const kept = yield* heldOf(held.collection, undefined);
            yield* answered(held, pooledOf(rows.threads), wholeLanding(kept, rows.threads, next));
            Deferred.doneUnsafe(firstWhole, Effect.succeed(true));
          }),
        ),
        undefined,
      );

    const trimmed = guarded(
      turns.withPermits(1)(
        Effect.gen(function* () {
          const held = yield* standing;
          const landing = cappedLanding(yield* heldOf(held.collection, undefined), held.marks);

          if (landing !== undefined) yield* answered(held, [], landing);
        }),
      ),
      undefined,
    );

    const capped = Effect.suspend(() => (holds > 0 ? Effect.void : trimmed));

    const forget: ManagerThreadsPool["forget"] = guarded(
      turns.withPermits(1)(
        Effect.gen(function* () {
          const held = yield* standing;
          const gone = (yield* heldOf(held.collection, undefined)).map((thread) => thread.id);
          generation += 1;
          Deferred.doneUnsafe(firstWhole, Effect.succeed(false));
          firstWhole = yield* Deferred.make<boolean>();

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
        landed,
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

    const pageLanded = (
      asked: { readonly before: number; readonly generation: number },
      answer: ManagerThreadsAnswer,
    ): Effect.Effect<OlderPage> =>
      guarded(
        turns.withPermits(1)(
          Effect.gen(function* () {
            const held = yield* standing;
            const decoded = decodedPage(answer);

            if (Option.isNone(decoded)) return { unread: brokenBy(ROW_UNDECODED) };

            if (generation !== asked.generation || held.marks.floor !== asked.before)
              return OLDER_PAGE.MORE;
            const rows = decoded.value;
            const kept = yield* heldOf(held.collection, undefined);
            const landing = pageLanding(kept, rows.threads, held.marks, asked.before);

            yield* dependencies.lay(laidOf(rows, undefined, pageAtOf(answer)));
            yield* answered(held, pooledOf(rows.threads), landing);

            return landing.marks.done === true ? OLDER_PAGE.DONE : OLDER_PAGE.MORE;
          }),
        ),
        PAGE_UNKEPT,
      );

    const older: ManagerThreadsPool["older"] = Effect.gen(function* () {
      const unread = yield* standing;

      if (unread.marks.cursor === undefined && unread.marks.done !== true) {
        const whole = yield* Deferred.await(firstWhole);

        if (!whole) return { unread: brokenBy(LIVE_GONE) };
      }

      const held = yield* standing;
      const before = held.marks.done === true ? undefined : held.marks.floor;

      if (before === undefined) return OLDER_PAGE.DONE;
      const asked = { before, generation };

      const answer = yield* dependencies.seal({
        poll: false,
        after: undefined,
        sync: "",
        before: String(before),
      });

      if ("failure" in answer) return { unread: liveFailureFacts(answer) };
      const page = yield* pageLanded(asked, answer);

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
          const claimed = new Set<string>();

          if (holds === 0) yield* Effect.forkScoped(trimmed);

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

          yield* Effect.forkScoped(
            Effect.ensuring(
              restarting(attempt),
              Effect.sync(() => Deferred.doneUnsafe(firstWhole, Effect.succeed(false))),
            ),
          );

          yield* dependencies.messagesStood;
          yield* threadsDrawn({
            pool,
            kind: MANAGER_THREAD,
            collection: held.collection,
            query: Effect.acquireRelease(
              Effect.sync(() =>
                drawnQuery(held.collection, Math.min(shows ?? THREADS_FIRST_DRAWN, THREADS_KEPT)),
              ),
              (made) => Effect.promise(() => made.cleanup()),
            ),
            confirmed: (threads) => confirmed(threads, held.marks, claimed),
            answer,
          });
        }),
      );

    return { drawn, older, spared, forget };
  });
}
