import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import { memberDb, scopedDb } from "@repo/database/core/scoped-db";
import { type Agent, readChosenIdHolder } from "@repo/database/models/agent-store";
import {
  AGENT_IS_PRIVATE,
  AGENT_PRIVATE_MANAGER_ID,
  TASK_IS_PRIVATE,
  TASK_PRIVATE_MANAGER_ID,
} from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { task } from "@repo/database/schemas/task";
import { MANAGER_ROLE } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { PAGE_OWNER, type PageOwner } from "@repo/features/page-wire";
import { Viewer } from "@repo/wire";
import { eq, inArray } from "drizzle-orm";
import { Effect, Option } from "effect";

export type AgentViewer = typeof Viewer.cases.Agent.Type;

interface PrivateStanding {
  readonly isPrivate: boolean;
  readonly privateManagerId: string | null;
}

export const PUBLIC_READ_ONLY =
  "Not done: you work for a private Manager, which reads public agents, tasks, and automations but changes, starts, and messages none.";

export function onPrivateSide(agent: Pick<Agent, "isPrivate" | "managerRole">): boolean {
  return agent.isPrivate && agent.managerRole !== MANAGER_ROLE.CHIEF_OF_STAFF;
}

function tokenRepository({ githubAccess, userId, repository }: Agent) {
  return githubAccess === GITHUB_ACCESS.TOKEN && repository !== null
    ? { ownerId: userId, repository: repository.toLowerCase() }
    : null;
}

export function agentViewer(agent: Agent): AgentViewer {
  const isChief = agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF;

  return Viewer.cases.Agent.make({
    agentId: agent.id,
    userId: agent.userId,
    scope: { taskId: agent.taskId, repository: tokenRepository(agent) },
    side: {
      soleReader: isChief ? agent.userId : null,
      seesPrivate: isChief,
      onPrivateSide: onPrivateSide(agent),
      privateManagerId: agent.privateManagerId,
    },
  });
}

export function viewerOf(agent: Agent | undefined): AgentViewer | undefined {
  return agent === undefined ? undefined : agentViewer(agent);
}

export const viewerDb = (viewer: Viewer) => Effect.map(Database, (db) => scopedDb(db).for(viewer));

function sharesSide({ side }: AgentViewer, row: PrivateStanding): boolean {
  return row.privateManagerId !== null && row.privateManagerId === side.privateManagerId;
}

function admitsPrivate(viewer: AgentViewer, row: PrivateStanding): boolean {
  return viewer.side.seesPrivate || sharesSide(viewer, row);
}

export function seesSide(viewer: AgentViewer | undefined, row: PrivateStanding): boolean {
  return viewer === undefined || !row.isPrivate || admitsPrivate(viewer, row);
}

export function sharedAbroad(viewer: AgentViewer): AgentViewer {
  return { ...viewer, side: { ...viewer.side, seesPrivate: false } };
}

export function writesSide(viewer: AgentViewer | undefined, row: PrivateStanding): boolean {
  if (viewer === undefined) return true;

  if (viewer.side.onPrivateSide) return sharesSide(viewer, row);

  return !row.isPrivate || viewer.side.seesPrivate;
}

export function writesAgent(
  viewer: AgentViewer | undefined,
  agent: Pick<Agent, "id" | "isPrivate" | "privateManagerId">,
): boolean {
  return agent.id === viewer?.agentId || writesSide(viewer, agent);
}

export function privateToAnother(
  viewer: AgentViewer | undefined,
  agent: Pick<Agent, "id" | "taskId" | "isPrivate" | "privateManagerId">,
): boolean {
  return (
    viewer !== undefined &&
    agent.isPrivate &&
    !admitsPrivate(viewer, agent) &&
    agent.id !== viewer.agentId &&
    (agent.taskId === null || agent.taskId !== viewer.scope.taskId)
  );
}

export const SIDE_USE = { READ: "read", WRITE: "write" } as const;

type SideUse = (typeof SIDE_USE)[keyof typeof SIDE_USE];

export interface HeldBy {
  readonly taskId: string | null;
  readonly agentId: string | null;
}

function heldByOwn(viewer: AgentViewer, { taskId, agentId }: HeldBy): boolean {
  return taskId === null ? agentId === viewer.agentId : taskId === viewer.scope.taskId;
}

const holderStanding = (userId: string, { taskId, agentId }: HeldBy) =>
  Effect.gen(function* () {
    const db = yield* memberDb(userId);

    const taskStanding = (id: string) =>
      Effect.map(
        db.selectTasks(
          { isPrivate: TASK_IS_PRIVATE, privateManagerId: TASK_PRIVATE_MANAGER_ID },
          eq(task.id, id),
        ),
        ([standing]): PrivateStanding | undefined => standing,
      );

    if (taskId !== null) return yield* taskStanding(taskId);

    if (agentId === null) return { isPrivate: false, privateManagerId: null };

    const [holder] = yield* db.selectAgents(
      {
        taskId: agentTable.taskId,
        isPrivate: AGENT_IS_PRIVATE,
        privateManagerId: AGENT_PRIVATE_MANAGER_ID,
      },
      eq(agentTable.id, agentId),
    );

    if (holder === undefined || holder.taskId === null) return holder;

    return (yield* taskStanding(holder.taskId)) === undefined ? undefined : holder;
  });

export const holderRefusal = (
  viewer: AgentViewer | undefined,
  held: HeldBy,
  use: SideUse,
  hidden: string,
): Effect.Effect<string | undefined, StoreFailure, DatabaseServices> => {
  if (viewer === undefined || heldByOwn(viewer, held)) return Effect.succeed(undefined);

  return Effect.map(holderStanding(viewer.userId, held), (standing) => {
    if (standing === undefined || !seesSide(viewer, standing)) return hidden;

    return use === SIDE_USE.READ || writesSide(viewer, standing) ? undefined : PUBLIC_READ_ONLY;
  });
};

export const seesPageOf = (viewer: AgentViewer, home: PageOwner | null) =>
  Effect.map(
    holderRefusal(viewer, pageHolder(home), SIDE_USE.READ, "hidden"),
    (hidden) => hidden === undefined,
  );

export function pageHolder(home: PageOwner | null): HeldBy {
  return {
    taskId: home?.kind === PAGE_OWNER.TASK ? home.taskId : null,
    agentId: home?.kind === PAGE_OWNER.AGENT ? home.agentId : null,
  };
}

export const taskWriteRefusal = (viewer: AgentViewer | undefined, taskId: string, hidden: string) =>
  holderRefusal(viewer, { taskId, agentId: null }, SIDE_USE.WRITE, hidden);

export const publicOrOwnAgentIds = (
  viewer: AgentViewer | undefined,
  agentIds: readonly string[],
): Effect.Effect<ReadonlySet<string>, StoreFailure, DatabaseServices> => {
  if (viewer === undefined) return Effect.succeed(new Set(agentIds));

  return Effect.map(
    Effect.forEach([...new Set(agentIds)], (agentId) => readChosenIdHolder(agentId)),
    (read) =>
      new Set(
        read
          .flatMap(Option.toArray)
          .flatMap((agent) => (privateToAnother(viewer, agent) ? [] : [agent.id])),
      ),
  );
};

export const answerableTaskIds = (
  viewer: AgentViewer | undefined,
  taskIds: readonly string[],
): Effect.Effect<ReadonlySet<string>, StoreFailure, DatabaseServices> => {
  if (viewer === undefined || taskIds.length === 0) return Effect.succeed(new Set(taskIds));

  return viewerDb(viewer).pipe(
    Effect.flatMap((db) =>
      db.selectTasks({ id: task.id }, inArray(task.id, [...new Set(taskIds)])),
    ),
    Effect.map((rows) => new Set(rows.map(({ id }) => id))),
  );
};

export const answerableAgentIds = (
  viewer: AgentViewer,
  agentIds: readonly string[],
): Effect.Effect<ReadonlySet<string>, StoreFailure, DatabaseServices> => {
  if (agentIds.length === 0) return Effect.succeed(new Set());

  return viewerDb(viewer).pipe(
    Effect.flatMap((db) =>
      db.selectAgents({ id: agentTable.id }, inArray(agentTable.id, [...new Set(agentIds)])),
    ),
    Effect.map((rows) => new Set(rows.map(({ id }) => id))),
  );
};

export const answerableAgents = <A extends Pick<Agent, "id">>(
  viewer: AgentViewer | undefined,
  agents: readonly A[],
): Effect.Effect<readonly A[], StoreFailure, DatabaseServices> => {
  if (viewer === undefined) return Effect.succeed(agents);

  return Effect.map(
    answerableAgentIds(
      viewer,
      agents.map(({ id }) => id),
    ),
    (answered) => agents.filter(({ id }) => answered.has(id)),
  );
};
