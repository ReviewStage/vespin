import { bigint, integer, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { comms } from "./domains.js";

export const voiceCallTable = comms.table("voice_call", {
  id: uuid("id").primaryKey().defaultRandom(),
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
});
