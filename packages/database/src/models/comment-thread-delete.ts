import { and, eq, inArray, or, type SQL, sql } from "drizzle-orm";
import { Effect } from "effect";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { READ_STATE_TARGET } from "../read-state-vocabulary.js";
import { agentTable } from "../schemas/agent.js";
import { attachment, descriptionCommentThread } from "../schemas/attachment.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { deleteReadStateForTargets } from "./read-state.js";

export function threadsOnTasks(taskIds: readonly string[]): SQL {
  return inArray(descriptionCommentThread.taskId, [...taskIds]);
}

export function threadsInWorkspace(workspace: { readonly id: string }): SQL {
  return eq(descriptionCommentThread.workspaceId, workspace.id);
}

export function threadsOnPictures(attachmentIds: readonly string[]): SQL {
  return inArray(descriptionCommentThread.attachmentId, [...attachmentIds]);
}

export function threadsInConversations(conversationIds: readonly string[]): SQL {
  const agents = queryBuilder
    .select({ id: agentTable.id })
    .from(agentTable)
    .where(inArray(agentTable.conversationId, [...conversationIds]));

  return (
    or(
      inArray(attachment.conversationId, [...conversationIds]),
      inArray(inboxItem.agentId, agents),
    ) ?? sql`false`
  );
}

export function threadsInAgentInbox(agent: { readonly id: string }): SQL {
  return eq(inboxItem.agentId, agent.id);
}

export function threadsInInboxOf({ userId }: { readonly userId: string }): SQL {
  return eq(inboxItem.userId, userId);
}

export function threadsOnInboxMessage(message: {
  readonly itemId: string;
  readonly clientKey: string;
}): SQL {
  return inArray(
    attachment.inboxMessageId,
    queryBuilder
      .select({ id: inboxMessage.id })
      .from(inboxMessage)
      .where(
        and(eq(inboxMessage.itemId, message.itemId), eq(inboxMessage.clientKey, message.clientKey)),
      ),
  );
}

export function commentThreadIdsWhere(
  where: SQL,
): Effect.Effect<readonly string[], StoreFailure, DatabaseServices> {
  return Effect.map(
    Database.use((db) =>
      db
        .select({ id: descriptionCommentThread.id })
        .from(descriptionCommentThread)
        .leftJoin(attachment, eq(attachment.id, descriptionCommentThread.attachmentId))
        .leftJoin(inboxItem, eq(inboxItem.id, attachment.inboxItemId))
        .where(where),
    ),
    (rows) => rows.map(({ id }) => id),
  );
}

export function forgetDeletedCommentThreads(
  threadIds: readonly string[],
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  if (threadIds.length === 0) return Effect.void;

  return Effect.flatMap(
    commentThreadIdsWhere(inArray(descriptionCommentThread.id, [...threadIds])),
    (standing) => {
      const kept = new Set(standing);

      return deleteReadStateForTargets(
        READ_STATE_TARGET.COMMENT_THREAD,
        threadIds.filter((id) => !kept.has(id)),
      );
    },
  );
}

export function deletingCommentThreads<A, E, R>(
  where: SQL,
  write: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | StoreFailure, R | DatabaseServices> {
  return Effect.flatMap(commentThreadIdsWhere(where), (threadIds) =>
    Effect.tap(write, () => forgetDeletedCommentThreads(threadIds)),
  );
}
