import { type Task, taskSchema } from "@repo/features/task-wire";
import type { HeldTask } from "@repo/features/tasks-view";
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
import { Effect, Schema, Scope, Semaphore } from "effect";
import type { HeldKeeping, HeldKept } from "./held-kept.js";
import { SWITCHED_STORED } from "./sync-switches.js";

export const TASK_RECORD: RowKind<Task, never> = {
  key: (task) => task.id,
  stored: SWITCHED_STORED.TASK_RECORD,
  indexed: [(task) => task.id],
  drawn: () => undefined,
};

const isTask = Schema.is(taskSchema);

interface Stood {
  readonly collection: RowCollection<Task, string>;
  readonly rows: HeldRows<Task>;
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

        const found =
          pool.row(TASK_RECORD, taskId) ??
          (onDisk() ? yield* loadedFromDisk(collection, taskId) : undefined);

        return found !== undefined && isTask(found) ? found : undefined;
      });

    return {
      loaded: (taskId) =>
        Effect.flatMap(pooled(taskId), (task) =>
          task !== undefined
            ? Effect.succeed({ task })
            : (kept?.loaded(taskId) ?? Effect.undefined),
        ),
      keep: (taskId, held) =>
        Effect.gen(function* () {
          if (!("task" in held)) return;
          const { rows } = yield* standing;
          yield* rows.answer([held.task], { gone: [] });

          if (!onDisk()) yield* kept?.keep(taskId, held) ?? Effect.void;
        }),
      forget: (taskId) =>
        Effect.gen(function* () {
          const { rows } = yield* standing;
          yield* rows.answer([], { gone: [taskId] });
          yield* kept?.forget(taskId) ?? Effect.void;
        }),
    };
  });
}
