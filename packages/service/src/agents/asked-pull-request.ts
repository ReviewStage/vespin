import {
  type Agent,
  forgetAgentPublishedRead,
  type WithHomeRepository,
} from "@repo/database/models/agent-store";
import { agentAtWork } from "@repo/features/agent-status";
import type { AgentAuthor, AgentPullRequest } from "@repo/features/agent-wire";
import { githubPullRequestNumberSchema } from "@repo/features/github-repositories-wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Result } from "effect";
import { unparsedWire } from "../core.js";
import type { GitHubWorkspaceReadFailure } from "../github/github-app.js";
import { githubReadOrRefusal } from "../github/github-refusal.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { logStoreFailure } from "../http/store-failure.js";
import { agentPullRequestOfNumber, lookupPublished } from "./coder-host/published.js";
import { statusOf } from "./coder-host/stop.js";

export interface PullRequestSubject {
  readonly organizationId: string;
  readonly repository: string;
  readonly author: AgentAuthor | null;
}

export function homeSubjectOf(agent: WithHomeRepository<Agent>): PullRequestSubject {
  return {
    organizationId: agent.organizationId,
    repository: agent.homeRepository,
    author: agent.author,
  };
}

type GitHubAskFailure = GitHubWorkspaceReadFailure | { readonly _tag: "RepositoryNotReachable" };

export function githubReadRefusal<A, R>(
  effect: Effect.Effect<A, GitHubAskFailure, R>,
): Effect.Effect<A, HostedRefusal, R> {
  return effect.pipe(
    Effect.catchTags(
      {
        RepositoryNotReachable: () => Effect.fail(HOSTED_REFUSAL.REPOSITORY_NOT_REACHABLE),
        SqlError: (failure) => hostedStoreOrUnavailable(Effect.fail(failure)),
        EffectDrizzleQueryError: (failure) => hostedStoreOrUnavailable(Effect.fail(failure)),
        SchemaError: (failure) => hostedStoreOrUnavailable(Effect.fail(failure)),
      },
      (failure) => githubReadOrRefusal(Effect.fail(failure)),
    ),
  );
}

const keptPublished = /* @__PURE__ */ Effect.fnUntraced(function* (userId: string, agent: Agent) {
  const status = yield* statusOf(agent);
  const ended = !agentAtWork(status);

  return yield* lookupPublished(userId, agent, ended).pipe(githubReadRefusal);
});

export const pullRequestNumberOf = /* @__PURE__ */ Effect.fnUntraced(function* (
  named: string | undefined,
): Effect.fn.Return<number | undefined, HostedRefusal> {
  if (named === undefined) return undefined;
  const read = readEither(githubPullRequestNumberSchema)(unparsedWire(Number(named)));

  if (Result.isFailure(read)) {
    return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
  }

  return read.success;
});

export const askedPublished = /* @__PURE__ */ Effect.fnUntraced(function* (
  userId: string,
  agent: Agent,
  number: number | undefined,
) {
  if (number === undefined) return yield* keptPublished(userId, agent);

  return yield* agentPullRequestOfNumber(userId, agent, number).pipe(githubReadRefusal);
});

export const askedPullRequest = (userId: string, agent: Agent, number: number | undefined) =>
  Effect.map(
    askedPublished(userId, agent, number),
    (answer): AgentPullRequest | null => answer.pullRequest,
  );

export const forgetPublished = (userId: string, agentId: string) =>
  forgetAgentPublishedRead(userId, agentId).pipe(Effect.catch(logStoreFailure));
