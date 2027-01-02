import { PgClient, type PgConnection, PgPool } from "@effect/sql-pg";
import { Effect, type Scope } from "effect";
import type * as Reactivity from "effect/reactivity/Reactivity";
import * as SqlClient from "effect/sql/SqlClient";
import type { Connection } from "effect/sql/SqlConnection";
import { SqlError, UnknownError } from "effect/sql/SqlError";
import * as Statement from "effect/sql/Statement";
import { queryTimed } from "./database-metrics.js";
import { watchedCheckouts } from "./pool-checkout.js";

type WatchedPoolConfig = Pick<
  PgClient.PgPoolConfig,
  "url" | "stream" | "minConnections" | "idleTimeout" | "connectTimeout" | "maxMessageSize"
> & { readonly maxConnections: number };

const CHANNEL_NAME_BYTES = 63;

const NOTIFY = "SELECT pg_notify($1, $2)";

const PG_JSON = Statement.custom<PgClient.PgCustom>("PgJson");

function connectionOver(session: PgConnection.PgConnection): Connection {
  const query = (sql: string, params: ReadonlyArray<unknown>, prepare?: boolean) =>
    queryTimed(sql, session.query(sql, params, prepare));

  const values = (sql: string, params: ReadonlyArray<unknown>, prepare?: boolean) =>
    queryTimed(sql, session.queryValues(sql, params, prepare));

  const rows = (sql: string, params: ReadonlyArray<unknown>, prepare?: boolean) =>
    Effect.map(query(sql, params, prepare), (result) => result.rows);

  return {
    execute: (sql, params) => rows(sql, params),
    executeRaw: (sql, params) => query(sql, params),
    executeValues: (sql, params) => values(sql, params),
    executeValuesUnprepared: (sql, params) => values(sql, params, false),
    executeUnprepared: (sql, params) => rows(sql, params, false),
    executeStream: (sql, params) => session.stream(sql, params),
  };
}

function refused(message: string, operation: string): SqlError {
  return new SqlError({
    reason: new UnknownError({ cause: new Error(message), message, operation }),
  });
}

function committed(connection: Connection): Effect.Effect<void, SqlError> {
  return Effect.flatMap(connection.executeRaw("COMMIT", []), (result) =>
    // SAFETY: `executeRaw` on a session answers the protocol's result, whose command names what ran.
    (result as PgConnection.Result).command === "ROLLBACK"
      ? Effect.fail(refused("COMMIT rolled back an aborted transaction", "commit"))
      : Effect.void,
  );
}

export const watchedPgClient = Effect.fnUntraced(function* (
  options: WatchedPoolConfig,
): Effect.fn.Return<PgClient.PgClient, SqlError, Scope.Scope | Reactivity.Reactivity> {
  const pool = yield* PgPool.make(options);

  const spanAttributes: ReadonlyArray<readonly [string, unknown]> = [
    ["db.system.name", "postgresql"],
    ["db.namespace", "postgres"],
  ];

  const watched = watchedCheckouts(options.maxConnections, Statement.spanName(spanAttributes));

  const get = watched(pool.get);
  const reserve = Effect.flatMap(get, (connection) => connection.pin);
  const acquirer = Effect.map(get, connectionOver);

  const client = yield* SqlClient.make({
    acquirer,
    borrower: (f) => Effect.scoped(Effect.flatMap(acquirer, f)),
    transactionAcquirer: Effect.map(reserve, connectionOver),
    prepareTransactionControls: true,
    commit: committed,
    releaseSavepoint: (name) => `RELEASE SAVEPOINT ${name}`,
    compiler: PgClient.makeCompiler(),
    spanAttributes,
  });

  return Object.assign(client, {
    [PgClient.TypeId]: PgClient.TypeId,
    config: options,
    json: (value: Parameters<PgClient.PgClient["json"]>[0]) => Statement.fragment([PG_JSON(value)]),
    listen: (channel: string) => Effect.flatMap(reserve, (session) => session.listen(channel)),
    notify: (channel: string, payload: string) =>
      new TextEncoder().encode(channel).byteLength > CHANNEL_NAME_BYTES
        ? Effect.fail(
            refused(
              `PostgreSQL channel names must not exceed ${CHANNEL_NAME_BYTES} UTF-8 bytes`,
              "notify",
            ),
          )
        : Effect.asVoid(
            Effect.scoped(
              Effect.flatMap(get, (session) =>
                queryTimed(NOTIFY, session.query(NOTIFY, [channel, payload])),
              ),
            ),
          ),
  });
});
