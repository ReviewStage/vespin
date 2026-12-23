import { primaryKey, text } from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { ops } from "./domains.js";

export const adminFavorite = ops.table(
  "admin_favorite",
  {
    adminId: text("admin_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.adminId, table.userId] })],
);
