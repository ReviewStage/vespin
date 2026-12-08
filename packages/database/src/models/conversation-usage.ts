import { standardModelIdOf } from "@repo/features/models-wire";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { conversationUsage, conversationUsageModels } from "../schemas/conversation-usage.js";
import { conversations } from "../schemas/storage.js";
import type { TurnUsageColumnSchema } from "./columns.js";
import { type TurnUsageRow, turnUsagesOf } from "./message-reads.js";

type UsageEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const USAGE_LOCK_SEED = 59;

export interface UsageShare {
  readonly model: string | null;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens: number;
  readonly cacheWriteTokens: number;
}

export interface UsageWhole {
  readonly turns: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens: number;
}

export interface UsageTotals {
  readonly whole: UsageWhole;
  readonly shares: readonly UsageShare[];
}

const ModelsSchema = Schema.Struct({
  model: Schema.NullOr(Schema.String),
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cachedInputTokens: Schema.Number,
  cacheWriteTokens: Schema.Number,
});

const WholeSchema = Schema.Struct({
  turns: Schema.Number,
  inputTokens: Schema.Number,
  outputTokens: Schema.Number,
  cachedInputTokens: Schema.Number,
});

const TargetSchema = Schema.Struct({ userId: Schema.String, conversationId: Schema.String });

const findParent = SqlSchema.findAll({
  Request: Schema.String,
  Result: Schema.Struct({ parentConversationId: Schema.NullOr(Schema.String) }),
  execute: (conversationId) =>
    Database.use((db) =>
      db
        .select({ parentConversationId: conversations.parentConversationId })
        .from(conversations)
        .where(eq(conversations.id, conversationId)),
    ),
});

const findWhole = SqlSchema.findAll({
  Request: TargetSchema,
  Result: WholeSchema,
  execute: ({ userId, conversationId }) =>
    Database.use((db) =>
      db
        .select({
          turns: conversationUsage.turns,
          inputTokens: conversationUsage.inputTokens,
          outputTokens: conversationUsage.outputTokens,
          cachedInputTokens: conversationUsage.cachedInputTokens,
        })
        .from(conversationUsage)
        .where(
          and(
            eq(conversationUsage.conversationId, conversationId),
            eq(conversationUsage.userId, userId),
          ),
        ),
    ),
});

const findModels = SqlSchema.findAll({
  Request: Schema.String,
  Result: ModelsSchema,
  execute: (conversationId) =>
    Database.use((db) =>
      db
        .select({
          model: conversationUsageModels.model,
          inputTokens: conversationUsageModels.inputTokens,
          outputTokens: conversationUsageModels.outputTokens,
          cachedInputTokens: conversationUsageModels.cachedInputTokens,
          cacheWriteTokens: conversationUsageModels.cacheWriteTokens,
        })
        .from(conversationUsageModels)
        .where(eq(conversationUsageModels.conversationId, conversationId)),
    ),
});

const addWhole = SqlSchema.void({
  Request: Schema.Struct({ ...TargetSchema.fields, ...WholeSchema.fields }),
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
          },
        }),
    ),
});

const addModels = SqlSchema.void({
  Request: Schema.Struct({ conversationId: Schema.String, shares: Schema.Array(ModelsSchema) }),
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

const dropWholes = SqlSchema.void({
  Request: Schema.Array(Schema.String),
  execute: (conversationIds) =>
    Database.use((db) =>
      db
        .delete(conversationUsage)
        .where(inArray(conversationUsage.conversationId, [...conversationIds])),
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

function summed(shares: readonly UsageShare[]): readonly UsageShare[] {
  const byModel = new Map<string | null, UsageShare>();

  for (const share of shares) {
    const kept = byModel.get(share.model);
    byModel.set(
      share.model,
      kept === undefined
        ? share
        : {
            model: share.model,
            inputTokens: kept.inputTokens + share.inputTokens,
            outputTokens: kept.outputTokens + share.outputTokens,
            cachedInputTokens: kept.cachedInputTokens + share.cachedInputTokens,
            cacheWriteTokens: kept.cacheWriteTokens + share.cacheWriteTokens,
          },
    );
  }

  return [...byModel.values()];
}

function wholeOf(rows: readonly TurnUsageRow[]): UsageWhole {
  return {
    turns: rows.length,
    inputTokens: rows.reduce((sum, row) => sum + row.usage.inputTokens, 0),
    outputTokens: rows.reduce((sum, row) => sum + row.usage.outputTokens, 0),
    cachedInputTokens: rows.reduce((sum, row) => sum + row.usage.cachedInputTokens, 0),
  };
}

function rootsOf(conversationId: string): UsageEffect<readonly string[]> {
  return Effect.map(findParent(conversationId), ([row]) =>
    row?.parentConversationId == null
      ? [conversationId]
      : [conversationId, row.parentConversationId],
  );
}

function lockUsage(conversationIds: readonly string[]): UsageEffect<void> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    Effect.forEach(
      conversationIds,
      (id) => client`select pg_advisory_xact_lock(hashtextextended(${id}, ${USAGE_LOCK_SEED}))`,
      { discard: true },
    ),
  );
}

function keptInto(
  userId: string,
  conversationId: string,
  added: readonly TurnUsageRow[],
): UsageEffect<void> {
  return Effect.gen(function* () {
    const standing = yield* findWhole({ userId, conversationId });

    const rows = standing.length > 0 ? added : yield* turnUsagesOf(userId, conversationId);

    yield* addWhole({ userId, conversationId, ...wholeOf(rows) });
    const shares = summed(rows.flatMap(usageSharesOf));

    if (shares.length > 0) yield* addModels({ conversationId, shares });
  });
}

export function usageSharesOf(row: TurnUsageRow): readonly UsageShare[] {
  const { byModel, ...whole } = row.usage;

  const shares =
    byModel !== undefined && byModel.length > 0 ? byModel : [{ ...whole, model: row.model }];

  return shares.map((share) =>
    cappedShare({
      model: share.model !== null && row.fastRefused ? standardModelIdOf(share.model) : share.model,
      inputTokens: share.inputTokens,
      outputTokens: share.outputTokens,
      cachedInputTokens: share.cachedInputTokens,
      cacheWriteTokens: share.cacheWriteTokens ?? 0,
    }),
  );
}

export function keepTurnUsage(
  target: { readonly userId: string; readonly conversationId: string },
  turn: {
    readonly model: string | null;
    readonly fastRefused: boolean;
    readonly usage: typeof TurnUsageColumnSchema.Type;
  },
): UsageEffect<void> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const roots = yield* rootsOf(target.conversationId);
        yield* lockUsage(roots);
        yield* Effect.forEach(roots, (root) => keptInto(target.userId, root, [turn]), {
          discard: true,
        });
      }),
    ),
  );
}

export function forgetConversationUsage(conversationId: string): UsageEffect<void> {
  return Effect.gen(function* () {
    const roots = yield* rootsOf(conversationId);
    yield* lockUsage(roots);
    yield* dropWholes(roots);
  });
}

export function conversationUsageOf(
  userId: string,
  conversationId: string,
): UsageEffect<Option.Option<UsageTotals>> {
  return Effect.gen(function* () {
    const [whole] = yield* findWhole({ userId, conversationId });

    if (whole === undefined) return Option.none();

    return Option.some({ whole, shares: yield* findModels(conversationId) });
  });
}
