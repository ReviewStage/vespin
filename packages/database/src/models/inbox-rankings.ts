import { INBOX_PRIORITY_TIER, type InboxPriorityTier } from "@repo/features/inbox-wire";
import { literalsReadingUnknown } from "@repo/wire";
import { and, asc, desc, eq } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { CURRENT_TXID } from "../core/txid.js";
import { inboxRank, inboxRanking } from "../schemas/inbox-ranking.js";
import { InstantColumnSchema, nullable, optionalField } from "./columns.js";

type InboxRankingsEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export interface InboxRankToKeep {
  readonly itemId: string;
  readonly tier: InboxPriorityTier;
  readonly reason: string;
  readonly why?: string | undefined;
  readonly bundle?: string | undefined;
}

export interface InboxRankKept {
  readonly rankingId: string;
  readonly rankedAt: Date;
  readonly txid: string;
}

export interface InboxRankStanding {
  readonly itemId: string;
  readonly position: number;
  readonly tier: InboxPriorityTier;
  readonly reason: string;
  readonly why?: string;
  readonly bundle?: string;
}

export interface InboxRankingStanding {
  readonly rankingId: string;
  readonly rankedAt: Date;
  readonly ranks: readonly InboxRankStanding[];
}

const RankerSchema = Schema.Struct({ userId: Schema.String, agentId: Schema.String });

const insertRanking = SqlSchema.findOne({
  Request: Schema.Struct({ ...RankerSchema.fields, rankedAt: Schema.Date }),
  Result: Schema.Struct({ id: Schema.String, txid: Schema.String }),
  execute: ({ userId, agentId, rankedAt }) =>
    Database.use((db) =>
      db
        .insert(inboxRanking)
        .values({ userId, agentId, rankedAt })
        .returning({ id: inboxRanking.id, txid: CURRENT_TXID }),
    ),
});

export function keepInboxRanking(
  userId: string,
  agentId: string,
  ranks: readonly InboxRankToKeep[],
): InboxRankingsEffect<InboxRankKept> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        const rankedAt = yield* DateTime.nowAsDate;

        const ranking = yield* insertRanking({ userId, agentId, rankedAt }).pipe(
          Effect.catchTag("NoSuchElementError", Effect.die),
        );

        if (ranks.length > 0) {
          yield* Database.use((db) =>
            db.insert(inboxRank).values(
              ranks.map((rank, position) => ({
                rankingId: ranking.id,
                userId,
                itemId: rank.itemId,
                position,
                tier: rank.tier,
                reason: rank.reason,
                why: nullable(rank.why),
                bundle: nullable(rank.bundle),
              })),
            ),
          );
        }

        return { rankingId: ranking.id, rankedAt, txid: ranking.txid };
      }),
    ),
  );
}

const findCurrentRanking = SqlSchema.findOneOption({
  Request: RankerSchema,
  Result: Schema.Struct({ id: Schema.String, rankedAt: InstantColumnSchema }),
  execute: ({ userId, agentId }) =>
    Database.use((db) =>
      db
        .select({ id: inboxRanking.id, rankedAt: inboxRanking.rankedAt })
        .from(inboxRanking)
        .where(and(eq(inboxRanking.userId, userId), eq(inboxRanking.agentId, agentId)))
        .orderBy(desc(inboxRanking.rankedAt), desc(inboxRanking.id))
        .limit(1),
    ),
});

const findRanks = SqlSchema.findAll({
  Request: Schema.Struct({ userId: Schema.String, rankingId: Schema.String }),
  Result: Schema.Struct({
    itemId: Schema.String,
    position: Schema.Number,
    tier: literalsReadingUnknown(Object.values(INBOX_PRIORITY_TIER), INBOX_PRIORITY_TIER.LATER),
    reason: Schema.String,
    why: Schema.NullOr(Schema.String),
    bundle: Schema.NullOr(Schema.String),
  }),
  execute: ({ userId, rankingId }) =>
    Database.use((db) =>
      db
        .select({
          itemId: inboxRank.itemId,
          position: inboxRank.position,
          tier: inboxRank.tier,
          reason: inboxRank.reason,
          why: inboxRank.why,
          bundle: inboxRank.bundle,
        })
        .from(inboxRank)
        .where(and(eq(inboxRank.userId, userId), eq(inboxRank.rankingId, rankingId)))
        .orderBy(asc(inboxRank.position)),
    ),
});

export function currentInboxRanking(
  userId: string,
  agentId: string,
): InboxRankingsEffect<Option.Option<InboxRankingStanding>> {
  return Effect.gen(function* () {
    const ranking = yield* findCurrentRanking({ userId, agentId });

    if (Option.isNone(ranking)) return Option.none();
    const { id, rankedAt } = ranking.value;
    const rows = yield* findRanks({ userId, rankingId: id });

    return Option.some({
      rankingId: id,
      rankedAt,
      ranks: rows.map(({ why, bundle, ...rank }) => ({
        ...rank,
        ...optionalField("why", why),
        ...optionalField("bundle", bundle),
      })),
    });
  });
}
