import { sql } from "drizzle-orm";
import { index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";

export const forkCheckpointTable = pgTable(
  "fork_checkpoint",
  {
    version: uuid("version").primaryKey(),
    managerId: uuid("manager_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    follows: uuid("follows"),
    turnIds: uuid("turn_ids").array().notNull(),
    session: text("session"),
    publishedAt: timestamptz("published_at"),
    endedAt: timestamptz("ended_at"),
    createdAt: createdAt(),
  },
  (table) => [
    index("fork_checkpoint_manager").on(table.managerId),
    uniqueIndex("fork_checkpoint_current")
      .on(table.managerId)
      .where(sql`${table.publishedAt} is not null and ${table.endedAt} is null`),
  ],
);
