import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import { readTaskHeaders } from "@repo/database/models/task-store";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { eq, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { Effect } from "effect";

/** The kind of row a reach is asked of: the agent's own id admits an agent row, and its own task's id a task row. */
export const REACHED_ROW = {
  AGENT: "agent",
  TASK: "task",
} as const;

export type ReachedRow = (typeof REACHED_ROW)[keyof typeof REACHED_ROW];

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
  readonly kind: ReachedRow;
  readonly id: string;
  readonly githubAccess: GitHubAccess;
  readonly ownerId: string | null;
  readonly repository: string | null;
}

/** A task's or an agent's row as a statement reads it: the columns of `GitHubReached`, each a column or an alias's. */
export interface GitHubReachedColumns {
  readonly kind: ReachedRow;
  readonly id: SQLWrapper;
  readonly githubAccess: SQLWrapper;
  readonly ownerId: SQLWrapper;
  readonly repository: SQLWrapper;
}

function tokenScopeOf(row: Omit<GitHubReached, "kind" | "id">): TokenScope | undefined {
  const { githubAccess, ownerId, repository } = row;

  if (githubAccess !== GITHUB_ACCESS.TOKEN || ownerId === null || repository === null) {
    return undefined;
  }

  return { ownerId, repository: repository.toLowerCase() };
}

/** The id of the reach's own row of this kind, which it always answers: its agent, or its task where it stands on one. */
function ownIdOf(reach: AnswerReach, kind: ReachedRow): string | null {
  return kind === REACHED_ROW.AGENT ? reach.ownAgentId : reach.ownTaskId;
}

function agentReached(agent: Agent): GitHubReached {
  return {
    kind: REACHED_ROW.AGENT,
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

  if (row.id === ownIdOf(reach, row.kind)) return true;
  const scope = tokenScopeOf(row);

  return (
    scope !== undefined &&
    reach.scope !== undefined &&
    scope.ownerId === reach.scope.ownerId &&
    scope.repository === reach.scope.repository
  );
}

/**
 * `answers` as SQL, over the row a statement reads, for a store that keeps
 * to the reach before it bounds its rows: the same three ways in, stated
 * alike. A row with no owner or no repository reads as null rather than
 * false, which a statement's filter takes as false, as `tokenScopeOf` does.
 * There is no SQL for no reach: a statement without one keeps every row.
 */
export function answersWhere(reach: AnswerReach, row: GitHubReachedColumns): SQL {
  const { scope } = reach;
  const ownId = ownIdOf(reach, row.kind);
  const own = ownId === null ? sql`false` : eq(row.id, ownId);

  const sameScope =
    scope === undefined
      ? sql`false`
      : sql`(${eq(row.githubAccess, GITHUB_ACCESS.TOKEN)} and ${eq(row.ownerId, scope.ownerId)} and ${eq(sql`lower(${row.repository})`, scope.repository)})`;

  return sql`(${eq(row.githubAccess, GITHUB_ACCESS.APP)} or ${own} or ${sameScope})`;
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
        [...headers].flatMap(([id, header]) =>
          answers(reach, { kind: REACHED_ROW.TASK, id, ...header }) ? [id] : [],
        ),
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
