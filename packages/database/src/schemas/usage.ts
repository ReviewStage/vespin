import { bigint, date, integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { user } from "./auth.js";

export const hostedUsage = pgTable(
  "hosted_usage",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    calls: integer("calls").default(0).notNull(),
    dictationSeconds: bigint("dictation_seconds", { mode: "number" }).default(0).notNull(),
    voiceSeconds: bigint("voice_seconds", { mode: "number" }).default(0).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.day] })],
);
