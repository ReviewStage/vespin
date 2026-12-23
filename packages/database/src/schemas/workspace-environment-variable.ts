import { boolean, integer, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, updatedAt } from "./_helpers.js";
import { organization, user } from "./auth.js";
import { work } from "./domains.js";

export const workspaceEnvironmentVariable = work.table(
  "workspace_environment_variable",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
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
  ],
);
