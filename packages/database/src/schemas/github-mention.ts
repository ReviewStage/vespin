import { index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { repositoryId } from "./github-repository.js";

export const githubMentionAgent = pgTable(
  "github_mention_agent",
  {
    agentId: uuid("agent_id")
      .primaryKey()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    repository: text("repository").notNull(),
    repositoryId: repositoryId(),
    number: integer("number").notNull(),
    postedTurnId: text("posted_turn_id"),
    createdAt: timestamptz("created_at").notNull(),
  },
  (t) => [
    index("github_mention_agent_user_id").on(t.userId),
    index("github_mention_agent_repository_id").on(t.repositoryId),
  ],
);
