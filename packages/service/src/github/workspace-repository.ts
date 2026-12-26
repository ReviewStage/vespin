import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { type Agent, readAgent, worksAcrossWorkspace } from "@repo/database/models/agent-store";
import { listWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { automationRun } from "@repo/features/model-label";
import { REPOSITORY_UNREACHED } from "@repo/features/repository-reach-wire";
import { repositoryParts, sameRepository } from "@repo/wire";
import { Effect, Option, Result } from "effect";
import type * as HttpClient from "effect/http/HttpClient";
import {
  type HostedRefusal,
  hostedStoreOrUnavailable,
  repositoryNotReachable,
} from "../http/http-effect.js";
import { GitHubApp, type ReachedRepository } from "./github-app.js";
import { memberWorkspaceOnOwner } from "./github-installations.js";
import { githubReachOrRefusal, logWorkspaceReadFailure } from "./github-refusal.js";

export function ownAgentWorkspace(
  userId: string,
  agent: Pick<Agent, "id">,
): Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices> {
  return Effect.map(
    readAgent(userId, agent.id),
    Option.map((found) => found.organizationId),
  );
}

export function agentMember(agent: Pick<Agent, "githubAccess" | "userId">): string | undefined {
  return agent.githubAccess === GITHUB_ACCESS.TOKEN ? agent.userId : undefined;
}

export const memberTokenRepositories = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Agent,
): Effect.fn.Return<readonly string[], StoreFailure, DatabaseServices> {
  if (!worksAcrossWorkspace(agent) || automationRun(agent) !== undefined) return [];

  const listed = yield* listWorkspaceTokenRepositories(
    yield* memberDb(agent.userId),
    agent.organizationId,
  );

  return listed.map(({ repository }) => repository);
});

export const repositoryMember = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Agent,
  repository: string,
): Effect.fn.Return<string | undefined, StoreFailure, DatabaseServices> {
  if (sameRepository(repository, agent.repository)) return agentMember(agent);

  const onToken = yield* memberTokenRepositories(agent);

  return onToken.some((each) => sameRepository(each, repository)) ? agent.userId : undefined;
});

export const proxiedRepositoryNames = /* @__PURE__ */ Effect.fnUntraced(function* (
  agent: Agent,
): Effect.fn.Return<readonly string[], StoreFailure, DatabaseServices> {
  const own =
    agent.repository !== null && agentMember(agent) !== undefined ? [agent.repository] : [];

  return [...own, ...(yield* memberTokenRepositories(agent))];
});

export const workspaceRepository = /* @__PURE__ */ Effect.fnUntraced(function* (
  organizationId: string,
  repository: string,
  member: string | undefined,
  mover?: string,
): Effect.fn.Return<
  ReachedRepository,
  HostedRefusal,
  GitHubApp | HttpClient.HttpClient | DatabaseServices
> {
  const app = yield* GitHubApp;

  const reach = yield* githubReachOrRefusal(
    app.repositoryReach(organizationId, repository, member),
  );

  if (Result.isSuccess(reach)) return reach.success;
  const unreached = reach.failure;

  const movable =
    mover !== undefined &&
    (unreached.reason === REPOSITORY_UNREACHED.NOT_CONNECTED ||
      unreached.reason === REPOSITORY_UNREACHED.OTHER_OWNER);

  if (!movable) return yield* Effect.fail(repositoryNotReachable(unreached));
  const { owner } = repositoryParts(repository);

  const elsewhere = yield* hostedStoreOrUnavailable(
    memberWorkspaceOnOwner(mover, owner, organizationId),
  );

  const reachedThere =
    Option.isSome(elsewhere) &&
    Result.isSuccess(
      yield* app.repositoryReach(elsewhere.value.id, repository, undefined).pipe(
        Effect.tapError(logWorkspaceReadFailure),
        Effect.orElseSucceed(() => reach),
      ),
    );

  return yield* Effect.fail(
    repositoryNotReachable(
      reachedThere && Option.isSome(elsewhere)
        ? { reason: REPOSITORY_UNREACHED.OTHER_WORKSPACE, repository, workspace: elsewhere.value }
        : unreached,
    ),
  );
});
