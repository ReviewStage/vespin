import { index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";

/**
 * sandbox-firewall-clone.ts -- the clone credentials an agent's background copy of its workspace's repositories holds at one Vercel Sandbox session's firewall, so every write to it sends them beside what its writer gathered.
 *
 * As with a launch's swaps (`./sandbox-firewall.ts`), every write to a
 * session's firewall composes the whole policy, and only the copy that
 * minted its repositories' read tokens knows them: a launch writing its own
 * credential while the copy runs would otherwise take them off and fail its
 * clones. The copy keeps them here, one row per sandbox session and the
 * account whose agent the session is, naming the agent, sealed under the
 * deployment's key ring and bound to that account and session
 * (`../models/sandbox-firewall-store.ts`, `@repo/service`'s
 * `agents/sandbox-firewall.ts`), and deletes the row as it ends. Every row
 * goes with its agent and its account.
 */
export const sandboxFirewallClone = pgTable(
  "sandbox_firewall_clone",
  {
    /** The Vercel Sandbox session the policy stands on. */
    sandboxSessionId: text("sandbox_session_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The agent whose copy holds the credentials, with which the row goes. */
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    /** The clones' firewall entries as the service sealed them. */
    sealedEntries: text("sealed_entries").notNull(),
    /** When the row was last written, from the writer's own clock. */
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (table) => [
    // An account's own row for a session; its account leads, so the account's deletion finds its rows by it.
    primaryKey({ columns: [table.userId, table.sandboxSessionId] }),
    // An agent's deletion finds its rows by it.
    index("sandbox_firewall_clone_agent").on(table.agentId),
  ],
);
