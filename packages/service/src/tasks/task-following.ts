import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type MemberDatabase, memberDb } from "@repo/database/core/scoped-db";
import {
  followTask,
  listTasksFollowersNamed,
  setFollowerMachines,
  type TaskFollower,
  type TaskFollowersWritten,
  unfollowTask,
} from "@repo/database/models/task-follower-store";
import type { TaskFollowersAnswer } from "@repo/features/task-wire";
import type { TaskMachinesAnswer } from "@repo/features/workspace-tools-wire";
import type { TaskFollowerWire } from "@repo/wire";
import { Effect, Option, Result } from "effect";
import { followAgentAsMessaged } from "../agents/agent-following.js";
import { followerMachinesOf } from "../agents/machine-routing.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";

type FollowingEffect = Effect.Effect<TaskFollowersAnswer, HostedRefusal, DatabaseServices>;

export interface TaskFollowerReading {
  readonly name: string;
  readonly userId: string;
  readonly assignee: boolean;
  readonly machines: boolean;
}

function followerWireOf(follower: TaskFollower): TaskFollowerWire {
  return { userId: follower.userId, assignee: follower.assignee, machines: follower.machines };
}

function answerOf(
  taskId: string,
  written: Option.Option<TaskFollowersWritten>,
): Effect.Effect<TaskFollowersAnswer, HostedRefusal> {
  if (Option.isNone(written)) return Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { followers, txid } = written.value;
  const answer = { taskId, followers: followers.map(followerWireOf) };

  return Effect.succeed(txid === undefined ? answer : { ...answer, txid });
}

export function followTaskAsked(db: MemberDatabase, taskId: string): FollowingEffect {
  return Effect.gen(function* () {
    const written = yield* hostedStoreOrUnavailable(
      followTask(db, { taskId, followerId: db.userId, machines: false }),
    );

    return yield* answerOf(taskId, written);
  });
}

export function addTaskFollowerAsked(
  db: MemberDatabase,
  taskId: string,
  followerId: string,
): FollowingEffect {
  return Effect.gen(function* () {
    const written = yield* hostedStoreOrUnavailable(
      followTask(db, { taskId, followerId, machines: false }),
    );

    return yield* answerOf(taskId, written);
  });
}

export function unfollowTaskAsked(db: MemberDatabase, taskId: string): FollowingEffect {
  return removeTaskFollowerAsked(db, taskId, db.userId);
}

export function removeTaskFollowerAsked(
  db: MemberDatabase,
  taskId: string,
  followerId: string,
): FollowingEffect {
  return Effect.gen(function* () {
    const unfollowed = yield* hostedStoreOrUnavailable(
      unfollowTask(db, taskId, followerId).pipe(
        Effect.map((written) => Result.succeed(written)),
        Effect.catchTag("TaskFollowerIsAssignee", (refused) =>
          Effect.succeed(Result.fail(refused)),
        ),
      ),
    );

    if (Result.isFailure(unfollowed)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);

    return yield* answerOf(taskId, unfollowed.success);
  });
}

export function setFollowerMachinesAsked(
  db: MemberDatabase,
  taskId: string,
  machines: boolean,
): FollowingEffect {
  return Effect.gen(function* () {
    const written = yield* hostedStoreOrUnavailable(setFollowerMachines(db, taskId, machines));

    return yield* answerOf(taskId, written);
  });
}

export function followAsMessaged(
  userId: string,
  agent: { readonly id: string; readonly taskId: string | null },
): Effect.Effect<void, never, DatabaseServices> {
  const { taskId } = agent;

  if (taskId === null)
    return Effect.flatMap(memberDb(userId), (db) => followAgentAsMessaged(db, agent.id));

  return Effect.flatMap(memberDb(userId), (db) =>
    followTask(db, { taskId, followerId: userId, machines: true }),
  ).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => Option.none()),
    Effect.asVoid,
  );
}

export function followerReadingsOf(
  userId: string,
  taskIds: readonly string[],
): Effect.Effect<
  ReadonlyMap<string, readonly TaskFollowerReading[]>,
  StoreFailure,
  DatabaseServices
> {
  return Effect.gen(function* () {
    const named = yield* listTasksFollowersNamed(yield* memberDb(userId), taskIds);

    return new Map(
      [...named].map(([taskId, followers]) => [
        taskId,
        followers.map((follower) => ({
          name: follower.name,
          userId: follower.userId,
          assignee: follower.assignee,
          machines: follower.machines,
        })),
      ]),
    );
  });
}

export function followerMachinesAsked(
  db: MemberDatabase,
  taskId: string,
): Effect.Effect<TaskMachinesAnswer, HostedRefusal, DatabaseServices> {
  return Effect.gen(function* () {
    const machines = yield* hostedStoreOrUnavailable(followerMachinesOf(db, taskId));

    if (Option.isNone(machines)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);

    return {
      machines: machines.value.map(({ id, name, owner, online, lets }) => ({
        id,
        name,
        owner,
        online,
        lets,
      })),
    };
  });
}
