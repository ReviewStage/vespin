import { sql } from "drizzle-orm";
import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt } from "./_helpers.js";
import { agentTable, type StoredPullRequest } from "./agent.js";
import { repositoryId } from "./github-repository.js";

export const agentPullRequest = pgTable(
  "agent_pull_request",
  {
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    repository: text("repository").notNull(),
    repositoryId: repositoryId(),
    number: integer("number").notNull(),
    headBranch: text("head_branch").notNull(),
    pullRequest: jsonb("pull_request").$type<StoredPullRequest>().notNull(),
    state: text("state").notNull().generatedAlwaysAs(sql`pull_request ->> 'state'`),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.agentId, table.repository, table.number] }),
    uniqueIndex("agent_pull_request_agent_repo_number_lower").on(
      table.agentId,
      sql`lower(${table.repository})`,
      table.number,
    ),
    index("agent_pull_request_repository_id").on(table.repositoryId),
    index("agent_pull_request_on_number").on(sql`lower(${table.repository})`, table.number),
    index("agent_pull_request_on_head").on(sql`lower(${table.repository})`, table.headBranch),
  ],
);
