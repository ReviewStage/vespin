import {
  DESCRIPTION_HISTORY_BOUNDS,
  type DescriptionRevisionsAnswer,
  descriptionRevisionLineSchema,
  descriptionRevisionSeqSchema,
} from "@repo/features/task-wire";
import {
  type EntityPool,
  ROWS_IN_COLLECTION,
  type RowCollection,
  type RowKind,
  readByField,
  rowOf,
} from "@repo/sync";
import { createLiveQueryCollection, eq } from "@tanstack/db";
import { Effect, Option, Schema, type Scope, Semaphore } from "effect";
import { DEVICE_STORED, TASK_KEPT_READ } from "./device-stored.js";
import { type HeldKeeping, type HeldKept, type HeldKeptStore, keptHeld } from "./held-kept.js";
import { ownedRows, pooledOrElse, preloadedRows, windowRows } from "./pooled-kept.js";

const KEPT_HISTORY = { TASKS: 20, POOLED_TASKS: 40, PAGES: 3 } as const;

const KEPT_MARKS = {
  name: TASK_KEPT_READ.REVISIONS,
  kind: DEVICE_STORED.REVISION.name,
  row: ROWS_IN_COLLECTION,
} as const;

const revisionMarksSchema = Schema.Struct({ opened: Schema.Array(Schema.String) });

type RevisionMarks = typeof revisionMarksSchema.Type;

const NO_MARKS: RevisionMarks = { opened: [] };

const decodeMarks = Schema.decodeUnknownOption(revisionMarksSchema);

const KEPT_REVISIONS_MOST = DESCRIPTION_HISTORY_BOUNDS.PAGE * KEPT_HISTORY.PAGES;

const keptHistorySchema = Schema.Struct({
  revisions: Schema.Array(descriptionRevisionLineSchema).check(
    Schema.isMaxLength(KEPT_REVISIONS_MOST),
  ),
  earlier: Schema.optionalKey(descriptionRevisionSeqSchema),
});

export const pooledRevisionsSchema = Schema.Struct({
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
  stored: DEVICE_STORED.REVISION,
  byKeys: readByField<PooledRevisions>("id"),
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

export function keptHistories(
  store: HeldKeptStore | undefined,
): HeldKeeping<string, DescriptionRevisionsAnswer> {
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
  pool: EntityPool,
  collection: RowCollection<PooledRevisions, string>,
  taskId: string,
): Effect.Effect<PooledRevisions | undefined> {
  return Effect.map(
    windowRows(pool, REVISION, { where: { id: taskId } }, () =>
      revisionsWindow(collection, taskId),
    ),
    (found) => found.find(isPooledRevisions),
  );
}

function keptTaskIds(
  collection: RowCollection<PooledRevisions, string>,
): Effect.Effect<readonly string[]> {
  return Effect.map(
    preloadedRows(() =>
      createLiveQueryCollection({
        query: (q) => q.from({ row: collection }),
        startSync: true,
        gcTime: 0,
      }),
    ),
    (found) => found.map((each) => rowOf<PooledRevisions, object>(each).id),
  );
}

function openedFirst(marks: RevisionMarks, taskId: string) {
  const opened = [taskId, ...marks.opened.filter((each) => each !== taskId)];

  return {
    marks: { opened: opened.slice(0, KEPT_HISTORY.POOLED_TASKS) },
    out: opened.slice(KEPT_HISTORY.POOLED_TASKS),
  };
}

function standRevisions(pool: EntityPool) {
  return Effect.gen(function* () {
    const rows = yield* pool.stand(REVISION, {
      redraw: () => Effect.void,
      confirmation: () => undefined,
      kept: KEPT_MARKS,
      owns: true,
    });

    const marks = decodeMarks(rows.stored);

    return { rows, marks, collection: yield* pool.collection(REVISION) };
  });
}

function markedOf(
  stood: Effect.Success<ReturnType<typeof standRevisions>>,
): Effect.Effect<RevisionMarks> {
  return Effect.gen(function* () {
    if (Option.isSome(stood.marks)) return stood.marks.value;
    const gone = yield* keptTaskIds(stood.collection);

    if (gone.length > 0) yield* stood.rows.answer([], { gone, cursor: NO_MARKS });

    return NO_MARKS;
  });
}

export function pooledRevisions(
  pool: EntityPool,
  beside: HeldKeeping<string, DescriptionRevisionsAnswer>,
): Effect.Effect<HeldKept<string, DescriptionRevisionsAnswer>, never, Scope.Scope> {
  return Effect.gen(function* () {
    const writes = yield* Semaphore.make(1);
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
          const found = held ?? (yield* revisionsOnDisk(pool, collection, taskId));

          return found !== undefined && isPooledRevisions(found) ? historyOfRow(found) : undefined;
        }),
      );

    const pooledKeep = (taskId: string, history: DescriptionRevisionsAnswer) =>
      Effect.scoped(
        Effect.gen(function* () {
          const stood = yield* standRevisions(pool);

          if (!onDisk()) return yield* besideKept(taskId, history);
          const { marks, out } = openedFirst(yield* markedOf(stood), taskId);

          yield* stood.rows.answer([{ id: taskId, ...keptHistoryOf(history) }], {
            gone: out,
            cursor: marks,
          });
          yield* kept?.forget(taskId) ?? Effect.void;
        }),
      );

    const pooledForget = (taskId: string) =>
      Effect.scoped(
        Effect.gen(function* () {
          const stood = yield* standRevisions(pool);

          if (!onDisk()) return;
          const marks = yield* markedOf(stood);

          yield* stood.rows.answer([], {
            gone: [taskId],
            cursor: { opened: marks.opened.filter((each) => each !== taskId) },
          });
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
        writes.withPermits(1)(orElse(pooledKeep(taskId, history), besideKept(taskId, history))),
      forget: (taskId) =>
        writes.withPermits(1)(
          Effect.andThen(
            orElse(pooledForget(taskId), Effect.void),
            kept?.forget(taskId) ?? Effect.void,
          ),
        ),
    };
  });
}
