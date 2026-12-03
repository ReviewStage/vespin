import { and, countDistinct, eq, gte, isNotNull, lt, or, sql } from "drizzle-orm";
import { Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { conversations, turns } from "../schemas/storage.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { utcMonthOf } from "./usage-charges.js";

const TURN_SHARES = sql`jsonb_array_elements(case when jsonb_typeof(${turns.usage}->'byModel') = 'array' and jsonb_array_length(${turns.usage}->'byModel') > 0 then ${turns.usage}->'byModel' else jsonb_build_array(${turns.usage} || jsonb_build_object('model', ${turns.model}::text)) end)`;

const COUNT_SCHEMA = Schema.NumberFromString;

const MonthSchema = Schema.Struct({
  organizationId: Schema.String,
  from: Schema.Date,
  to: Schema.Date,
  member: Schema.NullOr(Schema.String),
});

const TokenTotalSchema = Schema.Struct({
  userId: Schema.String,
  model: Schema.NullOr(Schema.String),
  fastRefused: Schema.Boolean,
  turns: Schema.Number,
  inputTokens: COUNT_SCHEMA,
  outputTokens: COUNT_SCHEMA,
  cachedInputTokens: COUNT_SCHEMA,
  reasoningTokens: COUNT_SCHEMA,
  cacheWriteTokens: COUNT_SCHEMA,
});

export type WorkspaceTokenTotal = typeof TokenTotalSchema.Type;

const findTokenTotals = SqlSchema.findAll({
  Request: MonthSchema,
  Result: TokenTotalSchema,
  execute: ({ organizationId, from, to, member }) =>
    Database.use((db) => {
      const shares = db
        .select({
          turnId: sql<string>`${turns.id}`.as("turn_id"),
          userId: sql<string>`${agentTable.userId}`.as("user_id"),
          fastRefused: sql<boolean>`${turns.fastRefused}`.as("fast_refused"),
          share: TURN_SHARES.as("share"),
        })
        .from(agentTable)
        .innerJoin(
          conversations,
          or(
            eq(conversations.id, agentTable.conversationId),
            eq(conversations.parentConversationId, agentTable.conversationId),
          ),
        )
        .innerJoin(turns, eq(turns.conversationId, conversations.id))
        .where(
          and(
            eq(agentTable.organizationId, organizationId),
            member === null ? undefined : eq(agentTable.userId, member),
            isNotNull(turns.usage),
            gte(turns.settledAt, from),
            lt(turns.settledAt, to),
            lt(turns.queuedAt, to),
          ),
        )
        .as("shares");

      const summed = (field: string) =>
        sql<string>`coalesce(sum((${shares.share}->>${field})::numeric), 0)::text`;

      const model = sql<string | null>`${shares.share}->>'model'`;

      return db
        .select({
          userId: shares.userId,
          model,
          fastRefused: shares.fastRefused,
          turns: countDistinct(shares.turnId),
          inputTokens: summed("inputTokens"),
          outputTokens: summed("outputTokens"),
          cachedInputTokens: summed("cachedInputTokens"),
          reasoningTokens: summed("reasoningTokens"),
          cacheWriteTokens: summed("cacheWriteTokens"),
        })
        .from(shares)
        .groupBy(shares.userId, model, shares.fastRefused);
    }),
});

export function workspaceMonthTokenTotals(
  organizationId: string,
  instant: Date,
  member: string | null,
): AgentStoreEffect<readonly WorkspaceTokenTotal[]> {
  return findTokenTotals({ organizationId, member, ...utcMonthOf(instant) });
}
