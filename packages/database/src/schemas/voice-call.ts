import { bigint, index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";

export const voiceCallTable = pgTable(
  "voice_call",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    liveSessionId: text("live_session_id").notNull(),
    callerId: text("caller_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    voice: text("voice").notNull(),
    startedAt: timestamptz("started_at").notNull(),
    leaseEpoch: integer("lease_epoch").notNull().default(1),
    leaseUntil: timestamptz("lease_until").notNull(),
    toldSeq: bigint("told_seq", { mode: "number" }),
    pausedAt: timestamptz("paused_at"),
  },
  (table) => [index("voice_call_organization").on(table.organizationId, table.startedAt)],
);
