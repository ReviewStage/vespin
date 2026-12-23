import { COMMAND_PREFIX } from "@repo/wire";
import { sql } from "drizzle-orm";
import { check, index, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { bound, timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";

export const accountAllowedCommand = pgTable(
  "account_allowed_command",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    prefix: text("prefix").array().notNull(),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "set null" }),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    unique("account_allowed_command_prefix").on(table.userId, table.prefix),
    check(
      "account_allowed_command_prefix_bound",
      sql`cardinality(${table.prefix}) between 1 and ${bound(COMMAND_PREFIX.MAX_TOKENS)}`,
    ),
    index("account_allowed_command_agent_id")
      .on(table.agentId)
      .where(sql`${table.agentId} is not null`),
  ],
);
