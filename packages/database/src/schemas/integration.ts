import type { IntegrationRowStatus } from "@repo/features/integration-row-wire";
import type { IntegrationProvider } from "@repo/features/integration-wire";
import { foreignKey, index, jsonb, pgTable, text, uniqueIndex } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { member, user } from "./auth.js";

export const integrationConnection = pgTable(
  "integration_connection",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    provider: text("provider").$type<IntegrationProvider>().notNull(),
    connectSubject: text("connect_subject").notNull(),
    connectionName: text("connection_name").notNull(),
    label: text("label"),
    status: text("status").$type<IntegrationRowStatus>().notNull(),
    state: text("state"),
    stateIssuedAt: timestamptz("state_issued_at"),
    connectedAt: timestamptz("connected_at"),
    tools: jsonb("tools").$type<unknown>(),
    toolsHash: text("tools_hash"),
    toolsListedAt: timestamptz("tools_listed_at"),
    updatedAt: timestamptz("updated_at").notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: "integration_connection_member_fk",
      columns: [table.organizationId, table.userId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete("cascade"),
    uniqueIndex("integration_connection_workspace_user_name_idx").on(
      table.organizationId,
      table.userId,
      table.connectionName,
    ),
    uniqueIndex("integration_connection_provider_subject_idx").on(
      table.provider,
      table.connectSubject,
    ),
    uniqueIndex("integration_connection_state_idx").on(table.state),
    index("integration_connection_user_provider_idx").on(table.userId, table.provider),
  ],
);
