import { ROUNDS_MODE, type RoundsMode } from "@repo/features/chief-of-staff-rounds";
import { index, integer, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, known, timestamptz, updatedAt } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";

export const chiefOfStaffRound = pgTable(
  "chief_of_staff_round",
  {
    agentId: uuid("agent_id")
      .primaryKey()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    mode: text("mode").$type<RoundsMode>().notNull().default(ROUNDS_MODE.DYNAMIC),
    nextRoundAt: timestamptz("next_round_at"),
    lastRoundAt: timestamptz("last_round_at"),
    quietStreak: integer("quiet_streak").notNull().default(0),
    roundsToday: integer("rounds_today").notNull().default(0),
    roundsDay: text("rounds_day"),
    seenChangeAt: timestamptz("seen_change_at"),
    pausedUntil: timestamptz("paused_until"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("chief_of_staff_round_next").on(table.nextRoundAt),
    index("chief_of_staff_round_user").on(table.userId),
    known(table.mode, ROUNDS_MODE),
  ],
);
