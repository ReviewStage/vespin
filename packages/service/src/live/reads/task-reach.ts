import { liveKeysIn, liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { taskScope } from "@repo/database/core/scope";
import { agentVisibleTo, reachableTask } from "@repo/database/models/workspace-store";
import { agentTable } from "@repo/database/schemas/agent";
import { task } from "@repo/database/schemas/task";
import { TOPIC } from "@repo/database/sync/notification";
import {
  agentSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
  memberSync,
  taskSync,
} from "@repo/database/sync/tables";
import { Viewer } from "@repo/wire";
import { and, eq, exists, not, or, type SQL, sql } from "drizzle-orm";
import type { SyncMoved } from "../../sync/live-query.js";

export const TASK_ADMISSION_TABLES = [
  memberSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  managerMemberSync,
];

export function taskReached(userId: string, taskId: string): SQL {
  return exists(
    queryBuilder.select({ one: sql`1` }).from(task).where(reachableTask(userId, taskId)),
  );
}

export function lostTask(userId: string, taskId: string, moved: SyncMoved) {
  if (!moved.keys(taskSync, task.id).includes(taskId)) return undefined;

  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${taskId}::text` })
      .from(sql`(select 1) as "one"`)
      .where(not(taskReached(userId, taskId))),
  );
}

export function lostReachWhere(userId: string, moved: SyncMoved): SQL | undefined {
  const tasks = moved.topics(taskSync, TOPIC.REACH);
  const agents = moved.topics(agentSync, TOPIC.REACH);

  if (tasks.length === 0 && agents.length === 0) return undefined;

  const reached = taskScope(Viewer.cases.Member.make({ userId }));

  const lostTasks = queryBuilder
    .select({ one: sql`1` })
    .from(task)
    .where(and(liveKeysIn(task.id, tasks), sql`${reached} is not true`));

  const lostAgents = queryBuilder
    .select({ one: sql`1` })
    .from(agentTable)
    .where(and(liveKeysIn(agentTable.id, agents), sql`${agentVisibleTo(userId)} is not true`));

  return or(exists(lostTasks), exists(lostAgents));
}

export function lostReach(userId: string, moved: SyncMoved) {
  const lost = lostReachWhere(userId, moved);

  if (lost === undefined) return undefined;

  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${userId}::text` })
      .from(sql`(select 1) as "one"`)
      .where(lost),
  );
}

export function lostAgent(agentId: string, reached: SQL, also?: SQL) {
  const standing = queryBuilder
    .select({ one: sql`1` })
    .from(agentTable)
    .where(and(eq(agentTable.id, agentId), reached));

  return liveStatementOf(
    queryBuilder
      .select({ id: sql<string>`${agentId}::text` })
      .from(sql`(select 1) as "one"`)
      .where(or(not(exists(standing)), also)),
  );
}
