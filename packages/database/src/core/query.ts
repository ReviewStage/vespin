import type { PgClient } from "@effect/sql-pg";
import type { SchemaRefusal } from "@repo/wire";
import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core/errors";
import type { EffectPgQueryEffectHKT, EffectPgQueryResultHKT } from "drizzle-orm/effect-postgres";
import * as PgDrizzle from "drizzle-orm/effect-postgres";
import { QueryBuilder } from "drizzle-orm/pg-core";
import type { PgEffectDatabase } from "drizzle-orm/pg-core/effect";
import { Cause, Context, Data, Effect, Layer, Option, Predicate, type Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import { isSqlError, type SqlError } from "effect/sql/SqlError";
import type { Redis, RedisFailure } from "./redis.js";

export type DatabaseClient = PgEffectDatabase<EffectPgQueryEffectHKT, EffectPgQueryResultHKT>;

export class Database extends Context.Service<Database, DatabaseClient>()(
  "@repo/database/Database",
) {}

export const READ_CONCURRENCY = 3;

export const readConcurrency: Effect.Effect<number, never, SqlClient.SqlClient> = Effect.flatMap(
  SqlClient.SqlClient,
  (client) =>
    Effect.map(Effect.serviceOption(client.transactionService), (transaction) =>
      Option.isSome(transaction) ? 1 : READ_CONCURRENCY,
    ),
);

const ReadsJoined = Context.Reference<boolean>("@repo/database/ReadsJoined", {
  defaultValue: () => false,
});

export const joiningReads = Effect.provideService(ReadsJoined, true);

export const readsAtOnce = (alone: number): Effect.Effect<number | "unbounded"> =>
  Effect.map(ReadsJoined, (joined) => (joined ? "unbounded" : alone));

export const makeDatabase: Effect.Effect<DatabaseClient, never, PgClient.PgClient> =
  PgDrizzle.makeWithDefaults();

export const databaseOverPgClient: Layer.Layer<Database, never, PgClient.PgClient> = Layer.effect(
  Database,
  makeDatabase,
);

export const queryBuilder = new QueryBuilder({ codecs: PgDrizzle.effectPgCodecs });

export type DatabaseServices = Database | SqlClient.SqlClient | Redis;

export type QueryError = SqlError | EffectDrizzleQueryError;

export function violatesUnique(failure: EffectDrizzleQueryError, constraint: string): boolean {
  if (!Cause.isCause(failure.cause)) return false;

  return Option.exists(
    Cause.findErrorOption(failure.cause),
    (error) =>
      isSqlError(error) &&
      Predicate.isTagged(error.reason, "UniqueViolation") &&
      error.reason.constraint === constraint,
  );
}

export class MessagesUnreadable extends Data.TaggedError("MessagesUnreadable")<{
  readonly conversationId: string;
  readonly seq: number;
  readonly refusal: SchemaRefusal;
}> {}

export type StoreFailure = QueryError | Schema.SchemaError | MessagesUnreadable | RedisFailure;

export function inTransaction<A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | StoreFailure, R | DatabaseServices> {
  return Effect.flatMap(SqlClient.SqlClient, (client) => client.withTransaction(effect));
}

const ONE_SNAPSHOT = "set transaction isolation level repeatable read, read only";

export function inReadSnapshot<A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | SqlError, R | SqlClient.SqlClient> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(Effect.andThen(client.unsafe(ONE_SNAPSHOT), effect)),
  );
}
