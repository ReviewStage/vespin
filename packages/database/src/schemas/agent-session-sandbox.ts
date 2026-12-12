import { sql } from "drizzle-orm";
import { index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";

export const SANDBOX_PROVIDER = {
  VERCEL: "vercel",
} as const;

export type SandboxProvider = (typeof SANDBOX_PROVIDER)[keyof typeof SANDBOX_PROVIDER];

export const agentSessionSandboxTable = pgTable(
  "agent_session_sandbox",
  {
    sessionId: text("session_id").primaryKey(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    provider: text("provider").$type<SandboxProvider>().notNull(),
    instanceId: text("instance_id").notNull(),
    snapshotId: text("snapshot_id"),
    snapshotAt: timestamptz("snapshot_at"),
    recordedAt: timestamptz("recorded_at").notNull(),
  },
  (table) => [
    index("agent_session_sandbox_agent").on(table.agentId),
    index("agent_session_sandbox_snapshot")
      .on(table.snapshotId)
      .where(sql`${table.snapshotId} is not null`),
  ],
);
