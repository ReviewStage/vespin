import { sql } from "drizzle-orm";
import { index, integer, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { agentTable } from "./agent.js";
import { repositoryId } from "./github-repository.js";

export const agentRepository = pgTable(
  "agent_repository",
  {
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    repository: text("repository").notNull(),
    repositoryId: repositoryId(),
    baseBranch: text("base_branch"),
    headBranch: text("head_branch"),
  },
  (table) => [
    primaryKey({ columns: [table.agentId, table.position] }),
    index("agent_repository_repository_id").on(table.repositoryId),
    index("agent_repository_on_head").on(sql`lower(${table.repository})`, table.headBranch),
  ],
);
