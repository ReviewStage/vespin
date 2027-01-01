import { AGENT_KIND } from "@repo/features/agent-wire";
import { BILLING_TOKEN_SOURCE, type BillingTokenSource } from "@repo/features/billing-wire";
import { NO_OWNER } from "@repo/features/owner-wire";
import { and, countDistinct, eq, gte, isNotNull, lt, or, sql } from "drizzle-orm";
import { Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database } from "../core/query.js";
import type { WorkspaceDatabase } from "../core/scoped-db.js";
import { literal } from "../schemas/_helpers.js";
import { agentTable } from "../schemas/agent.js";
import { conversations, turns } from "../schemas/storage.js";
import { agentAutomationRunSql } from "./agent-name.js";
import type { AgentStoreEffect } from "./agent-store.js";
import { PRIMARY_REPOSITORY } from "./primary-repository.js";
import {
  agentsInUsageScope,
  JOINS_USAGE_MANAGER,
  type UsageScope,
  UsageScopeSchema,
  usageManager,
} from "./usage-scope.js";
import { agentVisibleTo, agentWithheldFrom } from "./workspace-store.js";

const TURN_SHARES = sql`jsonb_array_elements(case when jsonb_typeof(${turns.usage}->'byModel') = 'array' and jsonb_array_length(${turns.usage}->'byModel') > 0 then ${turns.usage}->'byModel' else jsonb_build_array(${turns.usage} || jsonb_build_object('model', ${turns.model}::text)) end)`;

const COUNT_SCHEMA = Schema.NumberFromString;

const MonthSchema = Schema.Struct({
  from: Schema.Date,
  to: Schema.Date,
  scope: UsageScopeSchema,
  timeZone: Schema.String,
});

const TOKEN_SOURCE_SQL = sql<BillingTokenSource>`case when ${agentAutomationRunSql(agentTable)} or ${agentTable.automationRunId} is not null then ${literal(BILLING_TOKEN_SOURCE.AUTOMATION)} when ${agentTable.kind} = ${literal(AGENT_KIND.MANAGER)} then ${literal(BILLING_TOKEN_SOURCE.MANAGER)} else ${literal(BILLING_TOKEN_SOURCE.INTERACTIVE)} end`;

const TokenTotalSchema = Schema.Struct({
  userId: Schema.String,
  agentId: Schema.String,
  managerId: Schema.NullOr(Schema.String),
  withheld: Schema.Boolean,
  source: Schema.Literals(Object.values(BILLING_TOKEN_SOURCE)),
  title: Schema.NullOr(Schema.String),
  repository: Schema.NullOr(Schema.String),
  payer: Schema.NullOr(Schema.String),
  day: Schema.String,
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

const findTokenTotals = (viewer: WorkspaceDatabase) =>
  SqlSchema.findAll({
    Request: MonthSchema,
    Result: TokenTotalSchema,
    execute: ({ from, to, scope, timeZone }) =>
      Database.use((db) => {
        const withheld = agentWithheldFrom(viewer);

        const shares = db
          .select({
            turnId: sql<string>`${turns.id}`.as("turn_id"),
            userId: sql<string>`coalesce(${agentTable.userId}, ${NO_OWNER})`.as("user_id"),
            agentId: sql<string>`${agentTable.id}`.as("agent_id"),
            managerId: sql<string | null>`${usageManager.id}`.as("manager_id"),
            withheld: withheld.as("withheld"),
            source: TOKEN_SOURCE_SQL.as("source"),
            title: sql<
              string | null
            >`case when ${agentVisibleTo(viewer.userId)} then ${agentTable.title} end`.as("title"),
            repository: sql<
              string | null
            >`case when not ${withheld} then ${PRIMARY_REPOSITORY} end`.as("repository"),
            payer: sql<string | null>`coalesce(${turns.payer}, ${agentTable.payer})`.as("payer"),
            day: sql<string>`to_char(${turns.settledAt} at time zone ${timeZone}, 'YYYY-MM-DD')`.as(
              "day",
            ),
            fastRefused: sql<boolean>`${turns.fastRefused}`.as("fast_refused"),
            share: TURN_SHARES.as("share"),
          })
          .from(agentTable)
          .leftJoin(usageManager, JOINS_USAGE_MANAGER)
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
              agentsInUsageScope(viewer, scope),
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
            agentId: shares.agentId,
            managerId: shares.managerId,
            withheld: shares.withheld,
            source: shares.source,
            title: shares.title,
            repository: shares.repository,
            payer: shares.payer,
            day: shares.day,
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
          .groupBy(
            shares.userId,
            shares.agentId,
            shares.managerId,
            shares.withheld,
            shares.source,
            shares.title,
            shares.repository,
            shares.payer,
            shares.day,
            model,
            shares.fastRefused,
          );
      }),
  });

export function workspaceTokenTotals(
  db: WorkspaceDatabase,
  from: Date,
  to: Date,
  scope: UsageScope,
  timeZone: string,
): AgentStoreEffect<readonly WorkspaceTokenTotal[]> {
  return findTokenTotals(db)({
    from,
    to,
    scope,
    timeZone,
  });
}
