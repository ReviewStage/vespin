import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { Viewer } from "@repo/wire";
import { and, eq, exists, isNull, or, type SQL, type SQLWrapper, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import {
  agentReachableBy,
  itemVisibleTo,
  taskReachableBy,
  workspaceReachableBy,
} from "../models/workspace-store.js";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { task } from "../schemas/task.js";
import { queryBuilder } from "./query.js";

type TokenScope = Extract<Viewer, { readonly _tag: "Agent" }>["scope"];

const REACHES_NOTHING = sql`false`;

function scopeOf(
  viewer: Viewer,
  reachedBy: (userId: string) => SQL,
  narrowedTo: (scope: TokenScope) => SQL | undefined,
): SQL {
  const nothing = () => REACHES_NOTHING;

  return Viewer.match(viewer, {
    Member: ({ userId }) => reachedBy(userId),
    Agent: ({ userId, scope }) => and(reachedBy(userId), narrowedTo(scope)) ?? REACHES_NOTHING,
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

function taskWithinRepository(scope: TokenScope, taskId: SQLWrapper): SQL | undefined {
  return or(
    isNull(taskId),
    exists(
      queryBuilder
        .select({ one: task.id })
        .from(task)
        .where(and(eq(task.id, taskId), withinRepository(scope, task))),
    ),
  );
}

function agentWithinRepository(scope: TokenScope): SQL | undefined {
  return and(withinRepository(scope, agentTable), taskWithinRepository(scope, agentTable.taskId));
}

const tokenTask = alias(task, "token_task");

export function workspaceScope(viewer: Viewer, organizationId: string | SQLWrapper): SQL {
  return scopeOf(
    viewer,
    (userId) => workspaceReachableBy(userId, organizationId),
    ({ taskId }) =>
      taskId === null
        ? undefined
        : exists(
            queryBuilder
              .select({ one: tokenTask.id })
              .from(tokenTask)
              .where(and(eq(tokenTask.id, taskId), eq(tokenTask.organizationId, organizationId))),
          ),
  );
}

export function taskScope(viewer: Viewer): SQL {
  return scopeOf(viewer, taskReachableBy, (scope) =>
    and(withinTask(scope, task.id), withinRepository(scope, task)),
  );
}

export function agentScope(viewer: Viewer): SQL {
  return scopeOf(
    viewer,
    (userId) => agentReachableBy(userId),
    (scope) => and(withinTask(scope, agentTable.taskId), agentWithinRepository(scope)),
  );
}

export function itemScope(viewer: Viewer): SQL {
  return scopeOf(viewer, itemVisibleTo, (scope) =>
    and(
      withinTask(scope, inboxItem.taskId),
      taskWithinRepository(scope, inboxItem.taskId),
      exists(
        queryBuilder
          .select({ one: agentTable.id })
          .from(agentTable)
          .where(and(eq(agentTable.id, inboxItem.agentId), agentWithinRepository(scope))),
      ),
    ),
  );
}
