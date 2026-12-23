import { sql } from "drizzle-orm";
import { index, integer, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { agentTable } from "./agent.js";
import { agents } from "./domains.js";

export const agentRepository = agents.table(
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
  ],
);
