import { inArray } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, queryBuilder, type StoreFailure } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { inboxItem } from "../schemas/inbox.js";
import { conversations } from "../schemas/storage.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import { deletingCommentThreads, threadsInConversations } from "./comment-thread-delete.js";
import { deletingInboxItems } from "./inbox-item-delete.js";

const deleteRows = SqlSchema.void({
  Request: Schema.Array(Schema.String),
  execute: (conversationIds) =>
    Database.use((db) =>
      db.delete(conversations).where(inArray(conversations.id, conversationIds)),
    ),
});

export function deleteConversations(
  conversationIds: readonly string[],
): Effect.Effect<void, StoreFailure, DatabaseServices> {
  if (conversationIds.length === 0) return Effect.void;

  const agentIds = queryBuilder
    .select({ id: agentTable.id })
    .from(agentTable)
    .where(inArray(agentTable.conversationId, [...conversationIds]));

  return deletingAttachments(
    deletingCommentThreads(
      threadsInConversations(conversationIds),
      deletingInboxItems(inArray(inboxItem.agentId, agentIds), deleteRows(conversationIds)),
    ),
  );
}
