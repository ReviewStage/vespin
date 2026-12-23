import { sql } from "drizzle-orm";
import { check, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { comms } from "./domains.js";
import { inboxItem } from "./inbox.js";
import { laterItem } from "./later-item.js";

export const heldPush = comms.table(
  "held_push",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    inboxItemId: uuid("inbox_item_id").references(() => inboxItem.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "cascade" }),
    turnId: text("turn_id"),
    laterItemId: uuid("later_item_id").references(() => laterItem.id, { onDelete: "cascade" }),
    heldAt: timestamptz("held_at").notNull(),
  },
  (table) => [
    uniqueIndex("held_push_user_item").on(table.userId, table.inboxItemId),
    uniqueIndex("held_push_user_agent").on(table.userId, table.agentId),
    uniqueIndex("held_push_user_later").on(table.userId, table.laterItemId),
    check(
      "held_push_one_subject",
      sql`num_nonnulls(${table.inboxItemId}, ${table.agentId}, ${table.laterItemId}) = 1 and (${table.agentId} is null) = (${table.turnId} is null)`,
    ),
  ],
);
