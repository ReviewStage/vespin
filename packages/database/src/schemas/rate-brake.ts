import { index, integer, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";

export const rateBrake = pgTable(
  "rate_brake",
  {
    bucket: text("bucket").notNull(),
    subject: text("subject").notNull(),
    windowStart: timestamptz("window_start").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
    count: integer("count").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.bucket, table.subject] }),
    index("rate_brake_expires_at_idx").on(table.expiresAt),
  ],
);
