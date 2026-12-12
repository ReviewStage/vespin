import type { RecordingMark } from "@repo/features/recording-wire";
import { jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { conversations } from "./storage.js";

export const agentRecordingSession = pgTable("agent_recording_session", {
  conversationId: uuid("conversation_id")
    .primaryKey()
    .references(() => conversations.id, { onDelete: "cascade" }),
  machineId: text("machine_id"),
  startedAt: timestamptz("started_at").notNull(),
  marks: jsonb("marks").$type<readonly RecordingMark[]>().notNull(),
});
