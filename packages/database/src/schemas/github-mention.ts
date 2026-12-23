import { sql } from "drizzle-orm";
import { index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { turns } from "./storage.js";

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
    number: integer("number").notNull(),
    postedTurnId: text("posted_turn_id"),
    postedTurnUuid: uuid("posted_turn_uuid").references(() => turns.id, { onDelete: "set null" }),
    createdAt: timestamptz("created_at").notNull(),
  },
  (t) => [
    index("github_mention_agent_user_id").on(t.userId),
    index("github_mention_agent_posted_turn_uuid")
      .on(t.postedTurnUuid)
      .where(sql`${t.postedTurnUuid} is not null`),
  ],
);
