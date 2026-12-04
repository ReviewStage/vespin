import { index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";

export const sandboxFirewallClone = pgTable(
  "sandbox_firewall_clone",
  {
    sandboxSessionId: text("sandbox_session_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    sealedEntries: text("sealed_entries").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.sandboxSessionId] }),
    index("sandbox_firewall_clone_agent").on(table.agentId),
  ],
);
