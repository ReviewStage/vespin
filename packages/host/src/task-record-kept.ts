import { type Task, taskSchema } from "@repo/features/task-wire";
import type { HeldTask } from "@repo/features/tasks-view";
import { failureKind, reportUnexpected } from "@repo/runtime/effect";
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
import { Cause, Effect, Schema, Scope, Semaphore } from "effect";
import type { HeldKeeping, HeldKept } from "./held-kept.js";
import { SWITCHED_STORED } from "./sync-switches.js";

const TASK_RECORD: RowKind<Task, never> = {
  key: (task) => task.id,
  stored: SWITCHED_STORED.TASK_RECORD,
  indexed: [(task) => task.id],
  drawn: () => undefined,
};

const isTask = Schema.is(taskSchema);

const POOLED_UNREAD = "host.taskRecord.pooledUnread";

interface Stood {
  readonly collection: RowCollection<Task, string>;
  readonly rows: HeldRows<Task>;
}

function orElse<Value>(
  pooled: Effect.Effect<Value>,
  beside: Effect.Effect<Value>,
): Effect.Effect<Value> {
  return Effect.catchCause(pooled, (cause) =>
    Cause.hasInterruptsOnly(cause)
      ? Effect.failCause(cause)
      : Effect.andThen(
          reportUnexpected(POOLED_UNREAD, { cause: failureKind(Cause.squash(cause)) }),
          beside,
        ),
  );
}

function loadedFromDisk(
  collection: RowCollection<Task, string>,
  taskId: string,
): Effect.Effect<Task | undefined> {
  return Effect.scoped(
    Effect.gen(function* () {
      const query = yield* Effect.acquireRelease(
        Effect.sync(() =>
          createLiveQueryCollection({
            query: (q) => q.from({ task: collection }).where(({ task }) => eq(task.id, taskId)),
            startSync: true,
            gcTime: 0,
          }),
        ),
        (made) => Effect.promise(() => made.cleanup()),
      );

      yield* Effect.promise(() => query.preload());
      const [found] = query.toArray;

      return found === undefined ? undefined : rowOf<Task, object>(found);
    }),
  );
}

export function pooledDescriptions(
  pool: EntityPool,
  beside: HeldKeeping<string, HeldTask>,
): Effect.Effect<HeldKept<string, HeldTask>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const turns = yield* Semaphore.make(1);
    let stood: Stood | undefined;
    const kept = "ephemeral" in beside ? undefined : beside;

    const standing = turns.withPermits(1)(
      Effect.gen(function* () {
        const collection = yield* pool.collection(TASK_RECORD);

        if (stood?.collection === collection) return stood;

        const rows = yield* Scope.provide(scope)(
          pool.stand(TASK_RECORD, {
            redraw: () => Effect.void,
            confirmation: () => undefined,
            kept: ephemeral(NOT_KEPT.POOL),
            owns: true,
          }),
        );

        stood = { collection, rows };

        return stood;
      }),
    );

    const onDisk = () => pool.standing(TASK_RECORD)?.onDisk === true;

    const pooled = (taskId: string) =>
      Effect.gen(function* () {
        const { collection } = yield* standing;

        if (!onDisk()) return undefined;
        const found = pool.row(TASK_RECORD, taskId) ?? (yield* loadedFromDisk(collection, taskId));

        return isTask(found) ? found : undefined;
      });

    const besideLoaded = (taskId: string) => kept?.loaded(taskId) ?? Effect.undefined;
    const besideKept = (taskId: string, held: HeldTask) => kept?.keep(taskId, held) ?? Effect.void;

    return {
      loaded: (taskId) =>
        orElse(
          Effect.flatMap(pooled(taskId), (task) =>
            task !== undefined ? Effect.succeed({ task }) : besideLoaded(taskId),
          ),
          besideLoaded(taskId),
        ),
      keep: (taskId, held) =>
        orElse(
          Effect.gen(function* () {
            if (!("task" in held)) return;
            const { rows } = yield* standing;

            if (!onDisk()) return yield* besideKept(taskId, held);
            yield* rows.answer([held.task], { gone: [] });
          }),
          besideKept(taskId, held),
        ),
      forget: (taskId) =>
        Effect.andThen(
          orElse(
            Effect.gen(function* () {
              const { rows } = yield* standing;

              if (onDisk()) yield* rows.answer([], { gone: [taskId] });
            }),
            Effect.void,
          ),
          kept?.forget(taskId) ?? Effect.void,
        ),
    };
  });
}
