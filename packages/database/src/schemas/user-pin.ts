import { sql } from "drizzle-orm";
import { check, index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { USER_PIN_TARGET, type UserPinTargetKind } from "../user-pin-vocabulary.js";
import { literal, timestamptz } from "./_helpers.js";
import { user } from "./auth.js";

export const userPin = pgTable(
  "user_pin",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    targetKind: text("target_kind").$type<UserPinTargetKind>().notNull(),
    targetId: uuid("target_id").notNull(),
    position: text("position"),
    pinnedAt: timestamptz("pinned_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.targetKind, table.targetId] }),
    index("user_pin_target").on(table.targetKind, table.targetId),
    check(
      "user_pin_target_kind",
      sql`${table.targetKind} in (${literal(USER_PIN_TARGET.TASK)}, ${literal(USER_PIN_TARGET.AGENT)})`,
    ),
  ],
);
