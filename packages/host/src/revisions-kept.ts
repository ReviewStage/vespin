import {
  DESCRIPTION_HISTORY_BOUNDS,
  type DescriptionRevisionsAnswer,
  descriptionRevisionLineSchema,
  descriptionRevisionSeqSchema,
} from "@repo/features/task-wire";
import { type EntityPool, type RowCollection, type RowKind, rowOf } from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/db";
import { Effect, Schema, type Scope } from "effect";
import { type HeldKeeping, type HeldKept, type HeldKeptStore, keptHeld } from "./held-kept.js";
import { ownedRows, pooledOrElse, preloadedRows } from "./pooled-kept.js";
import { SWITCHED_STORED } from "./sync-switches.js";

const KEPT_HISTORY = { TASKS: 20, PAGES: 3 } as const;

const KEPT_REVISIONS_MOST = DESCRIPTION_HISTORY_BOUNDS.PAGE * KEPT_HISTORY.PAGES;

const keptHistorySchema = Schema.Struct({
  revisions: Schema.Array(descriptionRevisionLineSchema).check(
    Schema.isMaxLength(KEPT_REVISIONS_MOST),
  ),
  earlier: Schema.optionalKey(descriptionRevisionSeqSchema),
});

const pooledRevisionsSchema = Schema.Struct({
  id: Schema.String,
  ...keptHistorySchema.fields,
});

export type PooledRevisions = typeof pooledRevisionsSchema.Type;

const WARMED_TASK = "";

function revisionsWindow(collection: RowCollection<PooledRevisions, string>, taskId: string) {
  return createLiveQueryCollection({
    query: (q) => q.from({ row: collection }).where(({ row }) => eq(row.id, taskId)),
    startSync: true,
    gcTime: 0,
  });
}

export const REVISION: RowKind<PooledRevisions, never> = {
  key: (row) => row.id,
  stored: SWITCHED_STORED.REVISION,
  indexed: [{ field: (row) => row.id }],
  drawn: () => undefined,
  first: (rows) => revisionsWindow(rows, WARMED_TASK),
};

const isPooledRevisions = Schema.is(pooledRevisionsSchema);

const orElse = pooledOrElse("host.revisions.pooledUnread");

function keptHistoryOf({
  revisions,
  earlier,
}: DescriptionRevisionsAnswer): DescriptionRevisionsAnswer {
  const kept = revisions.slice(0, KEPT_REVISIONS_MOST);
  const oldest = kept.at(-1);

  if (kept.length < revisions.length && oldest !== undefined) {
    return { revisions: kept, earlier: oldest.seq };
  }

  return earlier === undefined ? { revisions } : { revisions, earlier };
}

function historyOfRow({ id: _id, ...history }: PooledRevisions) {
  return history satisfies DescriptionRevisionsAnswer;
}

export function keptHistories(store: HeldKeptStore): HeldKept<string, DescriptionRevisionsAnswer> {
  return keptHeld(store, {
    read: "taskHistoryPages",
    version: 1,
    entries: KEPT_HISTORY.TASKS,
    keyOf: (taskId: string) => taskId,
    schema: keptHistorySchema,
    keptOf: keptHistoryOf,
    rowsOf: (kept): DescriptionRevisionsAnswer => kept,
  });
}

function revisionsOnDisk(
  collection: RowCollection<PooledRevisions, string>,
  taskId: string,
): Effect.Effect<PooledRevisions | undefined> {
  return Effect.map(
    preloadedRows(() => revisionsWindow(collection, taskId)),
    (found) => found.map((each) => rowOf<PooledRevisions, object>(each)).find(isPooledRevisions),
  );
}

export function pooledRevisions(
  pool: EntityPool,
  beside: HeldKeeping<string, DescriptionRevisionsAnswer>,
): Effect.Effect<HeldKept<string, DescriptionRevisionsAnswer>, never, Scope.Scope> {
  return Effect.sync(() => {
    const kept = "ephemeral" in beside ? undefined : beside;
    const onDisk = () => pool.standing(REVISION)?.onDisk === true;
    const besideLoaded = (taskId: string) => kept?.loaded(taskId) ?? Effect.undefined;

    const besideKept = (taskId: string, history: DescriptionRevisionsAnswer) =>
      kept?.keep(taskId, history) ?? Effect.void;

    const pooled = (taskId: string) =>
      Effect.scoped(
        Effect.gen(function* () {
          const { collection } = yield* ownedRows(pool, REVISION);

          if (!onDisk()) return undefined;
          const held = pool.row(REVISION, taskId);
          const found = held ?? (yield* revisionsOnDisk(collection, taskId));

          return found !== undefined && isPooledRevisions(found) ? historyOfRow(found) : undefined;
        }),
      );

    return {
      loaded: (taskId) =>
        orElse(
          Effect.flatMap(pooled(taskId), (history) =>
            history !== undefined ? Effect.succeed(history) : besideLoaded(taskId),
          ),
          besideLoaded(taskId),
        ),
      keep: (taskId, history) =>
        orElse(
          Effect.scoped(
            Effect.gen(function* () {
              const { rows } = yield* ownedRows(pool, REVISION);

              if (!onDisk()) return yield* besideKept(taskId, history);
              yield* rows.answer([{ id: taskId, ...keptHistoryOf(history) }], { gone: [] });
              yield* kept?.forget(taskId) ?? Effect.void;
            }),
          ),
          besideKept(taskId, history),
        ),
      forget: (taskId) =>
        Effect.andThen(
          orElse(
            Effect.scoped(
              Effect.gen(function* () {
                const { rows } = yield* ownedRows(pool, REVISION);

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
