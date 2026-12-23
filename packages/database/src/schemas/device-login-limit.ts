import { index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import type { ConversationRuntime } from "../storage-vocabulary.js";
import { timestamptz } from "./_helpers.js";
import { user } from "./auth.js";
import { device } from "./device.js";

export const deviceLoginLimit = pgTable(
  "device_login_limit",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => device.id, { onDelete: "cascade" }),
    runtime: text("runtime").$type<ConversationRuntime>().notNull(),
    resetsAt: timestamptz("resets_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.deviceId, table.runtime] }),
    index("device_login_limit_user_id").on(table.userId),
  ],
);
