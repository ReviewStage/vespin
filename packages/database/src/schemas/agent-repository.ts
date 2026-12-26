import { GITHUB_ACCESS, type GitHubAccess } from "@repo/features/github-repositories-wire";
import { sql } from "drizzle-orm";
import { index, integer, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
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
    githubAccess: text("github_access").$type<GitHubAccess>().notNull().default(GITHUB_ACCESS.APP),
  },
  (table) => [
    primaryKey({ columns: [table.agentId, table.position] }),
    index("agent_repository_on_head").on(sql`lower(${table.repository})`, table.headBranch),
  ],
);
