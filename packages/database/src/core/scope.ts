import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Viewer } from "@repo/wire";
import { and, eq, exists, isNull, or, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { attachmentReadableBy } from "../models/attachment-reach.js";
import { automationReachedBy } from "../models/automation-store.js";
import {
  agentReachableBy,
  itemVisibleTo,
  pageReadableBy,
  taskReachableBy,
  workspaceReachableBy,
} from "../models/workspace-store.js";
import { agentTable } from "../schemas/agent.js";
import { automation } from "../schemas/automation.js";
import { inboxItem } from "../schemas/inbox.js";
import { task } from "../schemas/task.js";
import { taskPageVersion } from "../schemas/task-page.js";
import { queryBuilder } from "./query.js";

type AgentViewer = Extract<Viewer, { readonly _tag: "Agent" }>;

type TokenScope = AgentViewer["scope"];

const REACHES_NOTHING = sql`false`;

function scopeOf(
  viewer: Viewer,
  reachedBy: (userId: string) => SQL,
  narrowedTo: (agent: AgentViewer) => SQL | undefined,
): SQL {
  const nothing = () => REACHES_NOTHING;

  return Viewer.match(viewer, {
    Member: ({ userId }) => reachedBy(userId),
    Agent: (agent) => and(reachedBy(agent.userId), narrowedTo(agent)) ?? REACHES_NOTHING,
    Runner: nothing,
    Device: nothing,
    Webhook: nothing,
    System: nothing,
  });
}

function withinTask({ taskId }: TokenScope, column: SQLWrapper): SQL | undefined {
  return taskId === null ? undefined : eq(column, taskId);
}

function withinRepository(
  { repository }: TokenScope,
  row: typeof task | typeof agentTable,
): SQL | undefined {
  const throughApp = eq(row.githubAccess, GITHUB_ACCESS.APP);

  if (repository === null) return throughApp;

  return or(
    throughApp,
    and(
      eq(row.githubAccess, GITHUB_ACCESS.TOKEN),
      eq(row.userId, repository.ownerId),
      eq(sql`lower(${row.repository})`, repository.repository),
    ),
  );
}

function taskAnswered(scope: TokenScope): SQL | undefined {
  return or(
    scope.taskId === null ? undefined : eq(task.id, scope.taskId),
    withinRepository(scope, task),
  );
}

function onAnsweredTask(scope: TokenScope, taskId: SQLWrapper): SQL | undefined {
  return or(
    isNull(taskId),
    exists(
      queryBuilder
        .select({ one: task.id })
        .from(task)
        .where(and(eq(task.id, taskId), taskAnswered(scope))),
    ),
  );
}

function agentAnswered({ agentId, scope }: AgentViewer): SQL | undefined {
  return or(
    eq(agentTable.id, agentId),
    and(withinRepository(scope, agentTable), onAnsweredTask(scope, agentTable.taskId)),
  );
}

const tokenTask = alias(task, "token_task");

function withinTaskWorkspace(
  { taskId }: TokenScope,
  organizationId: string | SQLWrapper,
): SQL | undefined {
  return taskId === null
    ? undefined
    : exists(
        queryBuilder
          .select({ one: tokenTask.id })
          .from(tokenTask)
          .where(and(eq(tokenTask.id, taskId), eq(tokenTask.organizationId, organizationId))),
      );
}

export function selfScope(viewer: Viewer, userId: SQLWrapper): SQL {
  return scopeOf(
    viewer,
    (viewerId) => eq(userId, viewerId),
    () => REACHES_NOTHING,
  );
}

export function workspaceScope(viewer: Viewer, organizationId: string | SQLWrapper): SQL {
  return scopeOf(
    viewer,
    (userId) => workspaceReachableBy(userId, organizationId),
    ({ scope }) => withinTaskWorkspace(scope, organizationId),
  );
}

export function automationScope(viewer: Viewer): SQL {
  return scopeOf(
    viewer,
    (userId) => automationReachedBy(userId) ?? REACHES_NOTHING,
    ({ scope }) => withinTaskWorkspace(scope, automation.organizationId),
  );
}

export function taskScope(viewer: Viewer): SQL {
  return scopeOf(viewer, taskReachableBy, ({ scope }) =>
    and(withinTask(scope, task.id), taskAnswered(scope)),
  );
}

export function agentScope(viewer: Viewer): SQL {
  return scopeOf(
    viewer,
    (userId) => agentReachableBy(userId),
    (agent) => and(withinTask(agent.scope, agentTable.taskId), agentAnswered(agent)),
  );
}

export function itemScope(viewer: Viewer): SQL {
  return scopeOf(viewer, itemVisibleTo, (agent) =>
    and(
      withinTask(agent.scope, inboxItem.taskId),
      onAnsweredTask(agent.scope, inboxItem.taskId),
      exists(
        queryBuilder
          .select({ one: agentTable.id })
          .from(agentTable)
          .where(and(eq(agentTable.id, inboxItem.agentId), agentAnswered(agent))),
      ),
    ),
  );
}

export function pageScope(viewer: Viewer): SQL {
  const onReachedTask = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, taskPageVersion.taskId), taskScope(viewer))),
  );

  return scopeOf(
    viewer,
    (userId) =>
      sql`(${pageReadableBy(userId)} and (${isNull(taskPageVersion.taskId)} or ${onReachedTask}))`,
    () => REACHES_NOTHING,
  );
}

export function attachmentScope(viewer: Viewer): SQL {
  return scopeOf(viewer, attachmentReadableBy, () => REACHES_NOTHING);
}
