import { sql } from "drizzle-orm";
import { check, index, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { message } from "./message.js";

export const reaction = pgTable(
  "reaction",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => message.id, { onDelete: "cascade" }),
    reactorUserId: text("reactor_user_id").references(() => user.id, { onDelete: "cascade" }),
    reactorAgentId: uuid("reactor_agent_id").references(() => agentTable.id, {
      onDelete: "cascade",
    }),
    kind: text("kind").notNull(),
    emoji: text("emoji").notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    unique("reaction_message_kind_reactor")
      .on(table.messageId, table.kind, table.reactorUserId, table.reactorAgentId)
      .nullsNotDistinct(),
    index("reaction_reactor_user")
      .on(table.reactorUserId)
      .where(sql`${table.reactorUserId} is not null`),
    index("reaction_reactor_agent")
      .on(table.reactorAgentId)
      .where(sql`${table.reactorAgentId} is not null`),
    check(
      "reaction_reactor",
      sql`num_nonnulls(${table.reactorUserId}, ${table.reactorAgentId}) = 1`,
    ),
    check("reaction_kind", sql`${table.kind} <> '' and ${table.emoji} <> ''`),
  ],
);
