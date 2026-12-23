import {
  MACHINE_ASK_DECISION,
  type MachineAskDecision,
  type MachineAskSubject,
} from "@repo/features/machine-ask-wire";
import { index, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { known, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { device } from "./device.js";

export const machineCommandAsk = pgTable(
  "machine_command_ask",
  {
    id: uuid("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => device.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    subject: jsonb("subject").$type<MachineAskSubject>().notNull(),
    askedAt: timestamptz("asked_at").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
    lapsedAt: timestamptz("lapsed_at"),
    decision: text("decision").$type<MachineAskDecision>(),
    note: text("note"),
  },
  (table) => [
    index("machine_command_ask_user").on(table.userId),
    known(table.decision, MACHINE_ASK_DECISION),
  ],
);
