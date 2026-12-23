import type { BootFailure, BootPhase, BootStep } from "@repo/features/agent-boot";
import { index, integer, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { agents } from "./domains.js";

export const agentBootTable = agents.table(
  "boot",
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
  (table) => [index("agent_boot_deadline").on(table.deadlineAt)],
);
