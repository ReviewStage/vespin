import { sql } from "drizzle-orm";
import { boolean, index, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { sandboxTable } from "./sandbox.js";

export const agentSessionSandboxTable = pgTable(
  "agent_session_sandbox",
  {
    sessionId: text("session_id").primaryKey(),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    namespace: text("namespace").notNull().default(""),
    instanceId: text("instance_id").notNull(),
    sandboxId: uuid("sandbox_id")
      .notNull()
      .references(() => sandboxTable.id, { onDelete: "cascade" }),
    instanceDeletedAt: timestamptz("instance_deleted_at"),
    snapshotId: text("snapshot_id"),
    snapshotAt: timestamptz("snapshot_at"),
    takingSince: timestamptz("taking_since"),
    takingSource: text("taking_source"),
    takingSnapshotId: text("taking_snapshot_id"),
    takingKeepsSource: boolean("taking_keeps_source").notNull().default(false),
    sourceMissedAt: timestamptz("source_missed_at"),
    snapshotExpiresAt: timestamptz("snapshot_expires_at"),
    readiedRunning: text("readied_running"),
    readiedRunner: text("readied_runner"),
    checkoutRunning: text("checkout_running"),
    recordedAt: timestamptz("recorded_at").notNull(),
  },
  (table) => [
    index("agent_session_sandbox_sandbox").on(table.sandboxId),
    index("agent_session_sandbox_agent").on(table.agentId),
    index("agent_session_sandbox_instance").on(table.instanceId),
    index("agent_session_sandbox_snapshot")
      .on(table.snapshotId)
      .where(sql`${table.snapshotId} is not null`),
    index("agent_session_sandbox_taking")
      .on(table.takingSince)
      .where(sql`${table.takingSince} is not null`),
  ],
);
