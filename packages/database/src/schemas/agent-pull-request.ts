import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, literal, timestamptz } from "./_helpers.js";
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
    state: text("state").notNull().generatedAlwaysAs(sql`pull_request ->> 'state'`),
    mergedAt: timestamptz("merged_at").generatedAlwaysAs(
      sql`to_timestamp((pull_request ->> 'mergedAt')::bigint / 1000.0)`,
    ),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.agentId, table.repository, table.number] }),
    index("agent_pull_request_on_number").on(sql`lower(${table.repository})`, table.number),
    index("agent_pull_request_on_head").on(sql`lower(${table.repository})`, table.headBranch),
    index("agent_pull_request_merged_at")
      .on(table.mergedAt)
      .where(sql`${table.mergedAt} is not null`),
    check(
      "agent_pull_request_merged_state",
      sql`${table.mergedAt} is null or ${table.state} = ${literal(PULL_REQUEST_STATE.MERGED)}`,
    ),
  ],
);
