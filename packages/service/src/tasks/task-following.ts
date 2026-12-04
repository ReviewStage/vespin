import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  followTask,
  listTasksFollowersNamed,
  setFollowerMachines,
  type TaskFollower,
  type TaskFollowersWritten,
  unfollowTask,
} from "@repo/database/models/task-follower-store";
import { readTaskHeader } from "@repo/database/models/task-store";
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

const reachedFor = Effect.fnUntraced(function* (userId: string, taskId: string) {
  const header = yield* hostedStoreOrUnavailable(readTaskHeader(userId, taskId));

  if (Option.isNone(header)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
});

export function followTaskAsked(userId: string, taskId: string): FollowingEffect {
  return Effect.gen(function* () {
    yield* reachedFor(userId, taskId);

    const written = yield* hostedStoreOrUnavailable(
      followTask(userId, { taskId, followerId: userId, machines: false }),
    );

    return yield* answerOf(taskId, written);
  });
}

export function addTaskFollowerAsked(
  userId: string,
  taskId: string,
  followerId: string,
): FollowingEffect {
  return Effect.gen(function* () {
    yield* reachedFor(userId, taskId);

    const written = yield* hostedStoreOrUnavailable(
      followTask(userId, { taskId, followerId, machines: false }),
    );

    return yield* answerOf(taskId, written);
  });
}

export function unfollowTaskAsked(userId: string, taskId: string): FollowingEffect {
  return removeTaskFollowerAsked(userId, taskId, userId);
}

export function removeTaskFollowerAsked(
  userId: string,
  taskId: string,
  followerId: string,
): FollowingEffect {
  return Effect.gen(function* () {
    yield* reachedFor(userId, taskId);

    const unfollowed = yield* hostedStoreOrUnavailable(
      unfollowTask(userId, taskId, followerId).pipe(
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
  userId: string,
  taskId: string,
  machines: boolean,
): FollowingEffect {
  return Effect.gen(function* () {
    yield* reachedFor(userId, taskId);
    const written = yield* hostedStoreOrUnavailable(setFollowerMachines(userId, taskId, machines));

    return yield* answerOf(taskId, written);
  });
}

export function followAsMessaged(
  userId: string,
  agent: { readonly id: string; readonly taskId: string | null },
): Effect.Effect<void, never, DatabaseServices> {
  const { taskId } = agent;

  if (taskId === null) return followAgentAsMessaged(userId, agent.id);

  return followTask(userId, { taskId, followerId: userId, machines: true }).pipe(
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
    const named = yield* listTasksFollowersNamed(userId, taskIds);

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
  userId: string,
  taskId: string,
): Effect.Effect<TaskMachinesAnswer, HostedRefusal, DatabaseServices> {
  return Effect.gen(function* () {
    yield* reachedFor(userId, taskId);
    const machines = yield* hostedStoreOrUnavailable(followerMachinesOf(userId, taskId));

    return {
      machines: machines.map(({ id, name, owner, online, lets }) => ({
        id,
        name,
        owner,
        online,
        lets,
      })),
    };
  });
}
