import { PULL_REQUEST_STATE, type PullRequestState } from "@repo/features/agent-wire";
import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, known } from "./_helpers.js";
import { agentTable, type StoredPullRequest } from "./agent.js";

export const agentPullRequest = pgTable(
  "agent_pull_request",
  {
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    repository: text("repository").notNull(),
    number: integer("number").notNull(),
    headBranch: text("head_branch").notNull(),
    pullRequest: jsonb("pull_request").$type<StoredPullRequest>().notNull(),
    state: text("state")
      .$type<PullRequestState>()
      .notNull()
      .generatedAlwaysAs(sql`pull_request ->> 'state'`),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.agentId, table.repository, table.number] }),
    index("agent_pull_request_on_number").on(sql`lower(${table.repository})`, table.number),
    index("agent_pull_request_on_head").on(sql`lower(${table.repository})`, table.headBranch),
    known(table.state, PULL_REQUEST_STATE),
  ],
);
