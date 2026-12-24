import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  type Agent,
  readChosenIdHolder,
  readVisibleAgent,
} from "@repo/database/models/agent-store";
import { readTaskHeader, readTaskHeaders } from "@repo/database/models/task-store";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { PAGE_OWNER, type PageOwner } from "@repo/features/page-wire";
import { Viewer } from "@repo/wire";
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
  readonly seesPrivate: boolean;
  readonly onPrivateSide: boolean;
  readonly privateManagerId: string | null;
}

interface PrivateStanding {
  readonly isPrivate: boolean;
  readonly privateManagerId: string | null;
}

export const PUBLIC_READ_ONLY =
  "Not done: you work for a private Manager, which reads public agents, tasks, and automations but changes, starts, and messages none.";

export function onPrivateSide(agent: Pick<Agent, "isPrivate" | "managerRole">): boolean {
  return agent.isPrivate && agent.managerRole !== MANAGER_ROLE.CHIEF_OF_STAFF;
}

export interface GitHubReached extends PrivateStanding {
  readonly kind: ReachedRow;
  readonly id: string;
  readonly githubAccess: GitHubAccess;
  readonly ownerId: string | null;
  readonly repository: string | null;
}

export interface GitHubReachedColumns {
  readonly kind: ReachedRow;
  readonly id: SQLWrapper;
  readonly githubAccess: SQLWrapper;
  readonly ownerId: SQLWrapper;
  readonly repository: SQLWrapper;
  readonly isPrivate: SQLWrapper;
  readonly privateManagerId: SQLWrapper;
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
    privateManagerId: agent.privateManagerId,
  };
}

export function agentAnswerReach(agent: Agent): AnswerReach {
  return {
    ownAgentId: agent.id,
    ownTaskId: agent.taskId,
    scope: tokenScopeOf(agentReached(agent)),
    soleReader: agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF ? agent.userId : undefined,
    seesPrivate: agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF,
    onPrivateSide: onPrivateSide(agent),
    privateManagerId: agent.privateManagerId,
  };
}

export type AgentViewer = typeof Viewer.cases.Agent.Type;

export function agentViewer(agent: Agent): AgentViewer {
  return Viewer.cases.Agent.make({
    agentId: agent.id,
    userId: agent.userId,
    scope: { taskId: agent.taskId, repository: tokenScopeOf(agentReached(agent)) ?? null },
  });
}

function sharesSide(reach: AnswerReach, row: PrivateStanding): boolean {
  return row.privateManagerId !== null && row.privateManagerId === reach.privateManagerId;
}

function admitsPrivate(reach: AnswerReach, row: PrivateStanding): boolean {
  return reach.seesPrivate || sharesSide(reach, row);
}

export function seesSide(reach: AnswerReach | undefined, row: PrivateStanding): boolean {
  return reach === undefined || !row.isPrivate || admitsPrivate(reach, row);
}

export function sharedAbroad(reach: AnswerReach): AnswerReach {
  return { ...reach, seesPrivate: false };
}

export function writesSide(reach: AnswerReach | undefined, row: PrivateStanding): boolean {
  if (reach === undefined) return true;

  if (reach.onPrivateSide) return sharesSide(reach, row);

  return !row.isPrivate || reach.seesPrivate;
}

function writes(
  reach: AnswerReach | undefined,
  row: PrivateStanding & { readonly kind: ReachedRow; readonly id: string },
): boolean {
  return (reach !== undefined && row.id === ownIdOf(reach, row.kind)) || writesSide(reach, row);
}

export function writesAgent(
  reach: AnswerReach | undefined,
  agent: Pick<Agent, "id" | "isPrivate" | "privateManagerId">,
): boolean {
  return writes(reach, { kind: REACHED_ROW.AGENT, ...agent });
}

export function answerReachOf(agent: Agent | undefined): AnswerReach | undefined {
  return agent === undefined ? undefined : agentAnswerReach(agent);
}

export function answers(reach: AnswerReach | undefined, row: GitHubReached): boolean {
  if (reach === undefined || row.id === ownIdOf(reach, row.kind)) return true;

  if (row.isPrivate && !admitsPrivate(reach, row)) return false;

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

  const sameSide =
    reach.privateManagerId === null ? sql`false` : eq(row.privateManagerId, reach.privateManagerId);

  const seen = reach.seesPrivate ? sql`true` : sql`(not ${row.isPrivate} or ${sameSide})`;

  return sql`(${own} or (${seen} and (${eq(row.githubAccess, GITHUB_ACCESS.APP)} or ${readersOwn} or ${sameScope})))`;
}

export function privateToAnother(
  reach: AnswerReach | undefined,
  agent: Pick<Agent, "id" | "taskId" | "isPrivate" | "privateManagerId">,
): boolean {
  return (
    reach !== undefined &&
    agent.isPrivate &&
    !admitsPrivate(reach, agent) &&
    agent.id !== reach.ownAgentId &&
    (agent.taskId === null || agent.taskId !== reach.ownTaskId)
  );
}

export const SIDE_USE = { READ: "read", WRITE: "write" } as const;

type SideUse = (typeof SIDE_USE)[keyof typeof SIDE_USE];

export interface HeldBy {
  readonly taskId: string | null;
  readonly agentId: string | null;
}

function heldByOwn(reach: AnswerReach, { taskId, agentId }: HeldBy): boolean {
  return taskId === null ? agentId === reach.ownAgentId : taskId === reach.ownTaskId;
}

const holderStanding = (userId: string, { taskId, agentId }: HeldBy) =>
  Effect.gen(function* () {
    if (taskId !== null) {
      return Option.map(
        yield* readTaskHeader(yield* memberDb(userId), taskId),
        (task): PrivateStanding => task,
      );
    }

    if (agentId === null) {
      return Option.some<PrivateStanding>({ isPrivate: false, privateManagerId: null });
    }

    return Option.map(yield* readVisibleAgent(userId, agentId), (agent): PrivateStanding => agent);
  });

export const holderRefusal = (
  reach: AnswerReach | undefined,
  userId: string,
  held: HeldBy,
  use: SideUse,
  hidden: string,
): Effect.Effect<string | undefined, StoreFailure, DatabaseServices> => {
  if (reach === undefined || heldByOwn(reach, held)) return Effect.succeed(undefined);

  return Effect.map(holderStanding(userId, held), (standing) => {
    if (Option.isNone(standing) || !seesSide(reach, standing.value)) return hidden;

    return use === SIDE_USE.READ || writesSide(reach, standing.value)
      ? undefined
      : PUBLIC_READ_ONLY;
  });
};

export const seesPageOf = (reach: AnswerReach, userId: string, home: PageOwner | null) =>
  Effect.map(
    holderRefusal(reach, userId, pageHolder(home), SIDE_USE.READ, "hidden"),
    (hidden) => hidden === undefined,
  );

export function pageHolder(home: PageOwner | null): HeldBy {
  return {
    taskId: home?.kind === PAGE_OWNER.TASK ? home.taskId : null,
    agentId: home?.kind === PAGE_OWNER.AGENT ? home.agentId : null,
  };
}

export const taskWriteRefusal = (
  reach: AnswerReach | undefined,
  userId: string,
  taskId: string,
  hidden: string,
) => holderRefusal(reach, userId, { taskId, agentId: null }, SIDE_USE.WRITE, hidden);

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
    Effect.flatMap(memberDb(userId), (db) => readTaskHeaders(db, [...new Set(taskIds)])),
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
