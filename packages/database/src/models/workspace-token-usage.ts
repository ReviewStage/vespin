/**
 * workspace-token-usage.ts -- one workspace's month of model tokens: every settled turn of its agents and their workers, summed by member and model.
 *
 * A turn is the workspace's where it ran in the conversation of one of the
 * workspace's agents, or in a worker's conversation delegated from one, and
 * it falls in the UTC month it settled in. Its counts are taken by the model
 * each step ran on where its row keeps that breakdown, and whole at the
 * row's model where it does not (`../schemas/storage.ts`'s
 * `StoredTurnUsage`), so a turn that changed model counts toward each. The
 * member is the agent's starter, whoever's turn row it is. Every read names
 * its workspace, so none answers another workspace's turns.
 */

import { and, countDistinct, eq, gte, isNotNull, lt, or, sql } from "drizzle-orm";
import { Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import { agentTable } from "../schemas/agent.js";
import { conversations, turns } from "../schemas/storage.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { utcMonthOf } from "./usage-charges.js";

/** A turn's counts by model: its row's breakdown where it keeps one, else its whole at the row's model. */
const TURN_SHARES = sql`jsonb_array_elements(case when jsonb_typeof(${turns.usage}->'byModel') = 'array' and jsonb_array_length(${turns.usage}->'byModel') > 0 then ${turns.usage}->'byModel' else jsonb_build_array(${turns.usage} || jsonb_build_object('model', ${turns.model}::text)) end)`;

/** A sum of a count across shares, as a number: Postgres sums a numeric, read as text. */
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

/**
 * One member's tokens on one model in a month, and how many turns ran on
 * it; `fastRefused` parts the turns whose fast steps Anthropic refused,
 * which ran and were billed at standard speed.
 */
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
            // Note that a turn settled in the month was queued before its end, which bounds the read along the conversation's index by queue time.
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

/**
 * The tokens of the workspace's agents and their workers in the UTC month
 * the instant falls in, by the agents' starter and the model each step ran
 * on, or the named member's own alone; a member or model with none is left
 * out.
 */
export function workspaceMonthTokenTotals(
  organizationId: string,
  instant: Date,
  member: string | null,
): AgentStoreEffect<readonly WorkspaceTokenTotal[]> {
  return findTokenTotals({ organizationId, member, ...utcMonthOf(instant) });
}
