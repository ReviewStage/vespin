import type { MessagePreview } from "@repo/features/message-preview-wire";
import { jsonb, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { timestamptz } from "./_helpers.js";
import { agentTable } from "./agent.js";
import { comms } from "./domains.js";

export const messageQuote = comms.table(
  "message_quote",
  {
    holderAgentId: uuid("holder_agent_id")
      .notNull()
      .references(() => agentTable.id, { onDelete: "cascade" }),
    holderMessageId: text("holder_message_id").notNull(),
    agentId: uuid("agent_id").notNull(),
    messageId: text("message_id").notNull(),
    preview: jsonb("preview").$type<MessagePreview>().notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [
    primaryKey({
      name: "message_quote_pkey",
      columns: [table.holderAgentId, table.holderMessageId, table.agentId, table.messageId],
    }),
  ],
);
