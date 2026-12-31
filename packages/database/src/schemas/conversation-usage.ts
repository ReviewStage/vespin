import type { AgentPayer } from "@repo/features/agent-wire";
import {
  bigint,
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

const wholeTokens = (name: string) => bigint(name, { mode: "number" }).notNull();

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
    attributedTurns: integer("attributed_turns").notNull().default(0),
    inputTokens: tokens("input_tokens"),
    outputTokens: tokens("output_tokens"),
    cachedInputTokens: tokens("cached_input_tokens"),
  },
  (table) => [index("conversation_usage_user").on(table.userId)],
);

export const conversationUsageShares = pgTable(
  "conversation_usage_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversationUsage.conversationId, { onDelete: "cascade" }),
    model: text("model"),
    payer: text("payer").$type<AgentPayer>(),
    inputTokens: wholeTokens("input_tokens"),
    outputTokens: wholeTokens("output_tokens"),
    cachedInputTokens: wholeTokens("cached_input_tokens"),
    cacheWriteTokens: wholeTokens("cache_write_tokens"),
  },
  (table) => [
    unique("conversation_usage_shares_conversation_model_payer")
      .on(table.conversationId, table.model, table.payer)
      .nullsNotDistinct(),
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
  ],
);
