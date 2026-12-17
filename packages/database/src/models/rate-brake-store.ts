import { sql } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { SqlClient, SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { rateBrake } from "../schemas/rate-brake.js";

type RateBrakeEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

export const RATE_BRAKE_STORE = {
  PRUNE_BATCH: 5_000,
} as const;

export interface RateBrakeHitAsk {
  readonly bucket: string;
  readonly subject: string;
  readonly windowMs: number;
  readonly maxRequestsPerWindow: number;
  readonly weight: number;
  readonly now: Date;
}

interface RateBrakeHit {
  readonly allowed: boolean;
  readonly windowStart: Date;
  readonly count: number;
}

const upsertHit = SqlSchema.findOne({
  Request: Schema.Struct({
    bucket: Schema.String,
    subject: Schema.String,
    windowMs: Schema.Int,
    maxRequestsPerWindow: Schema.Int,
    weight: Schema.Int,
    now: Schema.Date,
  }),
  Result: Schema.Struct({ windowStart: Schema.Date, count: Schema.Number }),
  execute: ({ bucket, subject, windowMs, maxRequestsPerWindow, weight, now }) => {
    const cap = maxRequestsPerWindow + 1;
    const clampedWeight = Math.min(Math.max(0, weight), cap);
    const at = sql`${now.toISOString()}::timestamptz`;
    const nextExpiresAt = new Date(now.getTime() + windowMs);
    const nextExpiresAtSql = sql`${nextExpiresAt.toISOString()}::timestamptz`;

    return Database.use((db) =>
      db
        .insert(rateBrake)
        .values({
          bucket,
          subject,
          windowStart: now,
          expiresAt: nextExpiresAt,
          count: clampedWeight,
        })
        .onConflictDoUpdate({
          target: [rateBrake.bucket, rateBrake.subject],
          set: {
            windowStart: sql`case when ${rateBrake.expiresAt} <= ${at} then ${at} else ${rateBrake.windowStart} end`,
            expiresAt: sql`case when ${rateBrake.expiresAt} <= ${at} then ${nextExpiresAtSql} else ${rateBrake.expiresAt} end`,
            count: sql`case when ${rateBrake.expiresAt} <= ${at} then ${clampedWeight} when ${rateBrake.count} > ${maxRequestsPerWindow} then ${rateBrake.count} else least(${rateBrake.count} + ${clampedWeight}, ${cap}) end`,
          },
        })
        .returning({ windowStart: rateBrake.windowStart, count: rateBrake.count }),
    );
  },
});

const deleteExpired = SqlSchema.findAll({
  Request: Schema.Struct({ now: Schema.Date, limit: Schema.Int }),
  Result: Schema.Struct({ bucket: Schema.String }),
  execute: ({ now, limit }) =>
    Effect.flatMap(
      SqlClient.SqlClient,
      (client) => client`
        delete from rate_brake
        where ctid in (
          select ctid from rate_brake
          where expires_at <= ${now.toISOString()}::timestamptz
          order by expires_at asc
          limit ${limit}
        )
          and expires_at <= ${now.toISOString()}::timestamptz
        returning bucket`,
    ),
});

export function recordRateBrakeHit(ask: RateBrakeHitAsk): RateBrakeEffect<RateBrakeHit> {
  const max = Math.max(0, Math.trunc(ask.maxRequestsPerWindow));

  return upsertHit({
    bucket: ask.bucket,
    subject: ask.subject,
    windowMs: Math.max(1, Math.trunc(ask.windowMs)),
    maxRequestsPerWindow: max,
    weight: Math.max(0, Math.ceil(ask.weight)),
    now: ask.now,
  }).pipe(
    Effect.map((row) => ({
      allowed: row.count <= max,
      windowStart: row.windowStart,
      count: row.count,
    })),
    Effect.catchTag("NoSuchElementError", (error) => Effect.die(error)),
  );
}

export function pruneExpiredRateBrakes(
  now: Date,
  limit: number = RATE_BRAKE_STORE.PRUNE_BATCH,
): RateBrakeEffect<number> {
  return Effect.map(
    deleteExpired({ now, limit: Math.max(1, Math.trunc(limit)) }),
    (rows) => rows.length,
  );
}
