import { primaryKey, text } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { user } from "./auth.js";
import { work } from "./domains.js";

export const repositoryPin = work.table(
  "repository_pin",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    repository: text("repository").notNull(),
    pinnedAt: timestamptz("pinned_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.repository] })],
);
