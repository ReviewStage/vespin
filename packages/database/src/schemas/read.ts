import { isNotNull, sql } from "drizzle-orm";
import { boolean, check, index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { descriptionCommentThread } from "./attachment.js";
import { user } from "./auth.js";
import { inboxItem } from "./inbox.js";
import { inboxMessage } from "./inbox-message.js";
import { task } from "./task.js";

export const readTable = pgTable(
  "read",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => task.id, { onDelete: "cascade" }),
    inboxItemId: uuid("inbox_item_id").references(() => inboxItem.id, { onDelete: "cascade" }),
    threadRootMessageId: uuid("thread_root_message_id").references(() => inboxMessage.id, {
      onDelete: "cascade",
    }),
    commentThreadId: uuid("comment_thread_id").references(() => descriptionCommentThread.id, {
      onDelete: "cascade",
    }),
    readThrough: timestamptz("read_through"),
    markedUnread: boolean("marked_unread").notNull().default(false),
    doneThrough: timestamptz("done_through"),
    createdAt: createdAt(),
  },
  (table) => [
    uniqueIndex("read_user_agent")
      .on(table.userId, table.agentId)
      .where(sql`${table.agentId} is not null and ${table.threadRootMessageId} is null`),
    uniqueIndex("read_user_task")
      .on(table.userId, table.taskId)
      .where(sql`${table.taskId} is not null`),
    uniqueIndex("read_user_inbox_item")
      .on(table.userId, table.inboxItemId)
      .where(sql`${table.inboxItemId} is not null`),
    uniqueIndex("read_user_thread")
      .on(table.userId, table.threadRootMessageId)
      .where(sql`${table.threadRootMessageId} is not null`),
    uniqueIndex("read_user_comment_thread")
      .on(table.userId, table.commentThreadId)
      .where(sql`${table.commentThreadId} is not null`),
    index("read_user").on(table.userId),
    index("read_agent").on(table.agentId).where(sql`${table.agentId} is not null`),
    index("read_task").on(table.taskId).where(sql`${table.taskId} is not null`),
    index("read_inbox_item").on(table.inboxItemId).where(sql`${table.inboxItemId} is not null`),
    index("read_thread")
      .on(table.threadRootMessageId)
      .where(sql`${table.threadRootMessageId} is not null`),
    index("read_comment_thread")
      .on(table.commentThreadId)
      .where(sql`${table.commentThreadId} is not null`),
    check(
      "read_subject",
      sql`num_nonnulls(${table.agentId}, ${table.taskId}, ${table.inboxItemId}, ${table.commentThreadId}) = 1`,
    ),
    check(
      "read_thread_agent",
      sql`${table.threadRootMessageId} is null or ${table.agentId} is not null`,
    ),
    check(
      "read_done",
      sql`${table.doneThrough} is null or ${table.threadRootMessageId} is not null`,
    ),
  ],
);

export const READ_KEY = {
  AGENT: {
    target: [readTable.userId, readTable.agentId],
    targetWhere: sql`${readTable.agentId} is not null and ${readTable.threadRootMessageId} is null`,
  },
  TASK: {
    target: [readTable.userId, readTable.taskId],
    targetWhere: isNotNull(readTable.taskId),
  },
  INBOX_ITEM: {
    target: [readTable.userId, readTable.inboxItemId],
    targetWhere: isNotNull(readTable.inboxItemId),
  },
  THREAD: {
    target: [readTable.userId, readTable.threadRootMessageId],
    targetWhere: isNotNull(readTable.threadRootMessageId),
  },
  COMMENT_THREAD: {
    target: [readTable.userId, readTable.commentThreadId],
    targetWhere: isNotNull(readTable.commentThreadId),
  },
};
