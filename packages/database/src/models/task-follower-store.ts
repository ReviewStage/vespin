import { DESCRIPTION_ACTOR, type TaskCreatorActor } from "@repo/features/task-wire";
import { and, asc, eq, exists, inArray, sql } from "drizzle-orm";
import { Data, DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { MemberDatabaseSchema } from "../core/member-database.js";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  queryBuilder,
  type StoreFailure,
} from "../core/query.js";
import { findRowOption, findRows, type RowOf } from "../core/rows.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { CURRENT_TXID, TxidRowSchema } from "../core/txid.js";
import { member, user } from "../schemas/auth.js";
import { task } from "../schemas/task.js";
import { taskFollower } from "../schemas/task-follower.js";
import { taskReadableBy } from "./workspace-store.js";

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

const TaskKeySchema = Schema.Struct({ db: MemberDatabaseSchema, taskId: Schema.String });

const IdRowSchema = Schema.Struct({ id: Schema.String });

function memberOfTaskWorkspace(userId: string | typeof taskFollower.userId) {
  return exists(
    queryBuilder
      .select({ one: member.id })
      .from(member)
      .where(and(eq(member.userId, userId), eq(member.organizationId, task.organizationId))),
  );
}

const findReachableTask = findRowOption({
  Request: TaskKeySchema,
  execute: ({ db, taskId }) =>
    db.selectTasks({ id: task.id, assigneeId: task.assigneeId }, eq(task.id, taskId)).limit(1),
});

const lockReachableTask = findRowOption({
  Request: TaskKeySchema,
  execute: ({ db, taskId }) =>
    db
      .selectTasks({ id: task.id, assigneeId: task.assigneeId }, eq(task.id, taskId))
      .limit(1)
      .for("update"),
});

const findFollowableTask = SqlSchema.findOneOption({
  Request: Schema.Struct({ ...TaskKeySchema.fields, followerId: Schema.String }),
  Result: IdRowSchema,
  execute: ({ db, taskId, followerId }) =>
    db
      .selectTasks({ id: task.id }, and(eq(task.id, taskId), memberOfTaskWorkspace(followerId)))
      .limit(1),
});

const findFollowers = findRows({
  Request: Schema.String,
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
        .where(
          and(
            eq(taskFollower.taskId, taskId),
            memberOfTaskWorkspace(taskFollower.userId),
            taskReadableBy(taskFollower.userId),
          ),
        )
        .orderBy(asc(taskFollower.createdAt), asc(taskFollower.userId)),
    ),
});

const findNamedFollowers = findRows({
  Request: Schema.Struct({ db: MemberDatabaseSchema, taskIds: Schema.Array(Schema.String) }),
  execute: ({ db, taskIds }) =>
    db
      .selectTasks(
        {
          taskId: taskFollower.taskId,
          userId: taskFollower.userId,
          name: user.name,
          assignee: sql<boolean>`coalesce(${task.assigneeId} = ${taskFollower.userId}, false)`,
          machines: taskFollower.machines,
          followedAt: taskFollower.createdAt,
        },
        and(
          inArray(taskFollower.taskId, [...taskIds]),
          memberOfTaskWorkspace(taskFollower.userId),
          taskReadableBy(taskFollower.userId),
        ),
      )
      .innerJoin(taskFollower, eq(taskFollower.taskId, task.id))
      .innerJoin(user, eq(user.id, taskFollower.userId))
      .orderBy(asc(taskFollower.createdAt), asc(taskFollower.userId)),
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

function followerOf(row: RowOf<typeof findFollowers>): TaskFollower {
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

export function listTaskFollowers(
  db: MemberDatabase,
  taskId: string,
): TaskFollowerEffect<Option.Option<readonly TaskFollower[]>> {
  return Effect.gen(function* () {
    if (Option.isNone(yield* findReachableTask({ db, taskId }))) return Option.none();

    return Option.some((yield* findFollowers(taskId)).map(followerOf));
  });
}

export function listTasksFollowersNamed(
  db: MemberDatabase,
  taskIds: readonly string[],
): TaskFollowerEffect<ReadonlyMap<string, readonly NamedTaskFollower[]>> {
  if (taskIds.length === 0) return Effect.succeed(new Map());

  return Effect.map(findNamedFollowers({ db, taskIds }), (rows) => {
    const followers = new Map<string, NamedTaskFollower[]>();

    for (const row of rows) {
      const named = { ...followerOf(row), name: row.name };
      followers.set(row.taskId, [...(followers.get(row.taskId) ?? []), named]);
    }

    return followers;
  });
}

export function followTask(
  db: MemberDatabase,
  write: { readonly taskId: string; readonly followerId: string; readonly machines: boolean },
): TaskFollowerEffect<Option.Option<TaskFollowersWritten>> {
  const { taskId, followerId, machines } = write;

  return inTransaction(
    Effect.gen(function* () {
      const followable = yield* findFollowableTask({ db, taskId, followerId });

      if (Option.isNone(followable)) return Option.none();
      const now = yield* DateTime.nowAsDate;
      const written = yield* insertFollower({ taskId, userId: followerId, machines, now });

      return Option.some(yield* writtenOf(taskId, written));
    }),
  );
}

export function unfollowTask(
  db: MemberDatabase,
  taskId: string,
  followerId: string = db.userId,
): TaskFollowerEffect<Option.Option<TaskFollowersWritten>, TaskFollowerIsAssignee> {
  return inTransaction(
    Effect.gen(function* () {
      const reached = yield* lockReachableTask({ db, taskId });

      if (Option.isNone(reached)) return Option.none();

      if (reached.value.assigneeId === followerId) return yield* new TaskFollowerIsAssignee();
      const written = yield* deleteFollower({ taskId, userId: followerId });

      return Option.some(yield* writtenOf(taskId, written));
    }),
  );
}

export function setFollowerMachines(
  db: MemberDatabase,
  taskId: string,
  machines: boolean,
): TaskFollowerEffect<Option.Option<TaskFollowersWritten>> {
  return inTransaction(
    Effect.gen(function* () {
      if (Option.isNone(yield* findReachableTask({ db, taskId }))) return Option.none();
      const written = yield* updateMachines({ taskId, userId: db.userId, machines });
      const after = yield* writtenOf(taskId, written);

      if (!after.followers.some((follower) => follower.userId === db.userId)) return Option.none();

      return Option.some(after);
    }),
  );
}

export function followStartedTask(started: {
  readonly taskId: string;
  readonly starterId: string;
  readonly assigneeId: string | null;
  readonly creatorActor?: TaskCreatorActor;
}): TaskFollowerEffect<void> {
  return Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;

    const followers = new Set<string>(
      started.creatorActor === DESCRIPTION_ACTOR.AGENT
        ? started.assigneeId === null
          ? []
          : [started.assigneeId]
        : [started.starterId, started.assigneeId ?? started.starterId],
    );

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
