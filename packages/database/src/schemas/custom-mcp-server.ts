import type { CustomMcpAuth, CustomMcpStatus } from "@repo/features/custom-mcp-wire";
import {
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, timestamptz, updatedAt } from "./_helpers.js";
import { member, user } from "./auth.js";

export const customMcpServer = pgTable(
  "custom_mcp_server",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    organizationId: text("organization_id").notNull(),
    name: text("name").notNull(),
    url: text("url").notNull(),
    auth: text("auth").$type<CustomMcpAuth>().notNull(),
    status: text("status").$type<CustomMcpStatus>().notNull(),
    keyVersion: integer("key_version"),
    sealedDataKey: text("sealed_data_key"),
    sealedCredential: text("sealed_credential"),
    sealedServerId: uuid("sealed_server_id").notNull(),
    state: text("state"),
    stateIssuedAt: timestamptz("state_issued_at"),
    tools: jsonb("tools").$type<unknown>().notNull(),
    toolsListedAt: timestamptz("tools_listed_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("custom_mcp_server_workspace_user_name_idx").on(
      table.organizationId,
      table.userId,
      table.name,
    ),
    foreignKey({
      name: "custom_mcp_server_member_fk",
      columns: [table.organizationId, table.userId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete("cascade"),
    uniqueIndex("custom_mcp_server_state_idx").on(table.state),
    index("custom_mcp_server_user_id").on(table.userId),
  ],
);
