import { type Task, taskSchema } from "@repo/features/task-wire";
import type { HeldTask } from "@repo/features/tasks-view";
import {
  type EntityPool,
  type FieldChange,
  fieldKind,
  type RowCollection,
  type RowKind,
  readByField,
  rowOf,
} from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/db";
import { Effect, Schema, type Scope } from "effect";
import type { HeldKeeping, HeldKept } from "./held-kept.js";
import { ownedRows, pooledOrElse } from "./pooled-kept.js";
import { SWITCHED_STORED } from "./sync-switches.js";

const WARMED_TASK = "";

function recordWindow(collection: RowCollection<Task, string>, taskId: string) {
  return createLiveQueryCollection({
    query: (q) => q.from({ row: collection }).where(({ row }) => eq(row.id, taskId)),
    startSync: true,
    gcTime: 0,
  });
}

export const TASK_RECORD: RowKind<Task, FieldChange<Task>> = {
  ...fieldKind<Task>((task) => task.id),
  stored: SWITCHED_STORED.TASK_RECORD,
  byKeys: readByField<Task>("id"),
  indexed: [{ field: (task) => task.id }],
  first: (rows) => recordWindow(rows, WARMED_TASK),
};

const isTask = Schema.is(taskSchema);

const orElse = pooledOrElse("host.taskRecord.pooledUnread");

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
  return Effect.sync(() => {
    const kept = "ephemeral" in beside ? undefined : beside;
    const onDisk = () => pool.standing(TASK_RECORD)?.onDisk === true;

    const pooled = (taskId: string) =>
      Effect.scoped(
        Effect.gen(function* () {
          const { collection } = yield* ownedRows(pool, TASK_RECORD);

          if (!onDisk()) return undefined;

          const found =
            pool.row(TASK_RECORD, taskId) ?? (yield* loadedFromDisk(collection, taskId));

          return isTask(found) ? found : undefined;
        }),
      );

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
          Effect.scoped(
            Effect.gen(function* () {
              if (!("task" in held)) return;
              const { rows } = yield* ownedRows(pool, TASK_RECORD);

              if (!onDisk()) return yield* besideKept(taskId, held);
              yield* rows.answer([held.task], { gone: [] });
              yield* kept?.forget(taskId) ?? Effect.void;
            }),
          ),
          besideKept(taskId, held),
        ),
      forget: (taskId) =>
        Effect.andThen(
          orElse(
            Effect.scoped(
              Effect.gen(function* () {
                const { rows } = yield* ownedRows(pool, TASK_RECORD);

                if (onDisk()) yield* rows.answer([], { gone: [taskId] });
              }),
            ),
            Effect.void,
          ),
          kept?.forget(taskId) ?? Effect.void,
        ),
    };
  });
}
