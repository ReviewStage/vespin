import {
  BOOT_FAILURE,
  BOOT_PHASE,
  BOOT_STEP,
  type BootFailure,
  type BootPhase,
  type BootStep,
} from "@repo/features/agent-boot";
import { index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, known, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";

export const agentBootTable = pgTable(
  "agent_boot",
  {
    agentId: uuid("agent_id")
      .primaryKey()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    attempt: integer("attempt").notNull().default(1),
    phase: text("phase").$type<BootPhase>().notNull(),
    phaseAt: timestamptz("phase_at").notNull(),
    deadlineAt: timestamptz("deadline_at").notNull(),
    failure: text("failure").$type<BootFailure>(),
    step: text("step").$type<BootStep>(),
    createdAt: createdAt(),
  },
  (table) => [
    index("agent_boot_deadline").on(table.deadlineAt),
    known(table.phase, BOOT_PHASE),
    known(table.failure, BOOT_FAILURE),
    known(table.step, BOOT_STEP),
  ],
);
