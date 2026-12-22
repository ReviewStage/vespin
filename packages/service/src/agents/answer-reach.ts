import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { type Agent, readChosenIdHolder } from "@repo/database/models/agent-store";
import { readTaskHeaders } from "@repo/database/models/task-store";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { eq, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { Effect, Option } from "effect";

export const REACHED_ROW = {
  AGENT: "agent",
  TASK: "task",
} as const;

type ReachedRow = (typeof REACHED_ROW)[keyof typeof REACHED_ROW];

interface TokenScope {
  readonly ownerId: string;
  readonly repository: string;
}

export interface AnswerReach {
  readonly ownAgentId: string;
  readonly ownTaskId: string | null;
  readonly scope: TokenScope | undefined;
  readonly soleReader: string | undefined;
}

export interface GitHubReached {
  readonly kind: ReachedRow;
  readonly id: string;
  readonly githubAccess: GitHubAccess;
  readonly ownerId: string | null;
  readonly repository: string | null;
  readonly isPrivate: boolean;
}

export interface GitHubReachedColumns {
  readonly kind: ReachedRow;
  readonly id: SQLWrapper;
  readonly githubAccess: SQLWrapper;
  readonly ownerId: SQLWrapper;
  readonly repository: SQLWrapper;
  readonly isPrivate: SQLWrapper;
}

function tokenScopeOf(
  row: Pick<GitHubReached, "githubAccess" | "ownerId" | "repository">,
): TokenScope | undefined {
  const { githubAccess, ownerId, repository } = row;

  if (githubAccess !== GITHUB_ACCESS.TOKEN || ownerId === null || repository === null) {
    return undefined;
  }

  return { ownerId, repository: repository.toLowerCase() };
}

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
    isPrivate: agent.isPrivate,
  };
}

export function agentAnswerReach(agent: Agent): AnswerReach {
  return {
    ownAgentId: agent.id,
    ownTaskId: agent.taskId,
    scope: tokenScopeOf(agentReached(agent)),
    soleReader: agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF ? agent.userId : undefined,
  };
}

export function answerReachOf(agent: Agent | undefined): AnswerReach | undefined {
  return agent === undefined ? undefined : agentAnswerReach(agent);
}

export function answers(reach: AnswerReach | undefined, row: GitHubReached): boolean {
  if (reach === undefined || row.id === ownIdOf(reach, row.kind)) return true;

  if (row.isPrivate) return false;

  if (row.githubAccess === GITHUB_ACCESS.APP) return true;
  const scope = tokenScopeOf(row);

  if (scope === undefined) return false;

  if (scope.ownerId === reach.soleReader) return true;

  return (
    reach.scope !== undefined &&
    scope.ownerId === reach.scope.ownerId &&
    scope.repository === reach.scope.repository
  );
}

export function answersWhere(reach: AnswerReach, row: GitHubReachedColumns): SQL {
  const { scope, soleReader } = reach;
  const ownId = ownIdOf(reach, row.kind);
  const own = ownId === null ? sql`false` : eq(row.id, ownId);

  const readersOwn =
    soleReader === undefined
      ? sql`false`
      : sql`(${eq(row.githubAccess, GITHUB_ACCESS.TOKEN)} and ${eq(row.ownerId, soleReader)} and ${row.repository} is not null)`;

  const sameScope =
    scope === undefined
      ? sql`false`
      : sql`(${eq(row.githubAccess, GITHUB_ACCESS.TOKEN)} and ${eq(row.ownerId, scope.ownerId)} and ${eq(sql`lower(${row.repository})`, scope.repository)})`;

  return sql`(${own} or (not ${row.isPrivate} and (${eq(row.githubAccess, GITHUB_ACCESS.APP)} or ${readersOwn} or ${sameScope})))`;
}

export function privateToAnother(
  reach: AnswerReach | undefined,
  agent: Pick<Agent, "id" | "taskId" | "isPrivate">,
): boolean {
  return (
    reach !== undefined &&
    agent.isPrivate &&
    agent.id !== reach.ownAgentId &&
    (agent.taskId === null || agent.taskId !== reach.ownTaskId)
  );
}

export const publicOrOwnAgentIds = (
  reach: AnswerReach | undefined,
  agentIds: readonly string[],
): Effect.Effect<ReadonlySet<string>, StoreFailure, DatabaseServices> => {
  if (reach === undefined) return Effect.succeed(new Set(agentIds));

  return Effect.map(
    Effect.forEach([...new Set(agentIds)], (agentId) => readChosenIdHolder(agentId)),
    (read) =>
      new Set(
        read
          .flatMap(Option.toArray)
          .flatMap((agent) => (privateToAnother(reach, agent) ? [] : [agent.id])),
      ),
  );
};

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

  const named = agents.filter(
    (agent) =>
      !privateToAnother(reach, agent) &&
      answers(reach, { ...agentReached(agent), isPrivate: false }),
  );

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
