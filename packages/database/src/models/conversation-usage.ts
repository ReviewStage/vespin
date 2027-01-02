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
import { conversationUsage, type StoredUsageShare } from "../schemas/conversation-usage.js";
import { conversations, turns } from "../schemas/storage.js";
import { TurnUsageColumnSchema, UsageSharesColumnSchema } from "./columns.js";
import type { TurnUsageRow } from "./message-reads.js";
import { ownedBy } from "./owned-by.js";

type UsageEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const USAGE_LOCK_SEED = 59;

export type UsageShare = Omit<StoredUsageShare, "payer">;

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
  readonly shares: readonly StoredUsageShare[];
}

const WholeSchema = Schema.Struct({
  turns: Schema.Number,
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cachedInputTokens: Schema.Number,
});

const KeptSchema = Schema.Struct({ ...WholeSchema.fields, shares: UsageSharesColumnSchema });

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

const findStanding = SqlSchema.findAll({
  Request: TargetSchema,
  Result: Schema.Struct({ shares: UsageSharesColumnSchema }),
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({ shares: conversationUsage.shares })
        .from(conversationUsage)
        .where(
          and(
            eq(conversationUsage.conversationId, conversationId),
            eq(conversationUsage.userId, userId),
            isNotNull(conversationUsage.shares),
          ),
        )
        .for("update"),
    ),
});

const FAMILY_ROW_DECODERS = {
  kept: Schema.NullOr(KeptSchema),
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
          kept: sql<
            typeof KeptSchema.Encoded | null
          >`case when ${conversationUsage.conversationId} is null then null else json_build_object(
            'turns', ${conversationUsage.turns},
            'inputTokens', ${conversationUsage.inputTokens},
            'outputTokens', ${conversationUsage.outputTokens},
            'cachedInputTokens', ${conversationUsage.cachedInputTokens},
            'shares', ${conversationUsage.shares}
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
          and(
            eq(conversationUsage.conversationId, conversations.id),
            isNotNull(conversationUsage.shares),
          ),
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

const keepUsage = SqlSchema.void({
  Request: Schema.Struct({ ...TargetSchema.fields, ...KeptSchema.fields }),
  execute: (row) =>
    Database.use((db) =>
      db
        .insert(conversationUsage)
        .values(row)
        .onConflictDoUpdate({
          target: conversationUsage.conversationId,
          set: {
            turns: sql`${conversationUsage.turns} + excluded.turns`,
            inputTokens: sql`${conversationUsage.inputTokens} + excluded.input_tokens`,
            outputTokens: sql`${conversationUsage.outputTokens} + excluded.output_tokens`,
            cachedInputTokens: sql`${conversationUsage.cachedInputTokens} + excluded.cached_input_tokens`,
            shares: sql`excluded.shares`,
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

function summed(shares: readonly StoredUsageShare[]): readonly StoredUsageShare[] {
  const byModelAndPayer = new Map<string, StoredUsageShare>();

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

function totalsOf(whole: UsageWhole, shares: readonly StoredUsageShare[]): UsageTotals {
  return { whole, shares: summed(shares) };
}

export function usageSharesOf(
  row: TurnUsageRow & { readonly payer?: AgentPayer | null },
): readonly StoredUsageShare[] {
  const { byModel, ...whole } = row.usage;

  const shares =
    byModel !== undefined && byModel.length > 0 ? byModel : [{ ...whole, model: row.model }];

  return shares.map((share) => ({
    payer: ("payer" in share ? share.payer : undefined) ?? row.payer ?? null,
    ...cappedShare({
      model: share.model !== null && row.fastRefused ? standardModelIdOf(share.model) : share.model,
      inputTokens: share.inputTokens,
      outputTokens: share.outputTokens,
      cachedInputTokens: share.cachedInputTokens,
      cacheWriteTokens: share.cacheWriteTokens ?? 0,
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
      const [standing] = yield* findStanding(target);

      if (standing === undefined) yield* dropWhole(target.conversationId);

      const rows =
        standing !== undefined
          ? [turn]
          : yield* findOwnTurns({
              userId: target.userId,
              conversationIds: [target.conversationId],
            });

      yield* keepUsage({
        ...target,
        ...wholeOf(rows),
        shares: summed([...(standing?.shares ?? []), ...rows.flatMap(usageSharesOf)]),
      });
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
    const wholes: UsageWhole[] = [];
    const shares: StoredUsageShare[] = [];
    const rows: PaidTurnUsageRow[] = [];

    for (const row of family) {
      if (row.kept !== null) {
        wholes.push(row.kept);
        shares.push(...row.kept.shares);
      }

      if (row.turn !== null) rows.push(row.turn);
    }

    wholes.push(wholeOf(rows));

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
