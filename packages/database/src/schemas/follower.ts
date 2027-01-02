import { sql } from "drizzle-orm";
import { boolean, check, index, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { FOLLOWER_TARGET, type FollowerTargetKind } from "../storage-vocabulary.js";
import { createdAt, literal } from "./_helpers.js";
import { user } from "./auth.js";

const TARGET_KINDS = sql.join(
  Object.values(FOLLOWER_TARGET).map((kind) => literal(kind)),
  sql`, `,
);

export const follower = pgTable(
  "follower",
  {
    targetKind: text("target_kind").$type<FollowerTargetKind>().notNull(),
    targetId: uuid("target_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    machines: boolean("machines").notNull().default(false),
    createdAt: createdAt(),
  },
  (table) => [
    primaryKey({ columns: [table.targetKind, table.targetId, table.userId] }),
    index("follower_user").on(table.userId),
    check("follower_target_kind", sql`${table.targetKind} in (${TARGET_KINDS})`),
  ],
);
