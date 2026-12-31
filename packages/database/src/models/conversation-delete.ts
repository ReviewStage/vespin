import { inArray } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { conversations } from "../schemas/storage.js";
import { deletingAttachments } from "./attachment-blob-tombstones.js";
import { deletingCommentThreads, threadsInConversations } from "./comment-thread-delete.js";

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

  return deletingAttachments(
    deletingCommentThreads(threadsInConversations(conversationIds), deleteRows(conversationIds)),
  );
}
