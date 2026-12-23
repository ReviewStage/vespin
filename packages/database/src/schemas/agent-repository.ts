import { sql } from "drizzle-orm";
import { check, index, integer, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { agentTable } from "./agent.js";

export const agentRepository = pgTable(
  "agent_repository",
  {
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    repository: text("repository").notNull(),
    baseBranch: text("base_branch"),
    headBranch: text("head_branch"),
  },
  (table) => [
    primaryKey({ columns: [table.agentId, table.position] }),
    index("agent_repository_on_head").on(sql`lower(${table.repository})`, table.headBranch),
    check("agent_repository_position_bound", sql`${table.position} >= 0`),
  ],
);
