import type { AgentPayer } from "@repo/features/agent-wire";
import { doublePrecision, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { conversations } from "./storage.js";

const tokens = (name: string) => doublePrecision(name).notNull();

export interface StoredUsageShare {
  readonly model: string | null;
  readonly payer: AgentPayer | null;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens: number;
  readonly cacheWriteTokens: number;
}

export const conversationUsage = pgTable(
  "conversation_usage",
  {
    conversationId: uuid("conversation_id")
      .primaryKey()
      .references(() => conversations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    turns: integer("turns").notNull(),
    inputTokens: tokens("input_tokens"),
    outputTokens: tokens("output_tokens"),
    cachedInputTokens: tokens("cached_input_tokens"),
    shares: jsonb("shares").$type<readonly StoredUsageShare[]>(),
  },
  (table) => [index("conversation_usage_user").on(table.userId)],
);
