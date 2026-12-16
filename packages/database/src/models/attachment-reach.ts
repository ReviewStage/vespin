import { and, eq, exists, type SQL, sql } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { queryBuilder } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { attachment, ownedByTaskAlone } from "../schemas/attachment.js";
import { inboxItem } from "../schemas/inbox.js";
import { task } from "../schemas/task.js";
import { agentVisibleTo, itemVisibleTo, taskReachableBy } from "./workspace-store.js";

function onTaskReachableBy(userId: string): SQL {
  const reached = exists(
    queryBuilder
      .select({ one: task.id })
      .from(task)
      .where(and(eq(task.id, attachment.taskId), taskReachableBy(userId))),
  );

  return sql`(${ownedByTaskAlone(attachment)} and ${reached})`;
}

function ofAgentVisibleTo(userId: string): SQL {
  return exists(
    queryBuilder
      .select({ one: agentTable.id })
      .from(agentTable)
      .where(and(eq(agentTable.conversationId, attachment.conversationId), agentVisibleTo(userId))),
  );
}

function ofItemVisibleTo(userId: string): SQL {
  return exists(
    queryBuilder
      .select({ one: inboxItem.id })
      .from(inboxItem)
      .where(and(eq(inboxItem.id, attachment.inboxItemId), itemVisibleTo(userId))),
  );
}

export function attachmentReadableBy(userId: string): SQL {
  return sql`(${attachment.descriptionCommentId} is null and ${attachment.composerDraftId} is null and (${onTaskReachableBy(userId)} or ${ofAgentVisibleTo(userId)} or ${ofItemVisibleTo(userId)}))`;
}

function ofOwner(columns: {
  readonly agent: PgColumn;
  readonly item: PgColumn;
  readonly onTask: SQL;
}): SQL<string | null> {
  const ofAgent = queryBuilder
    .select({ value: columns.agent })
    .from(agentTable)
    .where(eq(agentTable.conversationId, attachment.conversationId));

  const ofItem = queryBuilder
    .select({ value: columns.item })
    .from(inboxItem)
    .where(eq(inboxItem.id, attachment.inboxItemId));

  return sql<
    string | null
  >`case when ${attachment.conversationId} is not null then (${ofAgent}) when ${attachment.inboxItemId} is not null then (${ofItem}) else ${columns.onTask} end`;
}

export const PICTURE_WORKSPACE = ofOwner({
  agent: agentTable.organizationId,
  item: inboxItem.organizationId,
  onTask: sql`(${queryBuilder
    .select({ value: task.organizationId })
    .from(task)
    .where(eq(task.id, attachment.taskId))})`,
});

export const PICTURE_TASK = ofOwner({
  agent: agentTable.taskId,
  item: inboxItem.taskId,
  onTask: sql`${attachment.taskId}`,
});

export const PICTURE_AGENT = ofOwner({
  agent: agentTable.id,
  item: inboxItem.agentId,
  onTask: sql`null`,
});
