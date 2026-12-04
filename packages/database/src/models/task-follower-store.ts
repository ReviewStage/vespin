import { and, asc, eq, exists, inArray, sql } from "drizzle-orm";
import { Data, DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { CURRENT_TXID, TxidRowSchema } from "../core/txid.js";
import { member, user } from "../schemas/auth.js";
import { task } from "../schemas/task.js";
import { taskFollower } from "../schemas/task-follower.js";
import { InstantColumnSchema } from "./columns.js";
import { reachableTask, taskReachableBy } from "./workspace-store.js";

export type TaskFollowerEffect<A, E = never> = Effect.Effect<A, StoreFailure | E, DatabaseServices>;

export class TaskFollowerIsAssignee extends Data.TaggedError("TaskFollowerIsAssignee") {}

export interface TaskFollower {
  readonly userId: string;
  readonly assignee: boolean;
  readonly machines: boolean;
  readonly followedAt: number;
}

export interface NamedTaskFollower extends TaskFollower {
  readonly name: string;
}

export interface TaskFollowersWritten {
  readonly followers: readonly TaskFollower[];
  readonly txid?: string;
}

const KeySchema = Schema.Struct({ taskId: Schema.String, userId: Schema.String });

const FollowerRowSchema = Schema.Struct({
  userId: Schema.String,
  assignee: Schema.Boolean,
  machines: Schema.Boolean,
  followedAt: InstantColumnSchema,
});

const IdRowSchema = Schema.Struct({ id: Schema.String });

const ReachedRowSchema = Schema.Struct({
  id: Schema.String,
  assigneeId: Schema.NullOr(Schema.String),
});

function memberOfTaskWorkspace(userId: string | typeof taskFollower.userId) {
  return exists(
    queryBuilder
      .select({ one: member.id })
      .from(member)
      .where(and(eq(member.userId, userId), eq(member.organizationId, task.organizationId))),
  );
}

const findReachableTask = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: ReachedRowSchema,
  execute: ({ taskId, userId }) =>
    Database.use((db) =>
      db
        .select({ id: task.id, assigneeId: task.assigneeId })
        .from(task)
        .where(reachableTask(userId, taskId))
        .limit(1),
    ),
});

const lockReachableTask = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: ReachedRowSchema,
  execute: ({ taskId, userId }) =>
    Database.use((db) =>
      db
        .select({ id: task.id, assigneeId: task.assigneeId })
        .from(task)
        .where(reachableTask(userId, taskId))
        .limit(1)
        .for("update"),
    ),
});

const findFollowableTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...KeySchema.fields, followerId: Schema.String }),
  Result: IdRowSchema,
  execute: ({ taskId, userId, followerId }) =>
    Database.use((db) =>
      db
        .select({ id: task.id })
        .from(task)
        .where(and(reachableTask(userId, taskId), memberOfTaskWorkspace(followerId)))
        .limit(1),
    ),
});

const findFollowers = SqlSchema.findAll({
  Request: Schema.String,
  Result: FollowerRowSchema,
  execute: (taskId) =>
    Database.use((db) =>
      db
        .select({
          userId: taskFollower.userId,
          assignee: sql<boolean>`coalesce(${task.assigneeId} = ${taskFollower.userId}, false)`,
          machines: taskFollower.machines,
          followedAt: taskFollower.createdAt,
        })
        .from(taskFollower)
        .innerJoin(task, eq(task.id, taskFollower.taskId))
        .where(and(eq(taskFollower.taskId, taskId), memberOfTaskWorkspace(taskFollower.userId)))
        .orderBy(asc(taskFollower.createdAt), asc(taskFollower.userId)),
    ),
});

const findNamedFollowers = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, taskIds: Schema.Array(Schema.String) }),
  Result: Schema.Struct({
    ...FollowerRowSchema.fields,
    taskId: Schema.String,
    name: Schema.String,
  }),
  execute: ({ userId, taskIds }) =>
    Database.use((db) =>
      db
        .select({
          taskId: taskFollower.taskId,
          userId: taskFollower.userId,
          name: user.name,
          assignee: sql<boolean>`coalesce(${task.assigneeId} = ${taskFollower.userId}, false)`,
          machines: taskFollower.machines,
          followedAt: taskFollower.createdAt,
        })
        .from(taskFollower)
        .innerJoin(task, eq(task.id, taskFollower.taskId))
        .innerJoin(user, eq(user.id, taskFollower.userId))
        .where(
          and(
            inArray(taskFollower.taskId, [...taskIds]),
            taskReachableBy(userId),
            memberOfTaskWorkspace(taskFollower.userId),
          ),
        )
        .orderBy(asc(taskFollower.createdAt), asc(taskFollower.userId)),
    ),
});

const findFollowedTasks = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, organizationId: Schema.String }),
  Result: IdRowSchema,
  execute: ({ userId, organizationId }) =>
    Database.use((db) =>
      db
        .select({ id: taskFollower.taskId })
        .from(taskFollower)
        .innerJoin(task, eq(task.id, taskFollower.taskId))
        .where(
          and(
            eq(taskFollower.userId, userId),
            eq(task.organizationId, organizationId),
            taskReachableBy(userId),
          ),
        )
        .orderBy(asc(taskFollower.createdAt), asc(taskFollower.taskId)),
    ),
});

const insertFollower = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...KeySchema.fields, machines: Schema.Boolean, now: Schema.Date }),
  Result: TxidRowSchema,
  execute: ({ taskId, userId, machines, now }) =>
    Database.use((db) =>
      db
        .insert(taskFollower)
        .values({ taskId, userId, machines, createdAt: now })
        .onConflictDoNothing()
        .returning({ txid: CURRENT_TXID }),
    ),
});

const upsertFollowerMachinesOn = SqlSchema.void({
  Request: Schema.Struct({ ...KeySchema.fields, now: Schema.Date }),
  execute: ({ taskId, userId, now }) =>
    Database.use((db) =>
      db
        .insert(taskFollower)
        .values({ taskId, userId, machines: true, createdAt: now })
        .onConflictDoUpdate({
          target: [taskFollower.taskId, taskFollower.userId],
          set: { machines: true },
        }),
    ),
});

const updateMachines = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...KeySchema.fields, machines: Schema.Boolean }),
  Result: TxidRowSchema,
  execute: ({ taskId, userId, machines }) =>
    Database.use((db) =>
      db
        .update(taskFollower)
        .set({ machines })
        .where(
          and(
            eq(taskFollower.taskId, taskId),
            eq(taskFollower.userId, userId),
            sql`${taskFollower.machines} is distinct from ${machines}`,
          ),
        )
        .returning({ txid: CURRENT_TXID }),
    ),
});

const deleteFollower = SqlSchema.findOneOption({
  Request: KeySchema,
  Result: TxidRowSchema,
  execute: ({ taskId, userId }) =>
    Database.use((db) =>
      db
        .delete(taskFollower)
        .where(and(eq(taskFollower.taskId, taskId), eq(taskFollower.userId, userId)))
        .returning({ txid: CURRENT_TXID }),
    ),
});

function followerOf(row: typeof FollowerRowSchema.Type): TaskFollower {
  return {
    userId: row.userId,
    assignee: row.assignee,
    machines: row.machines,
    followedAt: row.followedAt.getTime(),
  };
}

function writtenOf(
  taskId: string,
  written: Option.Option<{ readonly txid: string }>,
): TaskFollowerEffect<TaskFollowersWritten> {
  return Effect.map(findFollowers(taskId), (rows) => {
    const followers = rows.map(followerOf);

    return Option.match(written, {
      onNone: () => ({ followers }),
      onSome: ({ txid }) => ({ followers, txid }),
    });
  });
}

function transaction<A, E>(
  effect: Effect.Effect<A, E, DatabaseServices>,
): Effect.Effect<A, E | StoreFailure, DatabaseServices> {
  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(effect));
}

export function listTaskFollowers(
  userId: string,
  taskId: string,
): TaskFollowerEffect<Option.Option<readonly TaskFollower[]>> {
  return Effect.gen(function* () {
    if (Option.isNone(yield* findReachableTask({ taskId, userId }))) return Option.none();

    return Option.some((yield* findFollowers(taskId)).map(followerOf));
  });
}

export function listTasksFollowersNamed(
  userId: string,
  taskIds: readonly string[],
): TaskFollowerEffect<ReadonlyMap<string, readonly NamedTaskFollower[]>> {
  if (taskIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(findNamedFollowers({ userId, taskIds }), (rows) => {
    const followers = new Map<string, NamedTaskFollower[]>();

    for (const row of rows) {
      const named = { ...followerOf(row), name: row.name };
      followers.set(row.taskId, [...(followers.get(row.taskId) ?? []), named]);
    }

    return followers;
  });
}

export function listFollowedTasks(
  userId: string,
  organizationId: string,
): TaskFollowerEffect<readonly string[]> {
  return Effect.map(findFollowedTasks({ userId, organizationId }), (rows) =>
    rows.map((row) => row.id),
  );
}

export function followTask(
  userId: string,
  write: { readonly taskId: string; readonly followerId: string; readonly machines: boolean },
): TaskFollowerEffect<Option.Option<TaskFollowersWritten>> {
  const { taskId, followerId, machines } = write;

  return transaction(
    Effect.gen(function* () {
      const followable = yield* findFollowableTask({ taskId, userId, followerId });

      if (Option.isNone(followable)) return Option.none();
      const now = yield* DateTime.nowAsDate;
      const written = yield* insertFollower({ taskId, userId: followerId, machines, now });

      return Option.some(yield* writtenOf(taskId, written));
    }),
  );
}

export function unfollowTask(
  userId: string,
  taskId: string,
  followerId: string = userId,
): TaskFollowerEffect<Option.Option<TaskFollowersWritten>, TaskFollowerIsAssignee> {
  return transaction(
    Effect.gen(function* () {
      const reached = yield* lockReachableTask({ taskId, userId });

      if (Option.isNone(reached)) return Option.none();

      if (reached.value.assigneeId === followerId) return yield* new TaskFollowerIsAssignee();
      const written = yield* deleteFollower({ taskId, userId: followerId });

      return Option.some(yield* writtenOf(taskId, written));
    }),
  );
}

export function setFollowerMachines(
  userId: string,
  taskId: string,
  machines: boolean,
): TaskFollowerEffect<Option.Option<TaskFollowersWritten>> {
  return transaction(
    Effect.gen(function* () {
      if (Option.isNone(yield* findReachableTask({ taskId, userId }))) return Option.none();
      const written = yield* updateMachines({ taskId, userId, machines });
      const after = yield* writtenOf(taskId, written);

      if (!after.followers.some((follower) => follower.userId === userId)) return Option.none();

      return Option.some(after);
    }),
  );
}

export function followStartedTask(started: {
  readonly taskId: string;
  readonly starterId: string;
  readonly assigneeId: string | null;
}): TaskFollowerEffect<void> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;
    const followers = new Set([started.starterId, started.assigneeId ?? started.starterId]);

    for (const userId of followers) {
      yield* upsertFollowerMachinesOn({ taskId: started.taskId, userId, now });
    }
  });
}

export function followReassignedTask(assignment: {
  readonly taskId: string;
  readonly assigneeId: string | null;
  readonly previousAssigneeId: string | null;
}): TaskFollowerEffect<void> {
  const { taskId, assigneeId, previousAssigneeId } = assignment;

  return Effect.gen(function* () {
    if (assigneeId === previousAssigneeId) return;

    if (previousAssigneeId !== null) {
      yield* updateMachines({ taskId, userId: previousAssigneeId, machines: false });
    }

    if (assigneeId !== null) {
      yield* upsertFollowerMachinesOn({
        taskId,
        userId: assigneeId,
        now: yield* DateTime.nowAsDate,
      });
    }
  });
}
