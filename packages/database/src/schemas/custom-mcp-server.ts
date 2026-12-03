import type { CustomMcpAuth, CustomMcpStatus } from "@repo/features/custom-mcp-wire";
import { integer, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, timestamptz, updatedAt } from "./_helpers.js";
import { user } from "./auth.js";

/**
 * custom-mcp-server.ts -- a member's own remote MCP server, added as an integration of theirs, its credential sealed.
 *
 * One row per server, its name held once per member: the name is the
 * connection's name everywhere an integration's is, a slug no built-in
 * integration goes by (`@repo/features/custom-mcp-wire`), never renamed. A
 * server that signs in with a header holds that header's name and value
 * sealed by `models/provider-key-seal.ts` under the same ring as the
 * provider keys, with purposes of its own and the member and the row bound
 * beside them, so no column holds the credential or its data key in the
 * clear and a sealed credential moved onto another row fails to open; an
 * open server holds none. A server that signs in with OAuth holds its
 * client's registration, its grant, and, while a sign-in waits on the
 * browser, its PKCE verifier, sealed the same way, and `state` is the one
 * value that sign-in carries back to the callback. Removing a server deletes
 * its row, and every row goes with its member's account.
 *
 * `tools` is the list the server last gave, as a model is shown it, which
 * the add's own connection test first lists; it holds tool names, words,
 * and schemas, never a credential.
 */
export const customMcpServer = pgTable(
  "custom_mcp_server",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The member's name for it, `my-server`: its connection's name. */
    name: text("name").notNull(),
    /** Its https address. */
    url: text("url").notNull(),
    /** `CUSTOM_MCP_AUTH`: how the service signs in to it. */
    auth: text("auth").$type<CustomMcpAuth>().notNull(),
    /** `CUSTOM_MCP_STATUS`: where it stands. */
    status: text("status").$type<CustomMcpStatus>().notNull(),
    /** The version of the deployment's key-encryption key the data key is wrapped under; null where it holds no credential. */
    keyVersion: integer("key_version"),
    /** base64 of nonce, ciphertext, and tag: the data key under the key-encryption key; null where it holds no credential. */
    sealedDataKey: text("sealed_data_key"),
    /** base64 of nonce, ciphertext, and tag: the credential under the data key; null where it holds none. */
    sealedCredential: text("sealed_credential"),
    /** The OAuth sign-in under way's own value, which only its callback carries back; null when none is. */
    state: text("state"),
    /** When the sign-in under way began; null when none is. */
    stateIssuedAt: timestamptz("state_issued_at"),
    /** The tools the server last listed, as a model is shown them; none until an OAuth server's first sign-in lists them. */
    tools: jsonb("tools").$type<unknown>().notNull(),
    /** When the read that listed `tools` began. */
    toolsListedAt: timestamptz("tools_listed_at").notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    // One server of a name per member; a member's servers are read by it.
    uniqueIndex("custom_mcp_server_user_name_idx").on(table.userId, table.name),
    // The callback finds its sign-in by its state alone.
    uniqueIndex("custom_mcp_server_state_idx").on(table.state),
  ],
);
