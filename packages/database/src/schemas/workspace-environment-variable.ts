import {
  boolean,
  index,
  integer,
  pgTable,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, updatedAt } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { organization, user } from "./auth.js";

export const workspaceEnvironmentVariable = pgTable(
  "workspace_environment_variable",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    agentId: uuid("agent_id").references(() => agentTable.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    keyVersion: integer("key_version").notNull(),
    sealedDataKey: text("sealed_data_key").notNull(),
    sealedValue: text("sealed_value").notNull(),
    secret: boolean("secret").notNull().default(true),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("workspace_environment_variable_name").on(table.organizationId, table.name),
    unique("workspace_environment_variable_organization_agent_name")
      .on(table.organizationId, table.agentId, table.name)
      .nullsNotDistinct(),
    index("workspace_environment_variable_agent").on(table.agentId),
  ],
);
