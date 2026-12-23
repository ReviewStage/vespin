import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { THREAD_KIND, type ThreadKind } from "../thread-read-vocabulary.js";
import { literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { inboxMessage } from "./inbox-message.js";

export const threadRead = pgTable(
  "thread_read",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    threadKind: text("thread_kind").$type<ThreadKind>().notNull(),
    threadId: text("thread_id").notNull(),
    inboxMessageId: uuid("inbox_message_id").references(() => inboxMessage.id, {
      onDelete: "cascade",
    }),
    readThrough: timestamptz("read_through"),
    markedUnread: boolean("marked_unread").notNull().default(false),
    remindAt: timestamptz("remind_at"),
    remindThrough: timestamptz("remind_through"),
    remindMessageId: text("remind_message_id"),
    doneThrough: timestamptz("done_through"),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.agentId, table.threadKind, table.threadId] }),
    index("thread_read_agent").on(table.agentId),
    index("thread_read_inbox_message").on(table.inboxMessageId),
    check("thread_read_kind", sql`${table.threadKind} in (${literal(THREAD_KIND.MANAGER_CHAT)})`),
    check(
      "thread_read_reminder",
      sql`(${table.remindAt} is null) = (${table.remindThrough} is null)`,
    ),
    check(
      "thread_read_reminder_message",
      sql`${table.remindMessageId} is null or ${table.remindAt} is not null`,
    ),
  ],
);
