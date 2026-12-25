import {
  TASK_BLOCK_RELATION,
  TASK_SETTLED,
  type TaskBlockRelation,
} from "@repo/features/task-wire";
import { and, asc, eq, exists, inArray, notInArray, or, type SQL, sql } from "drizzle-orm";
import { Data, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import {
  Database,
  type DatabaseServices,
  queryBuilder,
  readConcurrency,
  type StoreFailure,
} from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { TXID_RETURNING, TxidRowSchema } from "../core/txid.js";
import { task } from "../schemas/task.js";
import { taskBlock } from "../schemas/task-block.js";
import { TASK_PRIVATE_MANAGER_ID, taskReachableBy } from "./workspace-store.js";

export type TaskBlockEffect<A, E = never> = Effect.Effect<A, StoreFailure | E, DatabaseServices>;

export type TaskBlockPair = typeof PairSchema.Type;

export interface TaskBlocks {
  readonly blockedBy: readonly string[];
  readonly blocks: readonly string[];
}

export interface TaskBlockWritten {
  readonly txid?: string;
}

export class TaskBlockSelf extends Data.TaggedError("TaskBlockSelf") {}

export class TaskBlockAcrossWorkspaces extends Data.TaggedError("TaskBlockAcrossWorkspaces") {}

export class TaskBlockCycle extends Data.TaggedError("TaskBlockCycle") {}

const IdRowSchema = Schema.Struct({ id: Schema.String });

const PairSchema = Schema.Struct({ blockerTaskId: Schema.String, blockedTaskId: Schema.String });

const findReachableTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ db: MemberDatabaseSchema, taskId: Schema.String }),
  Result: IdRowSchema,
  execute: ({ db, taskId }) => db.selectTasks({ id: task.id }, eq(task.id, taskId)).limit(1),
});

const lockReachableTasks = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema, taskIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({
    id: Schema.String,
    organizationId: Schema.String,
    privateManagerId: Schema.NullOr(Schema.String),
  }),
  execute: ({ db, taskIds }) =>
    db
      .selectTasks(
        {
          id: task.id,
          organizationId: task.organizationId,
          privateManagerId: TASK_PRIVATE_MANAGER_ID,
        },
        inArray(task.id, taskIds),
      )
      .orderBy(asc(task.id))
      .for("share"),
});

const lockReachableTasksForUpdate = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema, taskIds: Schema.Array(Schema.String) }),
  Result: IdRowSchema,
  execute: ({ db, taskIds }) =>
    db.selectTasks({ id: task.id }, inArray(task.id, taskIds)).orderBy(asc(task.id)).for("update"),
});

const findBlockers = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema, taskId: Schema.String }),
  Result: IdRowSchema,
  execute: ({ db, taskId }) =>
    db
      .selectTasks({ id: task.id }, eq(taskBlock.blockedTaskId, taskId))
      .innerJoin(taskBlock, eq(taskBlock.blockerTaskId, task.id))
      .orderBy(asc(taskBlock.createdAt), asc(taskBlock.blockerTaskId)),
});

const findBlocked = SqlSchema.findAll({
  Request: Schema.Struct({ db: MemberDatabaseSchema, taskId: Schema.String }),
  Result: IdRowSchema,
  execute: ({ db, taskId }) =>
    db
      .selectTasks({ id: task.id }, eq(taskBlock.blockerTaskId, taskId))
      .innerJoin(taskBlock, eq(taskBlock.blockedTaskId, task.id))
      .orderBy(asc(taskBlock.createdAt), asc(taskBlock.blockedTaskId)),
});

const insertBlock = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...PairSchema.fields, now: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ blockerTaskId, blockedTaskId, now }) =>
    Database.use((db) =>
      db
        .insert(taskBlock)
        .values({ blockerTaskId, blockedTaskId, createdAt: now })
        .onConflictDoNothing()
        .returning(TXID_RETURNING),
    ),
});

const findCycle = SqlSchema.findOneOption({
  Request: PairSchema,
  Result: IdRowSchema,
  execute: ({ blockerTaskId, blockedTaskId }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        with recursive downstream(id) as (
          select blocked_task_id from task_block where blocker_task_id = ${blockedTaskId}
          union
          select block.blocked_task_id from task_block block
            join downstream on block.blocker_task_id = downstream.id
        )
        select id::text as id from downstream where id = ${blockerTaskId} limit 1`,
    ),
});

const deleteBlock = SqlSchema.findOneOption({
  Request: PairSchema,
  Result: TxidRowSchema,
  execute: ({ blockerTaskId, blockedTaskId }) =>
    Database.use((db) =>
      db
        .delete(taskBlock)
        .where(
          and(
            eq(taskBlock.blockerTaskId, blockerTaskId),
            eq(taskBlock.blockedTaskId, blockedTaskId),
          ),
        )
        .returning(TXID_RETURNING),
    ),
});

const deleteBlocksOf = SqlSchema.void({
  Request: Schema.String,
  execute: (taskId) =>
    Database.use((db) =>
      db
        .delete(taskBlock)
        .where(or(eq(taskBlock.blockerTaskId, taskId), eq(taskBlock.blockedTaskId, taskId))),
    ),
});

function writtenOf(row: Option.Option<typeof TxidRowSchema.Type>): TaskBlockWritten {
  return Option.match(row, { onNone: () => ({}), onSome: ({ txid }) => ({ txid }) });
}

function lockedPair(
  db: MemberDatabase,
  pair: TaskBlockPair,
): TaskBlockEffect<Option.Option<string>, TaskBlockSelf | TaskBlockAcrossWorkspaces> {
  return Effect.gen(function* () {
    if (pair.blockerTaskId === pair.blockedTaskId) return yield* new TaskBlockSelf();
    const taskIds = [pair.blockerTaskId, pair.blockedTaskId];
    const reached = yield* lockReachableTasks({ db, taskIds });

    if (reached.length !== taskIds.length) return Option.none();
    const [first, second] = reached;

    if (
      first === undefined ||
      first.organizationId !== second?.organizationId ||
      first.privateManagerId !== second.privateManagerId
    ) {
      return yield* new TaskBlockAcrossWorkspaces();
    }

    return Option.some(first.organizationId);
  });
}

export function taskBlockedFor(userId: string): SQL {
  const open = queryBuilder
    .select({ id: task.id })
    .from(task)
    .where(and(notInArray(task.status, [...TASK_SETTLED]), taskReachableBy(userId)));

  return exists(
    queryBuilder
      .select({ one: sql`1` })
      .from(taskBlock)
      .where(and(eq(taskBlock.blockedTaskId, task.id), inArray(taskBlock.blockerTaskId, open))),
  );
}

export function taskBlockIdsFor(userId: string, side: TaskBlockRelation): SQL<string[]> {
  const reached = queryBuilder.select({ id: task.id }).from(task).where(taskReachableBy(userId));

  const [own, other] =
    side === TASK_BLOCK_RELATION.BLOCKED_BY
      ? [taskBlock.blockedTaskId, taskBlock.blockerTaskId]
      : [taskBlock.blockerTaskId, taskBlock.blockedTaskId];

  const ids = queryBuilder
    .select({ id: other })
    .from(taskBlock)
    .where(and(eq(own, task.id), inArray(other, reached)))
    .orderBy(asc(taskBlock.createdAt), asc(other));

  return sql<string[]>`array(${ids})`;
}

export function readTaskBlocks(
  db: MemberDatabase,
  taskId: string,
): TaskBlockEffect<Option.Option<TaskBlocks>> {
  return Effect.gen(function* () {
    const reached = yield* findReachableTask({ db, taskId });

    if (Option.isNone(reached)) return Option.none();

    const { blockers, blocked } = yield* Effect.all(
      { blockers: findBlockers({ db, taskId }), blocked: findBlocked({ db, taskId }) },
      { concurrency: yield* readConcurrency },
    );

    return Option.some({
      blockedBy: blockers.map((row) => row.id),
      blocks: blocked.map((row) => row.id),
    });
  });
}

export function addTaskBlock(
  db: MemberDatabase,
  pair: TaskBlockPair,
): TaskBlockEffect<
  Option.Option<TaskBlockWritten>,
  TaskBlockSelf | TaskBlockAcrossWorkspaces | TaskBlockCycle
> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const workspace = yield* lockedPair(db, pair);

        if (Option.isNone(workspace)) return Option.none();
        yield* client`select pg_advisory_xact_lock(hashtextextended(${workspace.value}, 0))`;

        if (Option.isSome(yield* findCycle(pair))) return yield* new TaskBlockCycle();
        const now = yield* DateTime.nowAsDate;

        return Option.some(writtenOf(yield* insertBlock({ ...pair, now })));
      }),
    ),
  );
}

export function lockTasksForBlocks(
  db: MemberDatabase,
  taskIds: readonly string[],
): TaskBlockEffect<number> {
  return Effect.map(
    lockReachableTasksForUpdate({ db, taskIds: [...new Set(taskIds)] }),
    (rows) => rows.length,
  );
}

export function removeTaskBlock(
  db: MemberDatabase,
  pair: TaskBlockPair,
): TaskBlockEffect<Option.Option<TaskBlockWritten>> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const taskIds = [...new Set([pair.blockerTaskId, pair.blockedTaskId])];
        const reached = yield* lockReachableTasks({ db, taskIds });

        if (reached.length !== taskIds.length) return Option.none();

        return Option.some(writtenOf(yield* deleteBlock(pair)));
      }),
    ),
  );
}

export function leaveTaskBlocks(taskId: string): TaskBlockEffect<void> {
  return deleteBlocksOf(taskId);
}
