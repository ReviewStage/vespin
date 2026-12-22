import { sql } from "drizzle-orm";
import { check, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { inboxItem } from "./inbox.js";

export const heldPush = pgTable(
  "held_push",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    inboxItemId: uuid("inbox_item_id").references(() => inboxItem.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "cascade" }),
    turnId: text("turn_id"),
    chatId: text("chat_id"),
    heldAt: timestamptz("held_at").notNull(),
  },
  (table) => [
    uniqueIndex("held_push_user_item").on(table.userId, table.inboxItemId),
    uniqueIndex("held_push_user_agent").on(table.userId, table.agentId),
    check(
      "held_push_one_subject",
      sql`(${table.inboxItemId} is not null) <> (${table.agentId} is not null and (${table.turnId} is not null) <> (${table.chatId} is not null))`,
    ),
  ],
);
