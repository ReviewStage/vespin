import { boolean, integer, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, updatedAt } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { user } from "./auth.js";
import { agents } from "./domains.js";

export const agentEnvironmentVariable = agents.table(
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
  (table) => [primaryKey({ columns: [table.agentId, table.name] })],
);
