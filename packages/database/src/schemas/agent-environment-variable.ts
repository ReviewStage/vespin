import { sql } from "drizzle-orm";
import { boolean, index, integer, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, updatedAt } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";

export const agentEnvironmentVariable = pgTable(
  "agent_environment_variable",
  {
    agentId: uuid("agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    keyVersion: integer("key_version").notNull(),
    sealedDataKey: text("sealed_data_key").notNull(),
    sealedValue: text("sealed_value").notNull(),
    secret: boolean("secret").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    primaryKey({ columns: [table.agentId, table.name] }),
    index("agent_environment_variable_created_by")
      .on(table.createdBy)
      .where(sql`${table.createdBy} is not null`),
    index("agent_environment_variable_updated_by")
      .on(table.updatedBy)
      .where(sql`${table.updatedBy} is not null`),
  ],
);
