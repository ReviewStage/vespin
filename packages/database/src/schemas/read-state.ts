import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import { READ_STATE_TARGET, type ReadStateTargetKind } from "../read-state-vocabulary.js";
import { literal, timestamptz } from "./_helpers.js";
import { user } from "./auth.js";

const TARGET_KINDS = sql.join(Object.values(READ_STATE_TARGET).map(literal), sql`, `);

export const readState = pgTable(
  "read_state",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    targetKind: text("target_kind").$type<ReadStateTargetKind>().notNull(),
    targetId: text("target_id").notNull(),
    scopeId: text("scope_id").notNull().default(""),
    readThrough: timestamptz("read_through"),
    markedUnread: boolean("marked_unread").notNull().default(false),
    doneThrough: timestamptz("done_through"),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.targetKind, table.targetId, table.scopeId] }),
    index("read_state_target").on(table.targetKind, table.targetId),
    check("read_state_target_kind", sql`${table.targetKind} in (${TARGET_KINDS})`),
  ],
);
