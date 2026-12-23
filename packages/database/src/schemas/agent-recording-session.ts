import type { RecordingMark } from "@repo/features/recording-wire";
import { jsonb, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agents } from "./domains.js";
import { conversations } from "./storage.js";

export const agentRecordingSession = agents.table("agent_recording_session", {
  conversationId: uuid("conversation_id")
    .primaryKey()
    .references(() => conversations.id, { onDelete: "cascade" }),
  machineId: text("machine_id"),
  startedAt: timestamptz("started_at").notNull(),
  marks: jsonb("marks").$type<readonly RecordingMark[]>().notNull(),
});
