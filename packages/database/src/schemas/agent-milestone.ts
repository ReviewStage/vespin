import {
  AGENT_MILESTONE,
  type AgentMilestoneKind,
  REVIEW_STATE,
  type ReviewState,
} from "@repo/features/agent-wire";
import { bigint, index, integer, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { known, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";

export const agentMilestone = pgTable(
  "agent_milestone",
  {
    seq: bigint("seq", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    kind: text("kind").$type<AgentMilestoneKind>().notNull(),
    at: timestamptz("at").notNull(),
    repository: text("repository").notNull(),
    number: integer("number").notNull(),
    failedChecks: text("failed_checks").array(),
    by: text("by"),
    review: text("review").$type<ReviewState>(),
    reviewId: bigint("review_id", { mode: "number" }),
  },
  (table) => [
    index("agent_milestone_agent").on(table.agentId, table.at, table.seq),
    unique("agent_milestone_review").on(table.agentId, table.reviewId),
    known(table.kind, AGENT_MILESTONE),
    known(table.review, REVIEW_STATE),
  ],
);
