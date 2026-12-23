import { sql } from "drizzle-orm";
import { check, index, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { comms } from "./domains.js";

export const agentMessageReaction = comms.table(
  "agent_message_reaction",
  {
    senderAgentId: uuid("sender_agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    lineId: text("line_id").notNull(),
    reactorAgentId: uuid("reactor_agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    emoji: text("emoji").notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    primaryKey({
      name: "agent_message_reaction_pkey",
      columns: [table.senderAgentId, table.lineId, table.reactorAgentId, table.kind],
    }),
    index("agent_message_reaction_reactor").on(table.reactorAgentId),
    check("agent_message_reaction_kind", sql`${table.kind} <> '' and ${table.emoji} <> ''`),
  ],
);
