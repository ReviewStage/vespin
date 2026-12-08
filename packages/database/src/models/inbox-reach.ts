import { and, eq, exists, isNull, type SQL, sql } from "drizzle-orm";
import { queryBuilder } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { task } from "../schemas/task.js";
import { agentSeenBy, taskReachableBy, workspaceReachableBy } from "./workspace-store.js";

const ITEM_WORKSPACE = sql<string>`${inboxItem.organizationId}`;

function itemAgentSeenBy(userId: string): SQL {
  const seen = exists(
    queryBuilder
      .select({ one: agentTable.id })
      .from(agentTable)
      .where(and(eq(agentTable.id, inboxItem.agentId), agentSeenBy(userId))),
  );

  return sql`(${isNull(inboxItem.agentId)} or ${seen})`;
}

export function itemReachableBy(userId: string): SQL {
  return sql`(${workspaceReachableBy(userId, ITEM_WORKSPACE)} and ${itemAgentSeenBy(userId)})`;
}

export function itemVisibleTo(userId: string): SQL {
  const taskReached = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, inboxItem.taskId), taskReachableBy(userId))),
  );

  return sql`(${itemReachableBy(userId)} and (${isNull(inboxItem.taskId)} or ${taskReached}))`;
}
