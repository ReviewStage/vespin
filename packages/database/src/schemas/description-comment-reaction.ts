import { sql } from "drizzle-orm";
import { check, index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { descriptionComment, descriptionCommentThread } from "./attachment.js";
import { user } from "./auth.js";

export const descriptionCommentReaction = pgTable(
  "description_comment_reaction",
  {
    commentId: uuid("comment_id")
      .notNull()
      .references(() => descriptionComment.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => descriptionCommentThread.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    emoji: text("emoji").notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    primaryKey({
      name: "description_comment_reaction_pkey",
      columns: [table.commentId, table.userId, table.kind],
    }),
    index("description_comment_reaction_thread").on(table.threadId),
    index("description_comment_reaction_user").on(table.userId),
    check("description_comment_reaction_kind", sql`${table.kind} <> '' and ${table.emoji} <> ''`),
  ],
);
