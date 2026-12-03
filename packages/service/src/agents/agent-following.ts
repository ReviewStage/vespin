import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import {
  type AgentFollower,
  type AgentFollowerIsOwner,
  type AgentFollowersWritten,
  followAgent,
  listAgentFollowers,
  setAgentFollowerMachines,
  unfollowAgent,
} from "@repo/database/models/agent-follower-store";
import type { AgentFollowersAnswer, AgentFollowerWire } from "@repo/features/agent-followers-wire";
import { Effect, Option, Result } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";

type FollowingEffect = Effect.Effect<AgentFollowersAnswer, HostedRefusal, DatabaseServices>;

function followerWireOf(follower: AgentFollower): AgentFollowerWire {
  return { userId: follower.userId, owner: follower.owner, machines: follower.machines };
}

function answerOf(
  agentId: string,
  written: Option.Option<AgentFollowersWritten>,
): Effect.Effect<AgentFollowersAnswer, HostedRefusal> {
  if (Option.isNone(written)) return Effect.fail(HOSTED_REFUSAL.NOT_FOUND);
  const { followers, txid } = written.value;
  const answer = { agentId, followers: followers.map(followerWireOf) };

  return Effect.succeed(txid === undefined ? answer : { ...answer, txid });
}

function ownerRefused(
  agentId: string,
  write: Effect.Effect<
    Option.Option<AgentFollowersWritten>,
    StoreFailure | AgentFollowerIsOwner,
    DatabaseServices
  >,
): FollowingEffect {
  return Effect.gen(function* () {
    const written = yield* hostedStoreOrUnavailable(
      write.pipe(
        Effect.map((done) => Result.succeed(done)),
        Effect.catchTag("AgentFollowerIsOwner", (refused) => Effect.succeed(Result.fail(refused))),
      ),
    );

    if (Result.isFailure(written)) return yield* Effect.fail(HOSTED_REFUSAL.NOT_PERMITTED);

    return yield* answerOf(agentId, written.success);
  });
}

export function listAgentFollowersAsked(userId: string, agentId: string): FollowingEffect {
  return Effect.flatMap(
    hostedStoreOrUnavailable(listAgentFollowers(userId, agentId)),
    (followers) =>
      answerOf(
        agentId,
        Option.map(followers, (listed) => ({ followers: listed })),
      ),
  );
}

export function followAgentAsked(userId: string, agentId: string): FollowingEffect {
  return addAgentFollowerAsked(userId, agentId, userId);
}

export function addAgentFollowerAsked(
  userId: string,
  agentId: string,
  followerId: string,
): FollowingEffect {
  return Effect.flatMap(
    hostedStoreOrUnavailable(followAgent(userId, { agentId, followerId, machines: false })),
    (written) => answerOf(agentId, written),
  );
}

export function unfollowAgentAsked(userId: string, agentId: string): FollowingEffect {
  return removeAgentFollowerAsked(userId, agentId, userId);
}

export function removeAgentFollowerAsked(
  userId: string,
  agentId: string,
  followerId: string,
): FollowingEffect {
  return ownerRefused(agentId, unfollowAgent(userId, agentId, followerId));
}

export function setAgentFollowerMachinesAsked(
  userId: string,
  agentId: string,
  machines: boolean,
): FollowingEffect {
  return ownerRefused(agentId, setAgentFollowerMachines(userId, agentId, machines));
}

export function followAgentAsMessaged(
  userId: string,
  agentId: string,
): Effect.Effect<void, never, DatabaseServices> {
  return followAgent(userId, { agentId, followerId: userId, machines: true }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.orElseSucceed(() => Option.none()),
    Effect.asVoid,
  );
}
