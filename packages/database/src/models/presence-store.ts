import { eq, sql } from "drizzle-orm";
import { DateTime, Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import { memberPresence } from "../schemas/presence.js";
import { InstantColumnSchema } from "./columns.js";

type PresenceEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const upsertPresence = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, now: Schema.Date }),
  execute: ({ userId, now }) =>
    Database.use((db) =>
      db
        .insert(memberPresence)
        .values({ userId, lastActiveAt: now })
        .onConflictDoUpdate({
          target: memberPresence.userId,
          set: {
            lastActiveAt: sql`greatest(${memberPresence.lastActiveAt}, excluded.last_active_at)`,
          },
        }),
    ),
});

const upsertMessaged = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, now: Schema.Date }),
  execute: ({ userId, now }) =>
    Database.use((db) =>
      db
        .insert(memberPresence)
        .values({ userId, lastMessagedAt: now })
        .onConflictDoUpdate({
          target: memberPresence.userId,
          set: {
            lastMessagedAt: sql`greatest(${memberPresence.lastMessagedAt}, excluded.last_messaged_at)`,
          },
        }),
    ),
});

const findPresence = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ lastActiveAt: Schema.NullOr(InstantColumnSchema) }),
  execute: (userId) =>
    Database.use((db) =>
      db
        .select({ lastActiveAt: memberPresence.lastActiveAt })
        .from(memberPresence)
        .where(eq(memberPresence.userId, userId)),
    ),
});

export function stampPresence(userId: string): PresenceEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => upsertPresence({ userId, now }));
}

export function stampMessaged(userId: string): PresenceEffect<void> {
  return Effect.flatMap(DateTime.nowAsDate, (now) => upsertMessaged({ userId, now }));
}

export function readLastActive(userId: string): PresenceEffect<Option.Option<Date>> {
  return Effect.map(
    findPresence(userId),
    Option.flatMap((row) => Option.fromNullishOr(row.lastActiveAt)),
  );
}
