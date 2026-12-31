import { type AgentPayer, agentPayerSchema } from "@repo/features/agent-wire";
import { standardModelIdOf } from "@repo/features/models-wire";
import { and, eq, inArray, isNotNull, or, sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import {
  Database,
  type DatabaseServices,
  inTransaction,
  type StoreFailure,
} from "../core/query.js";
import { findRows } from "../core/rows.js";
import {
  conversationUsage,
  conversationUsageModels,
  conversationUsageShares,
} from "../schemas/conversation-usage.js";
import { conversations, turns } from "../schemas/storage.js";
import { TurnUsageColumnSchema } from "./columns.js";
import type { TurnUsageRow } from "./message-reads.js";
import { ownedBy } from "./owned-by.js";

type UsageEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const USAGE_LOCK_SEED = 59;

export interface UsageShare {
  readonly model: string | null;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens: number;
  readonly cacheWriteTokens: number;
}

interface PaidUsageShare extends UsageShare {
  readonly payer: AgentPayer | null;
}

interface PaidTurnUsageRow extends TurnUsageRow {
  readonly payer: AgentPayer | null;
}

interface UsageWhole {
  readonly turns: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens: number;
}

export interface UsageTotals {
  readonly whole: UsageWhole;
  readonly shares: readonly PaidUsageShare[];
}

const ModelShareSchema = Schema.Struct({
  model: Schema.NullOr(Schema.String),
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cachedInputTokens: Schema.Number,
  cacheWriteTokens: Schema.Number,
});

const PaidShareSchema = Schema.Struct({
  ...ModelShareSchema.fields,
  payer: Schema.NullOr(agentPayerSchema),
});

const WholeSchema = Schema.Struct({
  turns: Schema.Number,
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cachedInputTokens: Schema.Number,
});

const TargetSchema = Schema.Struct({ userId: Schema.String, conversationId: Schema.String });

const OwnTurnSchema = Schema.Struct({
  model: Schema.NullOr(Schema.String),
  payer: Schema.NullOr(agentPayerSchema),
  usage: TurnUsageColumnSchema,
  fastRefused: Schema.Boolean,
});

const findOwnTurns = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, conversationIds: Schema.Array(Schema.String) }),
  Result: OwnTurnSchema,
  execute: ({ userId, conversationIds }) =>
    Database.use((db) =>
      db
        .select({
          model: turns.model,
          payer: turns.payer,
          usage: turns.usage,
          fastRefused: turns.fastRefused,
        })
        .from(turns)
        .where(
          and(
            eq(turns.userId, userId),
            inArray(turns.conversationId, [...conversationIds]),
            isNotNull(turns.usage),
          ),
        ),
    ),
});

const everyTurnAttributed = eq(conversationUsage.attributedTurns, conversationUsage.turns);

const findStanding = SqlSchema.findAll({
  Request: TargetSchema,
  Result: Schema.Struct({ conversationId: Schema.String }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ conversationId: conversationUsage.conversationId })
        .from(conversationUsage)
        .where(
          and(
            eq(conversationUsage.conversationId, conversationId),
            eq(conversationUsage.userId, userId),
            everyTurnAttributed,
          ),
        )
        .for("update"),
    ),
});

const FAMILY_ROW_DECODERS = {
  whole: Schema.NullOr(WholeSchema),
  share: Schema.NullOr(PaidShareSchema),
  turn: Schema.NullOr(OwnTurnSchema),
};

const conversationWithoutKeptUsage = sql`case when ${conversationUsage.conversationId} is null then ${conversations.id} end`;

const findFamily = findRows({
  Request: TargetSchema,
  decode: FAMILY_ROW_DECODERS,
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({
          conversationId: conversations.id,
          whole: sql<
            typeof WholeSchema.Encoded | null
          >`case when ${conversationUsage.conversationId} is null then null else json_build_object(
            'turns', ${conversationUsage.turns},
            'inputTokens', ${conversationUsage.inputTokens},
            'outputTokens', ${conversationUsage.outputTokens},
            'cachedInputTokens', ${conversationUsage.cachedInputTokens}
          ) end`,
          share: sql<
            typeof PaidShareSchema.Encoded | null
          >`case when ${conversationUsageShares.id} is null then null else json_build_object(
            'model', ${conversationUsageShares.model},
            'payer', ${conversationUsageShares.payer},
            'inputTokens', ${conversationUsageShares.inputTokens},
            'outputTokens', ${conversationUsageShares.outputTokens},
            'cachedInputTokens', ${conversationUsageShares.cachedInputTokens},
            'cacheWriteTokens', ${conversationUsageShares.cacheWriteTokens}
          ) end`,
          turn: sql<
            typeof OwnTurnSchema.Encoded | null
          >`case when ${turns.id} is null then null else json_build_object(
            'model', ${turns.model},
            'payer', ${turns.payer},
            'usage', ${turns.usage},
            'fastRefused', ${turns.fastRefused}
          ) end`,
        })
        .from(conversations)
        .leftJoin(
          conversationUsage,
          and(eq(conversationUsage.conversationId, conversations.id), everyTurnAttributed),
        )
        .leftJoin(
          conversationUsageShares,
          eq(conversationUsageShares.conversationId, conversationUsage.conversationId),
        )
        .leftJoin(
          turns,
          and(
            eq(turns.conversationId, conversationWithoutKeptUsage),
            ownedBy(turns.userId, userId),
            isNotNull(turns.usage),
          ),
        )
        .where(
          and(
            ownedBy(conversations.userId, userId),
            or(
              eq(conversations.id, conversationId),
              eq(conversations.parentConversationId, conversationId),
            ),
          ),
        ),
    ),
});

const addWhole = SqlSchema.void({
  Request: Schema.Struct({ ...TargetSchema.fields, ...WholeSchema.fields }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(conversationUsage)
        .values({ ...row, attributedTurns: row.turns })
        .onConflictDoUpdate({
          target: conversationUsage.conversationId,
          set: {
            turns: sql`${conversationUsage.turns} + excluded.turns`,
            attributedTurns: sql`${conversationUsage.attributedTurns} + excluded.attributed_turns`,
            inputTokens: sql`${conversationUsage.inputTokens} + excluded.input_tokens`,
            outputTokens: sql`${conversationUsage.outputTokens} + excluded.output_tokens`,
            cachedInputTokens: sql`${conversationUsage.cachedInputTokens} + excluded.cached_input_tokens`,
          },
        }),
    ),
});

const addShares = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, shares: Schema.Array(PaidShareSchema) }),
  execute: ({ conversationId, shares }) =>
    Database.use((db) =>
      db
        .insert(conversationUsageShares)
        .values(shares.map((share) => ({ conversationId, ...share })))
        .onConflictDoUpdate({
          target: [
            conversationUsageShares.conversationId,
            conversationUsageShares.model,
            conversationUsageShares.payer,
          ],
          set: {
            inputTokens: sql`${conversationUsageShares.inputTokens} + excluded.input_tokens`,
            outputTokens: sql`${conversationUsageShares.outputTokens} + excluded.output_tokens`,
            cachedInputTokens: sql`${conversationUsageShares.cachedInputTokens} + excluded.cached_input_tokens`,
            cacheWriteTokens: sql`${conversationUsageShares.cacheWriteTokens} + excluded.cache_write_tokens`,
          },
        }),
    ),
});

const addPreviousDeploymentModels = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, shares: Schema.Array(ModelShareSchema) }),
  execute: ({ conversationId, shares }) =>
    Database.use((db) =>
      db
        .insert(conversationUsageModels)
        .values(shares.map((share) => ({ conversationId, ...share })))
        .onConflictDoUpdate({
          target: [conversationUsageModels.conversationId, conversationUsageModels.model],
          set: {
            inputTokens: sql`${conversationUsageModels.inputTokens} + excluded.input_tokens`,
            outputTokens: sql`${conversationUsageModels.outputTokens} + excluded.output_tokens`,
            cachedInputTokens: sql`${conversationUsageModels.cachedInputTokens} + excluded.cached_input_tokens`,
            cacheWriteTokens: sql`${conversationUsageModels.cacheWriteTokens} + excluded.cache_write_tokens`,
          },
        }),
    ),
});

const dropWhole = SqlSchema.void({
  Request: Schema.String,
  execute: (conversationId) =>
    Database.use((db) =>
      db.delete(conversationUsage).where(eq(conversationUsage.conversationId, conversationId)),
    ),
});

function cappedShare(share: UsageShare): UsageShare {
  const cachedInputTokens = Math.min(share.cachedInputTokens, share.inputTokens);

  return {
    ...share,
    cachedInputTokens,
    cacheWriteTokens: Math.min(share.cacheWriteTokens, share.inputTokens - cachedInputTokens),
  };
}

function summed(shares: readonly PaidUsageShare[]): readonly PaidUsageShare[] {
  const byModelAndPayer = new Map<string, PaidUsageShare>();

  for (const share of shares) {
    const key = JSON.stringify([share.model, share.payer]);
    const kept = byModelAndPayer.get(key);
    byModelAndPayer.set(
      key,
      kept === undefined
        ? share
        : {
            model: share.model,
            payer: share.payer,
            inputTokens: kept.inputTokens + share.inputTokens,
            outputTokens: kept.outputTokens + share.outputTokens,
            cachedInputTokens: kept.cachedInputTokens + share.cachedInputTokens,
            cacheWriteTokens: kept.cacheWriteTokens + share.cacheWriteTokens,
          },
    );
  }

  return [...byModelAndPayer.values()];
}

function wholeOf(rows: readonly TurnUsageRow[]): UsageWhole {
  return {
    turns: rows.length,
    inputTokens: rows.reduce((sum, row) => sum + row.usage.inputTokens, 0),
    outputTokens: rows.reduce((sum, row) => sum + row.usage.outputTokens, 0),
    cachedInputTokens: rows.reduce((sum, row) => sum + row.usage.cachedInputTokens, 0),
  };
}

function lockUsage(conversationId: string): UsageEffect<void> {
  return Effect.flatMap(
    SqlClient.SqlClient,
    (client) =>
      client`select pg_advisory_xact_lock(hashtextextended(${conversationId}, ${USAGE_LOCK_SEED}))`,
  );
}

function totalsOf(whole: UsageWhole, shares: readonly PaidUsageShare[]): UsageTotals {
  return { whole, shares: summed(shares) };
}

export function usageSharesOf(
  row: TurnUsageRow & { readonly payer?: AgentPayer | null },
): readonly PaidUsageShare[] {
  const { byModel, ...whole } = row.usage;

  const shares =
    byModel !== undefined && byModel.length > 0 ? byModel : [{ ...whole, model: row.model }];

  return shares.map((share) => ({
    payer: ("payer" in share ? share.payer : undefined) ?? row.payer ?? null,
    ...cappedShare({
      model: share.model !== null && row.fastRefused ? standardModelIdOf(share.model) : share.model,
      inputTokens: Math.round(share.inputTokens),
      outputTokens: Math.round(share.outputTokens),
      cachedInputTokens: Math.round(share.cachedInputTokens),
      cacheWriteTokens: Math.round(share.cacheWriteTokens ?? 0),
    }),
  }));
}

export function keepTurnUsage(
  target: { readonly userId: string; readonly conversationId: string },
  turn: PaidTurnUsageRow,
): UsageEffect<void> {
  return inTransaction(
    Effect.gen(function* () {
      yield* lockUsage(target.conversationId);
      const standing = yield* findStanding(target);

      if (standing.length === 0) yield* dropWhole(target.conversationId);

      const rows =
        standing.length > 0
          ? [turn]
          : yield* findOwnTurns({
              userId: target.userId,
              conversationIds: [target.conversationId],
            });

      yield* addWhole({ ...target, ...wholeOf(rows) });
      const shares = summed(rows.flatMap(usageSharesOf));

      if (shares.length > 0) {
        yield* addShares({ conversationId: target.conversationId, shares });

        yield* addPreviousDeploymentModels({
          conversationId: target.conversationId,
          shares: summed(shares.map((share) => ({ ...share, payer: null }))),
        });
      }
    }),
  );
}

export function forgetConversationUsage(conversationId: string): UsageEffect<void> {
  return Effect.andThen(lockUsage(conversationId), dropWhole(conversationId));
}

export function conversationUsageOf(
  userId: string,
  conversationId: string,
): UsageEffect<UsageTotals> {
  return Effect.gen(function* () {
    const family = yield* findFamily({ userId, conversationId });
    const kept = new Map<string, UsageWhole>();
    const shares: PaidUsageShare[] = [];
    const rows: PaidTurnUsageRow[] = [];

    for (const row of family) {
      if (row.whole !== null) kept.set(row.conversationId, row.whole);

      if (row.share !== null) shares.push(row.share);

      if (row.turn !== null) rows.push(row.turn);
    }

    const wholes = [...kept.values(), wholeOf(rows)];

    return totalsOf(
      {
        turns: wholes.reduce((sum, whole) => sum + whole.turns, 0),
        inputTokens: wholes.reduce((sum, whole) => sum + whole.inputTokens, 0),
        outputTokens: wholes.reduce((sum, whole) => sum + whole.outputTokens, 0),
        cachedInputTokens: wholes.reduce((sum, whole) => sum + whole.cachedInputTokens, 0),
      },
      [...shares, ...rows.flatMap(usageSharesOf)],
    );
  });
}
