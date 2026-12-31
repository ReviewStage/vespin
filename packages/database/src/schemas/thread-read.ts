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
    doneThrough: timestamptz("done_through"),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.agentId, table.threadKind, table.threadId] }),
    index("thread_read_agent").on(table.agentId),
    index("thread_read_inbox_message").on(table.inboxMessageId, table.userId),
    check("thread_read_kind", sql`${table.threadKind} in (${literal(THREAD_KIND.MANAGER_CHAT)})`),
    check(
      "thread_read_thread",
      sql`num_nonnulls(${table.inboxMessageId}) = 1 and (${table.threadKind} = ${literal(THREAD_KIND.MANAGER_CHAT)}) = (${table.inboxMessageId} is not null)`,
    ),
  ],
);
