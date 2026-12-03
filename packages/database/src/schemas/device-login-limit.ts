/**
 * device-login-limit.ts -- when a member's machine's own login to a harness reached its usage limit resets.
 *
 * A local agent runs on its machine's own login to its harness first, and
 * on the member's Settings credentials once that login is at its limit
 * (`agent-runtime-choice.ts`). The limit is the machine's, not one agent's,
 * so one row per machine and harness holds it, and every agent on that
 * machine moves off the login at its next launch rather than each finding
 * the limit for itself. The latest word on it replaces the one before; a
 * row whose reset has passed reads as no limit. Each row leaves with its
 * machine or its account.
 */

import { pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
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
  (table) => [primaryKey({ columns: [table.deviceId, table.runtime] })],
);
