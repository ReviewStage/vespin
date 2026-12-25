import { and, eq, sql } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";
import { Database, type DatabaseServices, type StoreFailure } from "../core/query.js";
import type { MemberDatabase } from "../core/scoped-db.js";
import { user } from "../schemas/auth.js";

type TimeZoneEffect<A> = Effect.Effect<A, StoreFailure, DatabaseServices>;

const updateTimeZone = SqlSchema.void({
  Request: Schema.Struct({ userId: Schema.String, timeZone: Schema.String }),
  execute: ({ userId, timeZone }) =>
    Database.use((db) =>
      db
        .update(user)
        .set({ timeZone })
        .where(and(eq(user.id, userId), sql`${user.timeZone} is distinct from ${timeZone}`)),
    ),
});

const findTimeZone = SqlSchema.findOneOption({
  Request: Schema.String,
  Result: Schema.Struct({ timeZone: Schema.NullOr(Schema.String) }),
  execute: (userId) =>
    Database.use((db) =>
      db.select({ timeZone: user.timeZone }).from(user).where(eq(user.id, userId)),
    ),
});

export function writeAccountTimeZone(db: MemberDatabase, timeZone: string): TimeZoneEffect<void> {
  return updateTimeZone({ userId: db.userId, timeZone });
}

export function readAccountTimeZone(db: MemberDatabase): TimeZoneEffect<Option.Option<string>> {
  return Effect.map(
    findTimeZone(db.userId),
    Option.flatMap((row) => Option.fromNullishOr(row.timeZone)),
  );
}
