import type { PgClient } from "@effect/sql-pg";
import type { SchemaRefusal } from "@repo/wire";
import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core/errors";
import type { EffectPgQueryEffectHKT, EffectPgQueryResultHKT } from "drizzle-orm/effect-postgres";
import * as PgDrizzle from "drizzle-orm/effect-postgres";
import { QueryBuilder } from "drizzle-orm/pg-core";
import type { PgEffectDatabase } from "drizzle-orm/pg-core/effect";
import { Context, Data, Effect, Layer, Option, type Schema } from "effect";
import * as SqlClient from "effect/sql/SqlClient";
import type { SqlError } from "effect/sql/SqlError";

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

export const databaseOverPgClient: Layer.Layer<Database, never, PgClient.PgClient> = Layer.effect(
  Database,
  PgDrizzle.makeWithDefaults(),
);

export const queryBuilder = new QueryBuilder({ codecs: PgDrizzle.effectPgCodecs });

export type DatabaseServices = Database | SqlClient.SqlClient;

export type QueryError = SqlError | EffectDrizzleQueryError;

export class MessagesUnreadable extends Data.TaggedError("MessagesUnreadable")<{
  readonly conversationId: string;
  readonly seq: number;
  readonly refusal: SchemaRefusal;
}> {}

export class WriteReceiptTaken extends Data.TaggedError("WriteReceiptTaken") {}

export type StoreFailure = QueryError | Schema.SchemaError | MessagesUnreadable | WriteReceiptTaken;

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
