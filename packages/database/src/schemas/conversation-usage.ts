import { sql } from "drizzle-orm";
import {
  check,
  doublePrecision,
  index,
  integer,
  pgTable,
  text,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { conversations } from "./storage.js";

const tokens = (name: string) => doublePrecision(name).notNull();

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
  },
  (table) => [
    index("conversation_usage_user").on(table.userId),
    check(
      "conversation_usage_counts_bound",
      sql`${table.turns} >= 0 and ${table.inputTokens} >= 0 and ${table.outputTokens} >= 0 and ${table.cachedInputTokens} >= 0`,
    ),
  ],
);

export const conversationUsageModels = pgTable(
  "conversation_usage_models",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversationUsage.conversationId, { onDelete: "cascade" }),
    model: text("model"),
    inputTokens: tokens("input_tokens"),
    outputTokens: tokens("output_tokens"),
    cachedInputTokens: tokens("cached_input_tokens"),
    cacheWriteTokens: tokens("cache_write_tokens"),
  },
  (table) => [
    unique("conversation_usage_models_conversation_model")
      .on(table.conversationId, table.model)
      .nullsNotDistinct(),
    check(
      "conversation_usage_models_counts_bound",
      sql`${table.inputTokens} >= 0 and ${table.outputTokens} >= 0 and ${table.cachedInputTokens} >= 0 and ${table.cacheWriteTokens} >= 0`,
    ),
  ],
);
