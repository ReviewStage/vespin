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
import { member, user } from "../schemas/auth.js";
import { follower } from "../schemas/follower.js";
import { task } from "../schemas/task.js";
import { FOLLOWER_TARGET } from "../storage-vocabulary.js";
import {
  deleteFollower,
  followerOf,
  insertFollower,
  updateFollowerMachines,
} from "./follower-rows.js";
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

function taskKey(taskId: string, userId: string) {
  return { targetKind: FOLLOWER_TARGET.TASK, targetId: taskId, userId };
}

function memberOfTaskWorkspace(userId: string | typeof follower.userId) {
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
      .limit(1)
      .for("key share"),
});

const findFollowers = findRows({
  Request: Schema.String,
  execute: (taskId) =>
    Database.use((db) =>
      db
        .select({
          userId: follower.userId,
          assignee: sql<boolean>`coalesce(${task.assigneeId} = ${follower.userId}, false)`,
          machines: follower.machines,
          followedAt: follower.createdAt,
        })
        .from(follower)
        .innerJoin(task, followerOf(FOLLOWER_TARGET.TASK, task.id))
        .where(
          and(
            eq(task.id, taskId),
            memberOfTaskWorkspace(follower.userId),
            taskReadableBy(follower.userId),
          ),
        )
        .orderBy(asc(follower.createdAt), asc(follower.userId)),
    ),
});

const findNamedFollowers = findRows({
  Request: Schema.Struct({ db: MemberDatabaseSchema, taskIds: Schema.Array(Schema.String) }),
  execute: ({ db, taskIds }) =>
    db
      .selectTasks(
        {
          taskId: task.id,
          userId: follower.userId,
          name: user.name,
          assignee: sql<boolean>`coalesce(${task.assigneeId} = ${follower.userId}, false)`,
          machines: follower.machines,
          followedAt: follower.createdAt,
        },
        and(
          inArray(task.id, [...taskIds]),
          memberOfTaskWorkspace(follower.userId),
          taskReadableBy(follower.userId),
        ),
      )
      .innerJoin(follower, followerOf(FOLLOWER_TARGET.TASK, task.id))
      .innerJoin(user, eq(user.id, follower.userId))
      .orderBy(asc(follower.createdAt), asc(follower.userId)),
});

const upsertFollowerMachinesOn = SqlSchema.void({
  Request: Schema.Struct({ ...KeySchema.fields, now: Schema.Date }),
  execute: ({ taskId, userId, now }) =>
    Database.use((db) =>
      db
        .insert(follower)
        .values({ ...taskKey(taskId, userId), machines: true, createdAt: now })
        .onConflictDoUpdate({
          target: [follower.targetKind, follower.targetId, follower.userId],
          set: { machines: true },
        }),
    ),
});

function taskFollowerOf(row: RowOf<typeof findFollowers>): TaskFollower {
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
    const followers = rows.map(taskFollowerOf);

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

    return Option.some((yield* findFollowers(taskId)).map(taskFollowerOf));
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
      const named = { ...taskFollowerOf(row), name: row.name };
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
      const written = yield* insertFollower({ ...taskKey(taskId, followerId), machines, now });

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
      const written = yield* deleteFollower(taskKey(taskId, followerId));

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
      const written = yield* updateFollowerMachines({ ...taskKey(taskId, db.userId), machines });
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
      yield* updateFollowerMachines({
        ...taskKey(taskId, previousAssigneeId),
        machines: false,
      });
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
