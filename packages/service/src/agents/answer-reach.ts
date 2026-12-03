import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { readTaskHeaders } from "@repo/database/models/task-store";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { Effect } from "effect";

interface TokenScope {
  readonly ownerId: string;
  readonly repository: string;
}

export interface AnswerReach {
  readonly ownAgentId: string;
  readonly ownTaskId: string | null;
  readonly scope: TokenScope | undefined;
}

export interface GitHubReached {
  readonly id: string;
  readonly githubAccess: GitHubAccess;
  readonly ownerId: string | null;
  readonly repository: string | null;
}

function tokenScopeOf(row: Omit<GitHubReached, "id">): TokenScope | undefined {
  const { githubAccess, ownerId, repository } = row;

  if (githubAccess !== GITHUB_ACCESS.TOKEN || ownerId === null || repository === null) {
    return undefined;
  }

  return { ownerId, repository: repository.toLowerCase() };
}

function agentReached(agent: Agent): GitHubReached {
  return {
    id: agent.id,
    githubAccess: agent.githubAccess,
    ownerId: agent.userId,
    repository: agent.repository,
  };
}

export function agentAnswerReach(agent: Agent): AnswerReach {
  return {
    ownAgentId: agent.id,
    ownTaskId: agent.taskId,
    scope: tokenScopeOf(agentReached(agent)),
  };
}

export function answerReachOf(agent: Agent | undefined): AnswerReach | undefined {
  return agent === undefined ? undefined : agentAnswerReach(agent);
}

export function answers(reach: AnswerReach | undefined, row: GitHubReached): boolean {
  if (reach === undefined || row.githubAccess === GITHUB_ACCESS.APP) return true;

  if (row.id === reach.ownAgentId || row.id === reach.ownTaskId) return true;
  const scope = tokenScopeOf(row);

  return (
    scope !== undefined &&
    reach.scope !== undefined &&
    scope.ownerId === reach.scope.ownerId &&
    scope.repository === reach.scope.repository
  );
}

export const answerableTaskIds = (
  reach: AnswerReach | undefined,
  userId: string,
  taskIds: readonly string[],
): Effect.Effect<ReadonlySet<string>, StoreFailure, DatabaseServices> => {
  if (reach === undefined) return Effect.succeed(new Set(taskIds));

  return Effect.map(
    readTaskHeaders(userId, [...new Set(taskIds)]),
    (headers) =>
      new Set(
        [...headers].flatMap(([id, header]) => (answers(reach, { id, ...header }) ? [id] : [])),
      ),
  );
};

export const answerableAgents = <A extends Agent>(
  reach: AnswerReach | undefined,
  userId: string,
  agents: readonly A[],
): Effect.Effect<readonly A[], StoreFailure, DatabaseServices> => {
  if (reach === undefined) return Effect.succeed(agents);
  const named = agents.filter((agent) => answers(reach, agentReached(agent)));

  return Effect.map(
    answerableTaskIds(
      reach,
      userId,
      named.flatMap((agent) => (agent.taskId === null ? [] : [agent.taskId])),
    ),
    (tasks) =>
      named.filter(
        (agent) =>
          agent.id === reach.ownAgentId || agent.taskId === null || tasks.has(agent.taskId),
      ),
  );
};
