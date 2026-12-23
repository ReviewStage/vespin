import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpAuth,
  type CustomMcpStatus,
} from "@repo/features/custom-mcp-wire";
import { integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, known, timestamptz, updatedAt } from "./_helpers.js";
import { user } from "./auth.js";

export const customMcpServer = pgTable(
  "custom_mcp_server",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    auth: text("auth").$type<CustomMcpAuth>().notNull(),
    status: text("status").$type<CustomMcpStatus>().notNull(),
    keyVersion: integer("key_version"),
    sealedDataKey: text("sealed_data_key"),
    sealedCredential: text("sealed_credential"),
    state: text("state"),
    stateIssuedAt: timestamptz("state_issued_at"),
    tools: jsonb("tools").$type<unknown>().notNull(),
    toolsListedAt: timestamptz("tools_listed_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex("custom_mcp_server_user_name_idx").on(table.userId, table.name),
    uniqueIndex("custom_mcp_server_state_idx").on(table.state),
    known(table.auth, CUSTOM_MCP_AUTH),
    known(table.status, CUSTOM_MCP_STATUS),
  ],
);
