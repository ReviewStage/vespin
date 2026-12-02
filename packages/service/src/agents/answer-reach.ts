import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { readTaskHeaders } from "@repo/database/models/task-store";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { Effect } from "effect";

/**
 * answer-reach.ts -- what a coding agent's tool answers may name: only the agents and tasks every member who reads its transcript sees.
 *
 * An agent's tools read on its starter's standing, so they reach the rows
 * the starter's own GitHub token reached, but their answers land in the
 * agent's transcript, which every member who sees the agent reads
 * (`agentVisibleTo`). So an answer names a row only where each of those
 * readers sees it too (`seenThroughGitHub`): one reached through the
 * workspace's App, which every member sees; the caller itself and its own
 * task, which every reader of the agent reaches, even where its starter no
 * longer does; and one reached on a token whose owner and repository are
 * those of the token the caller itself was reached on, since a member who
 * sees the caller through that token is its owner or reads its repository,
 * and so sees the row as well. A row past that reads to the agent as one
 * it cannot see.
 *
 * Note that the reach is drawn from the agent's own row alone, whose GitHub
 * access is written once as it starts, and never from its task's, because a
 * task's repository may move onto the App later and open the transcript,
 * with every answer already in it, to the whole workspace.
 *
 * A member's own call through the member MCP is answered to that member
 * alone, so its reach is `undefined`: every row they see.
 */

/** A token-reached row's owner and repository, the repository lowercased as GitHub compares it. */
interface TokenScope {
  readonly ownerId: string;
  readonly repository: string;
}

/** What a coding agent's answers may name past the App's rows: itself, its own task, and the rows of the token it was reached on, where it was. */
export interface AnswerReach {
  readonly ownAgentId: string;
  readonly ownTaskId: string | null;
  readonly scope: TokenScope | undefined;
}

/** A row as its reach is read: its id, how it was reached on GitHub, whose it is, and its repository. */
export interface GitHubReached {
  readonly id: string;
  readonly githubAccess: GitHubAccess;
  readonly ownerId: string | null;
  readonly repository: string | null;
}

/** The token a row was reached on, where it was: its owner and repository. */
function tokenScopeOf(row: Omit<GitHubReached, "id">): TokenScope | undefined {
  const { githubAccess, ownerId, repository } = row;

  if (githubAccess !== GITHUB_ACCESS.TOKEN || ownerId === null || repository === null) {
    return undefined;
  }

  return { ownerId, repository: repository.toLowerCase() };
}

/** An agent row as its reach is read. */
function agentReached(agent: Agent): GitHubReached {
  return {
    id: agent.id,
    githubAccess: agent.githubAccess,
    ownerId: agent.userId,
    repository: agent.repository,
  };
}

/** The reach of a coding agent's answers, by its own row. */
export function agentAnswerReach(agent: Agent): AnswerReach {
  return {
    ownAgentId: agent.id,
    ownTaskId: agent.taskId,
    scope: tokenScopeOf(agentReached(agent)),
  };
}

/** The reach of a caller's answers: a coding agent's (`agentAnswerReach`); `undefined` for a member's own call, which names no agent. */
export function answerReachOf(agent: Agent | undefined): AnswerReach | undefined {
  return agent === undefined ? undefined : agentAnswerReach(agent);
}

/** Whether an answer under the reach may name the row. */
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

/**
 * The tasks among those named an answer under the reach may name, read on
 * the member's standing in one statement; every one named where the reach
 * names everything, and none the member does not reach.
 */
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

/**
 * The agents among those named an answer under the reach may name: each
 * one it may name whose task, where it stands on one, it may name too,
 * since a member who reads an agent reaches its task as well; the caller
 * itself always, as it reads itself.
 */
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
