import { boolean, index, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { descriptionCommentThread } from "./attachment.js";
import { user } from "./auth.js";
import { comms } from "./domains.js";

export const commentThreadRead = comms.table(
  "comment_thread_read",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => descriptionCommentThread.id, { onDelete: "cascade" }),
    readThrough: timestamptz("read_through"),
    markedUnread: boolean("marked_unread").notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.threadId] }),
    index("comment_thread_read_thread").on(table.threadId),
  ],
);
