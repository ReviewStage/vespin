import type { TaskCallResult } from "@repo/features";
import { type LIVE_READ, LIVE_SIGNED_OUT } from "@repo/features/live-wire";
import type { TaskRecordLiveAnswer } from "@repo/features/task-record-live";
import { type Task, taskSchema } from "@repo/features/task-wire";
import { type HeldTask, TASK_CALL_FAILURE, type TaskCallFailure } from "@repo/features/tasks-view";
import { Effect, Equal, FiberMap, Option, Queue, Schedule, Schema, type Scope } from "effect";
import { type AppHeldTasks, NO_KEYS_HELD } from "./app-state.js";
import { type HeldKept, type HeldKeptStore, keptHeld, NOT_STORED } from "./held-kept.js";
import { type HeldAnswers, heldSlice } from "./live-collection.js";
import {
  confirmWrite,
  FOLLOW_BACKOFF,
  FOLLOW_RESEAL,
  type LiveFailure,
  type TxWait,
} from "./live-follow.js";
import { followTaskRecord } from "./task-record-follow.js";

/**
 * held-task-reads.ts -- each task's description the windows opened, held per task, so a task opened again draws its description in its first frame.
 *
 * A window holds the description of the task it has open (`LIVE_READ.HELD_TASK`),
 * and the host keeps it followed while any window holds it and among the
 * few let go latest after (`heldSlice`). No live query carries the text: the
 * task's record is followed over the service's held poll
 * (`task-record-follow.ts`), whose description mark moves with each save, and the
 * description is read again where its last save is newer than the copy held. One
 * nothing holds a copy of is read at once, beside the record's first seal.
 *
 * The host's own writes of a task, a rename, a pin, a block, a restore, or
 * the developer's edit, are laid on its description wherever it is held, as the
 * service answered them. A read lands only where both hold: it answers a
 * save at least as new as the copy held, and no write of the task landed
 * since it left, which each task's numbers keep (`laidNow`). Note that the
 * last save alone cannot order a read against a write that leaves it as it
 * stood, a rename's or a pin's, so it would put back the older name or pin.
 * And while the record has not yet carried an edit's transaction, no
 * delivery of it reads the description, so the edit stands until the record shows it.
 *
 * Each description a window opened is kept on disk too, the 40 opened last
 * (`held-kept.ts`), so a launch draws a task's description at once from
 * what the device last read of it, as Slack opens a channel from its local
 * store. A kept copy is read once from the service as its window holds it,
 * whatever its record says, since the copy may be older than any save the
 * record carries, and its fields beside the description too.
 *
 * A task the account no longer reaches, deleted here or by a teammate, or
 * moved out of the account's reach, is gone: a delete the service answered,
 * and a record or a read it answers not found once it answered the task
 * this session, each lay it gone and let go of what the device kept of it,
 * and of its other reads as `gone` asks, so no window draws it from what was
 * held of it before. Note that a task the service never answered may be one
 * a start laid before the service made it, so its not found leaves it as it
 * stands, while a copy kept from an earlier launch is read once and gone on
 * a read's not found.
 */

/** A task the account no longer reaches, as its held description says it. */
const DESCRIPTION_GONE: HeldTask = { gone: true };

/** How many descriptions keep their last read across a launch, the oldest opened let go first. */
const KEPT_DESCRIPTIONS = 40;

/** A held description as it is kept across a launch: the task whole, or that the account no longer reaches it. */
const heldTaskSchema = Schema.Union([
  Schema.Struct({ task: taskSchema }),
  Schema.Struct({ gone: Schema.Literal(true) }),
]);

/** Each task's description kept in `store` across a launch, whole, by the task. */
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

/** Why a read of a description lands nothing: a write landed since it left, or the copy held answers a newer save. */
const OVERTAKEN = "overtaken";

/** Whether `held` says the task is gone. */
function isGone(held: HeldTask | undefined): boolean {
  return held !== undefined && "gone" in held;
}

/** A record the service did not seal, `gone` where the task is no longer the account's or the session another's. */

/** One task's description as its follow stands. */
interface Followed {
  /** When the description was last saved, as the record last delivered it; none before it delivers. */
  descriptionSavedAt: number | undefined;
  /** How many reads of the description started, and the newest of them laid, a write counted as one that started and landed. */
  started: number;
  laid: number;
  /** The record's wait for a write's transaction, once it hands one. */
  txWait: TxWait | undefined;
  /** How many edits wait for the record to carry their transaction. */
  confirming: number;
  /** Whether the service answered the task this follow, its record sealed or its description read, so a not found after it says it is gone rather than not yet made, as a start whose answer was lost is. */
  seen: boolean;
  /** Whether the record sealed again while the description stands gone, as a workspace's access restored does, so the description is read anew. */
  reachedAgain: boolean;
  /** Asks the description read again, where it was saved past the copy held. */
  readonly ask: () => void;
}

export interface HeldTaskReadsDependencies {
  /** Whether the account gate stands open, so a follow may read. */
  readonly gate: () => boolean;
  /** The account signed in now, by its id, which every seal names; none where nobody is. */
  readonly accountId: () => string | undefined;
  /** The task whole, its description among it, as the service holds it now. */
  readonly open: (taskId: string) => Effect.Effect<TaskCallResult<Task, TaskCallFailure>>;
  /** The task's record sealed, or with its rows inline where `poll` asks, held past `after`; why not where the service answered none (`TASK_RECORD_READ`). */
  readonly recordLive: (
    taskId: string,
    userId: string,
    poll: boolean,
    after: string | undefined,
  ) => Effect.Effect<TaskRecordLiveAnswer | { readonly failure: string }>;
  /** `task` with what its row of the list reads laid over it, its name, status, and pin among it; the very task where the list holds no row of it. */
  readonly listed: (task: Task) => Task;
  readonly tell: (held: AppHeldTasks) => void;
  /** Where the account keeps each description a window opened across a launch; none keeps nothing past the session. */
  readonly held?: HeldKeptStore | undefined;
  /** Lets go of the task's other reads, held and kept, as it is found gone, so none of them is drawn again; none lets go of nothing more. */
  readonly gone?: ((taskId: string) => Effect.Effect<void>) | undefined;
}

export interface HeldTaskReads {
  /** Holds `taskId`'s description for the caller's scope, following it unless it stands; the hold a start took (`started`) is handed to it. */
  readonly hold: (taskId: string) => Effect.Effect<void, never, Scope.Scope>;
  /** Lets go the hold a start took of `taskId`'s description, where no window took it over. */
  readonly unfollow: (taskId: string) => Effect.Effect<void>;
  /** Reads `taskId`'s description again at once, as Try again asks. */
  readonly retry: (taskId: string) => Effect.Effect<void>;
  /** Follows every held description anew, as the account gate opening asks. */
  readonly open: Effect.Effect<void>;
  /** Lets every follow go and holds no description: the session ended. The windows' holds stand, for `open`. */
  readonly end: Effect.Effect<void>;
  /** `taskId`'s description as held now; none where none is, or the task is gone. */
  readonly heldTask: (taskId: string) => Task | undefined;
  /**
   * Lays a write's answer of `taskId` where its description is held, as `laid`
   * answers it over the copy held, or none where a read of it is still out;
   * nothing where `laid` answers none. No read that left before it lands.
   */
  readonly written: (taskId: string, laid: (held: Task | undefined) => Task | undefined) => void;
  /** Lays a task this Mac started as held, and holds it until a window takes the hold, so the task opens on its description. */
  readonly started: (task: Task) => Effect.Effect<void>;
  /** Lays what each held task's row of the list now reads over its description. */
  readonly relisted: () => void;
  /** Waits for the edit's transaction to reach `taskId`'s record, no delivery reading its description meanwhile; at once where none is followed. */
  readonly confirmed: (taskId: string, txid: string | undefined) => Effect.Effect<void>;
  /** Lays `taskId` gone and lets go of what was held and kept of it, and of its other reads (`HeldTaskReadsDependencies.gone`), as a delete the service answered asks. */
  readonly gone: (taskId: string) => Effect.Effect<void>;
}

/** Each task's description the windows hold, followed and laid on their app state. */
export const heldTaskReads = /* @__PURE__ */ Effect.fn("host/heldTaskReads")(function* (
  dependencies: HeldTaskReadsDependencies,
): Effect.fn.Return<HeldTaskReads, never, Scope.Scope> {
  const { gate } = dependencies;
  /** Each held task's follow, by the task. */
  const followed = new Map<string, Followed>();

  /** Whether the read numbered `read` is still the newest of `entry`'s to land, which it then is; false where a newer one, or a write, landed first. */
  function laidNow(entry: Followed, read: number): boolean {
    if (read < entry.laid) return false;
    entry.laid = read;

    return true;
  }

  /** Whether `taskId`'s description is to be read: none is held, or only the copy kept from an earlier launch, or the record delivered a save newer than the copy held, and no edit waits on the record. */
  function wanted(taskId: string, entry: Followed, answers: HeldAnswers<HeldTask>): boolean {
    if (!gate() || entry.confirming > 0) return false;
    const rows = held.rowsOf(taskId);

    if (rows === undefined || answers.kept()) return true;

    if (!("task" in rows)) return entry.reachedAgain;

    return entry.descriptionSavedAt !== undefined && entry.descriptionSavedAt > rows.task.updatedAt;
  }

  /** Lays `taskId` gone as its follow found it, no read that left before landing over it, and lets go of its other reads. */
  function foundGone(taskId: string, entry: Followed, answers: HeldAnswers<HeldTask>) {
    return Effect.suspend(() => {
      entry.started += 1;
      entry.laid = entry.started;
      entry.reachedAgain = false;
      answers.answered(DESCRIPTION_GONE);

      return dependencies.gone?.(taskId) ?? Effect.void;
    });
  }

  /**
   * Reads `taskId`'s description where it is wanted, asked again on
   * `FOLLOW_BACKOFF` while it stays wanted after a read that failed or was
   * overtaken, since the record delivers no other move for a mark that stood
   * still. A task the account no longer reaches is gone.
   */
  function readWhereSaved(taskId: string, entry: Followed, answers: HeldAnswers<HeldTask>) {
    const once = Effect.gen(function* () {
      if (!wanted(taskId, entry, answers)) return;
      entry.started += 1;
      const read = entry.started;
      const opened = yield* dependencies.open(taskId);

      if (!opened.ok) {
        if (opened.failure !== TASK_CALL_FAILURE.NOT_FOUND) {
          answers.unanswered();

          return yield* Effect.fail(opened.failure);
        }

        // Note that a task the service no longer finds is gone where it answered the task before, or the copy held is none or an earlier launch's, so a task deleted since is never drawn from it.
        const gone = entry.seen || held.rowsOf(taskId) === undefined || answers.kept();

        if (gone && laidNow(entry, read)) yield* foundGone(taskId, entry, answers);

        return;
      }

      const standing = answers.kept() ? undefined : held.rowsOf(taskId);

      const older =
        standing !== undefined &&
        "task" in standing &&
        opened.answer.updatedAt < standing.task.updatedAt;

      entry.seen = true;

      if (older || !laidNow(entry, read)) return yield* Effect.fail(OVERTAKEN);
      answers.answered({ task: dependencies.listed(opened.answer) });
    });

    return Effect.ignore(
      Effect.retry(once, { schedule: FOLLOW_BACKOFF, while: () => wanted(taskId, entry, answers) }),
    );
  }

  /**
   * Follows `taskId`'s record, each move of its description's last save handed to
   * `entry`. A seal the service did not answer, or a follow that stops
   * before it delivered, is sealed again on `FOLLOW_BACKOFF`; one that
   * delivered and then stopped is sealed again after `FOLLOW_RESEAL.FIRST`,
   * its backoff started over. A task the account no longer reaches, a
   * session that is another's, or a gate that closed ends it, each seal
   * the service no longer finds running `notFound`.
   */
  function followRecord(
    taskId: string,
    entry: Followed,
    notFound: Effect.Effect<void>,
  ): Effect.Effect<void> {
    // The account the follow starts for, which every seal names, so one under another's session is refused as signed out.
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

    /** One seal followed until it stops: whether it delivered, or why it never did. */
    const attempt = Effect.gen(function* () {
      const sealed = yield* seal(false);

      if ("failure" in sealed) return yield* Effect.fail(sealed);
      entry.seen = true;

      // Note that a record sealed again where the description stands gone says the task is reached again, as access restored leaves it, so its description is read anew rather than left gone.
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
        ({ descriptionSavedAt }) =>
          Effect.sync(() => {
            delivered = true;

            if (descriptionSavedAt === undefined) return;
            entry.descriptionSavedAt = descriptionSavedAt;
            entry.ask();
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

  /**
   * Follows `taskId`'s description until it is let go: its record, and a read of
   * its description wherever the record moved it past the copy held, one at a
   * time, an ask meanwhile waiting for the read out. Note that a record
   * the service no longer finds lays the description gone (`foundGone`), as
   * a read it no longer finds does.
   */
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
          Effect.suspend(() => (entry.seen ? foundGone(taskId, entry, answers) : Effect.void)),
        );

        return yield* Effect.never;
      }),
    );
  }

  const held = yield* heldSlice<typeof LIVE_READ.HELD_TASK, string>({
    empty: NO_KEYS_HELD,
    path: (taskId) => [taskId],
    gate,
    follow: followDescription,
    tell: dependencies.tell,
    kept: dependencies.held === undefined ? NOT_STORED : keptDescriptions(dependencies.held),
    // Note that a task the account no longer reaches lets go of what the device kept of it, so it is never drawn again.
    denied: (held) => "gone" in held,
  });

  /** The hold a start took on each task's description, one fiber standing until a window takes it over or the start is taken back. */
  const holds = yield* FiberMap.make<string>();

  const follow = (taskId: string) =>
    Effect.asVoid(
      FiberMap.run(holds, taskId, Effect.scoped(Effect.andThen(held.hold(taskId), Effect.never)), {
        onlyIfMissing: true,
      }),
    );

  /** `taskId`'s description as held now; none where none is, or the task is gone. */
  const heldTask = (taskId: string): Task | undefined => {
    const rows = held.rowsOf(taskId);

    return rows !== undefined && "task" in rows ? rows.task : undefined;
  };

  return {
    // Note that the window's hold is taken before the start's is let go, so the description is never let go between them.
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

      // Note that a write counts as a read that started and landed, so no read that left before it lands over it.
      if (entry !== undefined) {
        entry.started += 1;
        entry.laid = entry.started;
      }

      held.lay(taskId, { task });
    },
    // Note that the task is laid before a window opens it, and held by the host meanwhile, so the window's first frame of it draws its description; the window's own hold then joins this one, and its letting go lets the description go.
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
    // Note that the description is forgotten for the session before it is laid gone, so no keep after it, a window's let-go among them, writes back what was deleted.
    gone: (taskId) =>
      Effect.andThen(
        Effect.andThen(
          held.forget(taskId),
          Effect.sync(() => {
            const entry = followed.get(taskId);

            // Note that a read that left before the delete counts as overtaken, so it never lays the deleted task back.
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
