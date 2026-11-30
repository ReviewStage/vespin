import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { THREAD_KIND, type ThreadKind } from "../thread-read-vocabulary.js";
import { literal, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";

/**
 * thread-read.ts -- one member's read mark on one thread: how far they read it, whether they marked it unread, and when, and over which change, it reminds them of it.
 *
 * A Manager's chat is read as a whole (`agent-read.ts`), and each of its
 * threads may be read on its own beside it: marking one thread unread from
 * a reply leaves the Manager's other threads read. A thread is named by its
 * kind and its id, and the id is unique within its agent alone (a Manager
 * chat thread's root message id, `manager-chat-message.ts`), so the key
 * names the agent too. A thread is read by its own mark alone, never
 * through the member's mark of the whole chat, so one with no mark reads
 * every message of it unread; the threads that stood before marks were kept
 * were each given one from the chat's mark as it then stood. Nothing ties a
 * mark to its thread's root, since the kinds are not one table: a mark
 * outlives a rewound root until its agent or its account goes. The instant
 * is the service's, never a window's
 * clock, and a look only ever moves it forward; Mark unread alone moves it
 * back. Every mark is the member's own, so no member's look moves another's.
 */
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
    /** The thread's id within its agent: for a Manager's chat, its root message's id. */
    threadId: text("thread_id").notNull(),
    /** The newest instant of the thread the member looked at; null where they never looked at it on its own, which reads every message of it unread, whatever their mark of the whole chat. */
    readThrough: timestamptz("read_through"),
    /** Whether the member marked the thread unread and has not opened it since. */
    markedUnread: boolean("marked_unread").notNull().default(false),
    /**
     * When the reminder the member set on the thread comes due, as on an
     * Inbox item (`inbox-item-read.ts`): it stays out of their Inbox while
     * this is still ahead and the thread has not changed since
     * `remind_through`. Null where the member set none or canceled it.
     */
    remindAt: timestamptz("remind_at"),
    /** The thread's last change as it stood when the member set the reminder: a later change ends the reminder early. Null where `remind_at` is. */
    remindThrough: timestamptz("remind_through"),
    /**
     * The message of the thread the member set the reminder on, the root or
     * a reply (`manager_chat_message.id`), which the reminder marks when it
     * comes due; null where it was set on the thread as a whole, as every
     * reminder set before messages could be named, and always where
     * `remind_at` is. Nothing ties it to its message: a reminder on a
     * message since deleted marks none.
     */
    remindMessageId: text("remind_message_id"),
  },
  (table) => [
    // One mark per member per thread, which every read of a member's marks looks up.
    primaryKey({ columns: [table.userId, table.agentId, table.threadKind, table.threadId] }),
    // An agent's delete cascades to its marks, found by the agent alone.
    index("thread_read_agent").on(table.agentId),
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
