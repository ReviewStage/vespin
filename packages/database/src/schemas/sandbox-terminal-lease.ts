import { text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { runtime } from "./domains.js";
import { conversations } from "./storage.js";

export const sandboxTerminalLease = runtime.table("sandbox_terminal_lease", {
  conversationId: uuid("conversation_id")
    .primaryKey()
    .references(() => conversations.id, { onDelete: "cascade" }),
  credentialAt: timestamptz("credential_at"),
  credentialSession: text("credential_session"),
});
