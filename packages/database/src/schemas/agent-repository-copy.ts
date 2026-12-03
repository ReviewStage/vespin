import { integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";

/**
 * agent-repository-copy.ts -- an agent's background copy of its workspace's repositories into its own sandbox: which sandbox session, how many it copies, how many landed or failed so far, and whether it ended.
 *
 * A cloud agent whose sandbox opened without every repository its workspace
 * connects copies the rest in the background (`@repo/service`'s
 * `agents/agent-repository-copy.ts`), and its panel says how far it got.
 * One row an agent, its latest copy, replaced by the next; it holds counts,
 * repository names, and instants alone, and goes with its agent.
 */
export const agentRepositoryCopy = pgTable("agent_repository_copy", {
  agentId: uuid("agent_id")
    .primaryKey()
    .references(() => agentTable.id, { onDelete: "cascade" }),
  /** The sandbox session the copy runs in. */
  sandboxSessionId: text("sandbox_session_id").notNull(),
  /** How many repositories the copy copies. */
  total: integer("total").notNull(),
  /** How many of them landed so far. */
  landed: integer("landed").notNull(),
  /** How many of them failed so far. */
  failed: integer("failed").notNull(),
  startedAt: timestamptz("started_at").notNull(),
  /** When the copy ended, every repository landed or failed or its sandbox gone; null while it runs. */
  endedAt: timestamptz("ended_at"),
});
