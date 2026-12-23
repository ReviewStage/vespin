import { doublePrecision, integer, primaryKey, text } from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { ops } from "./domains.js";

export const hostedUsage = ops.table(
  "hosted_usage",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    calls: integer("calls").default(0).notNull(),
    dictationSeconds: doublePrecision("dictation_seconds").default(0).notNull(),
    voiceSeconds: doublePrecision("voice_seconds").default(0).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.day] })],
);
