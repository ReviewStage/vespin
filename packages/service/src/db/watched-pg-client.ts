import { PgClient, type PgConnection, PgPool } from "@effect/sql-pg";
import { Effect, type Scope, Stream } from "effect";
import type * as Reactivity from "effect/reactivity/Reactivity";
import * as SqlClient from "effect/sql/SqlClient";
import type { Connection } from "effect/sql/SqlConnection";
import { SqlError, UnknownError } from "effect/sql/SqlError";
import * as Statement from "effect/sql/Statement";
import { watchedCheckouts } from "./pool-checkout.js";

type Rows = <A extends object>(rows: ReadonlyArray<A>) => ReadonlyArray<A>;

const DEFAULT_MAX_CONNECTIONS = 10;

const CHANNEL_NAME_BYTES = 63;

const PG_JSON = Statement.custom<PgClient.PgCustom>("PgJson");

function connectionOver(session: PgConnection.PgConnection): Connection {
  const rows = (sql: string, params: ReadonlyArray<unknown>, prepare = true) =>
    Effect.map(session.query(sql, params, prepare), (result) => result.rows);

  const transformed = (
    read: Effect.Effect<ReadonlyArray<PgConnection.Row>, SqlError>,
    transformRows: Rows | undefined,
  ) => (transformRows === undefined ? read : Effect.map(read, transformRows));

  return {
    execute: (sql, params, transformRows) => transformed(rows(sql, params), transformRows),
    executeRaw: (sql, params) => session.query(sql, params),
    executeValues: (sql, params) => session.queryValues(sql, params),
    executeValuesUnprepared: (sql, params) => session.queryValues(sql, params, false),
    executeUnprepared: (sql, params, transformRows) =>
      transformed(rows(sql, params, false), transformRows),
    executeStream: (sql, params, transformRows) =>
      transformRows === undefined
        ? session.stream(sql, params)
        : Stream.mapArray(
            session.stream(sql, params),
            (chunk) =>
              // SAFETY: a transform maps each row to a row, so a non-empty chunk stays non-empty.
              transformRows(chunk) as typeof chunk,
          ),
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
  options: PgClient.PgPoolConfig,
): Effect.fn.Return<PgClient.PgClient, SqlError, Scope.Scope | Reactivity.Reactivity> {
  const pool = yield* PgPool.make(options);

  const spanAttributes: ReadonlyArray<readonly [string, unknown]> = [
    ...Object.entries(options.spanAttributes ?? {}),
    ["db.system.name", "postgresql"],
    ["db.namespace", options.database ?? options.username ?? "postgres"],
  ];

  const watched = watchedCheckouts(
    options.maxConnections ?? DEFAULT_MAX_CONNECTIONS,
    Statement.spanName(spanAttributes),
  );

  const get = watched(pool.get);
  const reserve = Effect.flatMap(get, (connection) => connection.pin);
  const acquirer = Effect.map(get, connectionOver);

  const transformRows =
    options.transformResultNames === undefined
      ? undefined
      : Statement.defaultTransforms(options.transformResultNames, options.transformJson).array;

  const client = yield* SqlClient.make({
    acquirer,
    borrower: (f) => Effect.scoped(Effect.flatMap(acquirer, f)),
    transactionAcquirer: Effect.map(reserve, connectionOver),
    prepareTransactionControls: true,
    commit: committed,
    releaseSavepoint: (name) => `RELEASE SAVEPOINT ${name}`,
    compiler: PgClient.makeCompiler(options.transformQueryNames, options.transformJson),
    spanAttributes,
    transformRows,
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
                session.query("SELECT pg_notify($1, $2)", [channel, payload]),
              ),
            ),
          ),
  });
});
