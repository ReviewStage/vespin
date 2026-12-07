import type { TaskCallResult } from "@repo/features";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import type { TaskRecordLiveAnswer } from "@repo/features/task-record-live";
import { type Task, taskSchema } from "@repo/features/task-wire";
import { type HeldTask, TASK_CALL_FAILURE, type TaskCallFailure } from "@repo/features/tasks-view";
import type { EntityPool } from "@repo/sync";
import { Effect, Equal, FiberMap, Option, Queue, Schedule, Schema, type Scope } from "effect";
import { type AppHeldTasks, NO_KEYS_HELD } from "./app-state.js";
import {
  type HeldKeeping,
  type HeldKept,
  type HeldKeptStore,
  keptHeld,
  NOT_STORED,
} from "./held-kept.js";
import { type HeldAnswers, heldSlice } from "./live-collection.js";
import {
  confirmWrite,
  FOLLOW_BACKOFF,
  FOLLOW_RESEAL,
  firstRead,
  type LiveFailure,
  type TxWait,
} from "./live-follow.js";
import { followTaskRecord, type RecordedDescription } from "./task-record-follow.js";
import { pooledDescriptions } from "./task-record-kept.js";

const DESCRIPTION_GONE: HeldTask = { gone: true };

const KEPT_DESCRIPTIONS = 40;

const heldTaskSchema = Schema.Union([
  Schema.Struct({ task: taskSchema }),
  Schema.Struct({ gone: Schema.Literal(true) }),
]);

function keptDescriptions(store: HeldKeptStore): HeldKept<string, HeldTask> {
  return keptHeld(store, {
    read: "taskDescription",
    version: 1,
    entries: KEPT_DESCRIPTIONS,
    keyOf: (taskId: string) => taskId,
    schema: heldTaskSchema,
    keptOf: (held: HeldTask) => held,
    rowsOf: (held): HeldTask => held,
  });
}

const OVERTAKEN = "overtaken";

function describedTask(base: Task, recorded: RecordedDescription): Task {
  const {
    fileTypes: _fileTypes,
    agentEdits: _agentEdits,
    lastEdit: _lastEdit,
    sectionEdits: _sectionEdits,
    ...rest
  } = base;

  return {
    ...rest,
    ...recorded.edits,
    description: { ...base.description, body: recorded.body },
    updatedAt: recorded.savedAt,
  };
}

function isGone(held: HeldTask | undefined): boolean {
  return held !== undefined && "gone" in held;
}

interface Followed {
  descriptionSavedAt: number | undefined;
  started: number;
  laid: number;
  txWait: TxWait | undefined;
  confirming: number;
  seen: boolean;
  reachedAgain: boolean;
  recorded: boolean;
  described: RecordedDescription | undefined;
  readonly ask: () => void;
}

function switched<Key, Rows>(
  on: () => boolean,
  pooled: HeldKept<Key, Rows>,
  kept: HeldKeeping<Key, Rows>,
): HeldKeeping<Key, Rows> {
  const legacy = "ephemeral" in kept ? undefined : kept;

  return {
    loaded: (key) =>
      Effect.suspend(() => (on() ? pooled.loaded(key) : (legacy?.loaded(key) ?? Effect.undefined))),
    keep: (key, rows) =>
      Effect.suspend(() =>
        on() ? pooled.keep(key, rows) : (legacy?.keep(key, rows) ?? Effect.void),
      ),
    forget: (key) =>
      Effect.suspend(() => (on() ? pooled.forget(key) : (legacy?.forget(key) ?? Effect.void))),
  };
}

export interface HeldTaskReadsDependencies {
  readonly gate: () => boolean;
  readonly accountId: () => string | undefined;
  readonly open: (taskId: string) => Effect.Effect<TaskCallResult<Task, TaskCallFailure>>;
  readonly recordLive: (
    taskId: string,
    userId: string,
    poll: boolean,
    after: string | undefined,
  ) => Effect.Effect<TaskRecordLiveAnswer | { readonly failure: string }>;
  readonly listed: (task: Task) => Task;
  readonly tell: (held: AppHeldTasks) => void;
  readonly held?: HeldKeptStore | undefined;
  readonly gone?: ((taskId: string) => Effect.Effect<void>) | undefined;
  readonly synced?: { readonly pool: EntityPool; readonly on: () => boolean } | undefined;
}

export interface HeldTaskReads {
  readonly hold: (taskId: string) => Effect.Effect<void, never, Scope.Scope>;
  readonly unfollow: (taskId: string) => Effect.Effect<void>;
  readonly retry: (taskId: string) => Effect.Effect<void>;
  readonly open: Effect.Effect<void>;
  readonly end: Effect.Effect<void>;
  readonly heldTask: (taskId: string) => Task | undefined;
  readonly written: (taskId: string, laid: (held: Task | undefined) => Task | undefined) => void;
  readonly started: (task: Task) => Effect.Effect<void>;
  readonly relisted: () => void;
  readonly confirmed: (taskId: string, txid: string | undefined) => Effect.Effect<void>;
  readonly gone: (taskId: string) => Effect.Effect<void>;
}

export const heldTaskReads = /* @__PURE__ */ Effect.fn("host/heldTaskReads")(function* (
  dependencies: HeldTaskReadsDependencies,
): Effect.fn.Return<HeldTaskReads, never, Scope.Scope> {
  const { gate, synced } = dependencies;
  const followed = new Map<string, Followed>();
  const syncs = () => synced?.on() === true;

  function laidNow(entry: Followed, read: number): boolean {
    if (read < entry.laid) return false;
    entry.laid = read;

    return true;
  }

  function keptCurrent(rows: HeldTask | undefined, entry: Followed): rows is { task: Task } {
    return (
      rows !== undefined &&
      "task" in rows &&
      entry.descriptionSavedAt !== undefined &&
      entry.descriptionSavedAt <= rows.task.updatedAt
    );
  }

  function wanted(taskId: string, entry: Followed, answers: HeldAnswers<HeldTask>): boolean {
    if (!gate() || entry.confirming > 0) return false;
    const rows = held.rowsOf(taskId);

    if (rows === undefined) return true;

    if (answers.kept()) return !syncs() || (entry.recorded && !keptCurrent(rows, entry));

    if (!("task" in rows)) return entry.reachedAgain;

    return entry.descriptionSavedAt !== undefined && entry.descriptionSavedAt > rows.task.updatedAt;
  }

  function foundGone(taskId: string, entry: Followed, answers: HeldAnswers<HeldTask>) {
    return Effect.suspend(() => {
      entry.started += 1;
      entry.laid = entry.started;
      entry.reachedAgain = false;
      answers.answered(DESCRIPTION_GONE);

      return dependencies.gone?.(taskId) ?? Effect.void;
    });
  }

  function readWhereSaved(taskId: string, entry: Followed, answers: HeldAnswers<HeldTask>) {
    const once = Effect.gen(function* () {
      const standing = held.rowsOf(taskId);
      const recorded = syncs() ? entry.described : undefined;

      if (
        recorded !== undefined &&
        standing !== undefined &&
        "task" in standing &&
        recorded.savedAt >= standing.task.updatedAt &&
        gate()
      ) {
        if (recorded.savedAt === standing.task.updatedAt && !answers.kept()) return;
        entry.started += 1;
        entry.laid = entry.started;
        entry.seen = true;
        answers.answered({ task: dependencies.listed(describedTask(standing.task, recorded)) });

        return;
      }

      if (syncs() && answers.kept() && keptCurrent(standing, entry) && gate()) {
        entry.started += 1;
        entry.laid = entry.started;
        entry.seen = true;
        answers.answered({ task: dependencies.listed(standing.task) });

        return;
      }

      if (!wanted(taskId, entry, answers)) return;
      entry.started += 1;
      const read = entry.started;
      const opened = yield* dependencies.open(taskId);

      if (!opened.ok) {
        if (opened.failure !== TASK_CALL_FAILURE.NOT_FOUND) {
          answers.unanswered();

          return yield* Effect.fail(opened.failure);
        }

        const gone = entry.seen || held.rowsOf(taskId) === undefined || answers.kept();

        if (gone && laidNow(entry, read)) yield* foundGone(taskId, entry, answers);

        return;
      }

      const drawn = answers.kept() ? undefined : held.rowsOf(taskId);

      const older =
        drawn !== undefined && "task" in drawn && opened.answer.updatedAt < drawn.task.updatedAt;

      entry.seen = true;

      if (older || !laidNow(entry, read)) return yield* Effect.fail(OVERTAKEN);
      answers.answered({ task: dependencies.listed(opened.answer) });
    });

    return Effect.ignore(
      Effect.retry(once, { schedule: FOLLOW_BACKOFF, while: () => wanted(taskId, entry, answers) }),
    );
  }

  function followRecord(
    taskId: string,
    entry: Followed,
    notFound: Effect.Effect<void>,
  ): Effect.Effect<void> {
    const userId = dependencies.accountId();

    const seal = (
      poll: boolean,
      after?: string,
    ): Effect.Effect<TaskRecordLiveAnswer | LiveFailure> =>
      userId === undefined
        ? Effect.succeed({ ...LIVE_SIGNED_OUT, gone: true })
        : Effect.flatMap(
            dependencies.recordLive(taskId, userId, poll, after),
            (sealed): Effect.Effect<TaskRecordLiveAnswer | LiveFailure> => {
              if (!("failure" in sealed)) return Effect.succeed(sealed);

              const failed: LiveFailure = {
                failure: sealed.failure,
                gone:
                  sealed.failure === TASK_CALL_FAILURE.NOT_FOUND ||
                  sealed.failure === LIVE_SIGNED_OUT.failure,
              };

              return sealed.failure === TASK_CALL_FAILURE.NOT_FOUND
                ? Effect.as(notFound, failed)
                : Effect.succeed(failed);
            },
          );

    const attempt = Effect.gen(function* () {
      const sealed = yield* firstRead(seal(false));

      if ("failure" in sealed) {
        if (!sealed.gone && !entry.recorded && syncs()) {
          entry.recorded = true;
          entry.ask();
        }

        return yield* Effect.fail(sealed);
      }

      entry.seen = true;

      if (isGone(held.rowsOf(taskId))) {
        entry.reachedAgain = true;
        entry.ask();
      }

      let delivered = false;

      yield* followTaskRecord(
        {
          poll: (after) => seal(true, after),
          onTxWait: (wait) => {
            entry.txWait = wait;
          },
        },
        sealed,
        ({ descriptionSavedAt, described }) =>
          Effect.sync(() => {
            delivered = true;
            const first = !entry.recorded;
            entry.recorded = true;
            entry.described = described;

            if (descriptionSavedAt !== undefined) entry.descriptionSavedAt = descriptionSavedAt;

            if (descriptionSavedAt !== undefined || (first && syncs())) entry.ask();
          }),
      ).pipe(Effect.ignore);

      if (!delivered)
        return yield* Effect.fail<LiveFailure>({ failure: TASK_CALL_FAILURE.UNANSWERED });

      return true;
    });

    const followedRecord = attempt.pipe(
      Effect.retry({ schedule: FOLLOW_BACKOFF, while: (why) => why.gone !== true && gate() }),
      Effect.option,
    );

    return Effect.asVoid(
      Effect.repeat(followedRecord, {
        schedule: Schedule.spaced(FOLLOW_RESEAL.FIRST),
        while: (delivered) => Option.isSome(delivered) && gate(),
      }),
    );
  }

  function followDescription(taskId: string, answers: HeldAnswers<HeldTask>) {
    return Effect.scoped(
      Effect.gen(function* () {
        const asked = yield* Queue.sliding<true>(1);

        const entry: Followed = {
          descriptionSavedAt: undefined,
          started: 0,
          laid: 0,
          txWait: undefined,
          confirming: 0,
          seen: false,
          reachedAgain: false,
          recorded: false,
          described: undefined,
          ask: () => {
            Queue.offerUnsafe(asked, true);
          },
        };

        followed.set(taskId, entry);
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            if (followed.get(taskId) === entry) followed.delete(taskId);
          }),
        );
        yield* Effect.forkScoped(
          Effect.forever(Effect.andThen(Queue.take(asked), readWhereSaved(taskId, entry, answers))),
        );
        entry.ask();
        yield* followRecord(
          taskId,
          entry,
          Effect.suspend(() =>
            entry.seen || (syncs() && answers.kept())
              ? foundGone(taskId, entry, answers)
              : Effect.void,
          ),
        );

        return yield* Effect.never;
      }),
    );
  }

  const legacy: HeldKeeping<string, HeldTask> =
    dependencies.held === undefined ? NOT_STORED : keptDescriptions(dependencies.held);

  const kept =
    synced === undefined
      ? legacy
      : switched(syncs, yield* pooledDescriptions(synced.pool, legacy), legacy);

  const held = yield* heldSlice<typeof LIVE_READ.HELD_TASK, string>({
    empty: NO_KEYS_HELD,
    path: (taskId) => [taskId],
    gate,
    follow: followDescription,
    tell: dependencies.tell,
    kept,
    denied: (held) => "gone" in held,
  });

  const holds = yield* FiberMap.make<string>();

  const follow = (taskId: string) =>
    Effect.asVoid(
      FiberMap.run(holds, taskId, Effect.scoped(Effect.andThen(held.hold(taskId), Effect.never)), {
        onlyIfMissing: true,
      }),
    );

  const heldTask = (taskId: string): Task | undefined => {
    const rows = held.rowsOf(taskId);

    return rows !== undefined && "task" in rows ? rows.task : undefined;
  };

  return {
    hold: (taskId) => Effect.andThen(held.hold(taskId), FiberMap.remove(holds, taskId)),
    unfollow: (taskId) => FiberMap.remove(holds, taskId),
    retry: held.retry,
    open: held.open,
    end: held.end,
    heldTask,
    written: (taskId, laid) => {
      const rows = held.rowsOf(taskId);
      const entry = followed.get(taskId);

      if (rows === undefined ? entry === undefined : !("task" in rows)) return;
      const task = laid(heldTask(taskId));

      if (task === undefined) return;

      if (entry !== undefined) {
        entry.started += 1;
        entry.laid = entry.started;
      }

      held.lay(taskId, { task });
    },
    started: (task) =>
      Effect.suspend(() => {
        held.lay(task.id, { task });

        return follow(task.id);
      }),
    relisted: () => {
      for (const taskId of followed.keys()) {
        const task = heldTask(taskId);

        if (task === undefined) continue;
        const listed = dependencies.listed(task);

        if (!Equal.equals(listed, task)) held.lay(taskId, { task: listed });
      }
    },
    gone: (taskId) =>
      Effect.andThen(
        Effect.andThen(
          held.forget(taskId),
          Effect.sync(() => {
            const entry = followed.get(taskId);

            if (entry !== undefined) {
              entry.started += 1;
              entry.laid = entry.started;
            }

            held.lay(taskId, DESCRIPTION_GONE);
          }),
        ),
        Effect.suspend(() => dependencies.gone?.(taskId) ?? Effect.void),
      ),
    confirmed: (taskId, txid) =>
      Effect.suspend(() => {
        const entry = followed.get(taskId);

        if (entry === undefined) return Effect.void;
        entry.confirming += 1;

        return confirmWrite(entry.txWait, txid).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              entry.confirming -= 1;
              entry.ask();
            }),
          ),
        );
      }),
  };
});
