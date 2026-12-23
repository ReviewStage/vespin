import { eq, type SQL, sql } from "drizzle-orm";
import { queryBuilder } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { task } from "../schemas/task.js";

export function workspaceOfAgent(agentId: string): SQL<string> {
  return sql<string>`${queryBuilder
    .select({ organizationId: agentTable.organizationId })
    .from(agentTable)
    .where(eq(agentTable.id, agentId))
    .for("no key update")}`;
}

export function workspaceOfInboxItem(itemId: string): SQL<string> {
  return sql<string>`${queryBuilder
    .select({ organizationId: inboxItem.organizationId })
    .from(inboxItem)
    .where(eq(inboxItem.id, itemId))
    .for("no key update")}`;
}

export function workspaceOfTask(taskId: string): SQL<string> {
  return sql<string>`${queryBuilder
    .select({ organizationId: task.organizationId })
    .from(task)
    .where(eq(task.id, taskId))
    .for("no key update")}`;
}
