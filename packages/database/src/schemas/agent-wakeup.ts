import { index, integer, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { agents } from "./domains.js";

export const agentWakeupTable = agents.table(
  "wakeup",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    prompt: text("prompt").notNull(),
    dueAt: timestamptz("due_at").notNull(),
    attempts: integer("attempts").notNull().default(0),
    createdAt: createdAt(),
  },
  (table) => [
    index("agent_wakeup_due").on(table.dueAt),
    uniqueIndex("agent_wakeup_agent").on(table.agentId),
  ],
);
