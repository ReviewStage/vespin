import { PgClient } from "@effect/sql-pg";
import { Database, joiningReads, makeDatabase } from "@repo/database/core/query";
import { Effect, Exit, Option, Request, RequestResolver } from "effect";
import { SqlClient } from "effect/sql";
import type { SqlError } from "effect/sql/SqlError";
import { numberedFrom } from "../live/poll-sealer.js";

type Values = ReadonlyArray<ReadonlyArray<unknown>>;

interface ReadStatement {
  readonly sql: string;
  readonly params: ReadonlyArray<unknown>;
}

class JoinedRead extends Request.Class<ReadStatement, Values, SqlError> {}

const SELECT = /^\s*select\b/iu;

function joinedSql(statements: readonly ReadStatement[]): ReadStatement {
  const params: unknown[] = [];

  const reads = statements.map((statement, at) => {
    const sql = numberedFrom(params.length, statement.sql);
    params.push(...statement.params);

    return {
      held: `read_${at} as materialized (${sql}\n)`,
      rows: `(select coalesce(json_agg((select json_agg(field.value order by field.place) from json_each(row_to_json(held.*)) with ordinality as field(name, value, place))), '[]'::json) from read_${at} as held)`,
    };
  });

  return {
    sql: `with ${reads.map(({ held }) => held).join(", ")} select ${reads.map(({ rows }) => rows).join(", ")}`,
    params,
  };
}

function joiningClient(client: SqlClient.SqlClient): SqlClient.SqlClient {
  const resolver = RequestResolver.make<JoinedRead>((entries) => {
    const [first, ...others] = entries.map(({ request }) => request);

    if (first === undefined) return Effect.void;

    const read =
      others.length === 0
        ? Effect.map(client.unsafe(first.sql, first.params).values, (rows): readonly Values[] => [
            rows,
          ])
        : Effect.suspend(() => {
            const { sql, params } = joinedSql([first, ...others]);

            return Effect.map(
              client.unsafe(sql, params).values,
              // SAFETY: the joined statement answers one row, each column the rows of the read at its place.
              ([row]) => row as readonly Values[],
            );
          });

    return Effect.map(Effect.exit(read), (exit) => {
      entries.forEach((entry, at) => {
        entry.completeUnsafe(Exit.map(exit, (answers) => answers[at] ?? []));
      });
    });
  });

  return new Proxy(client, {
    get: (own, key: keyof SqlClient.SqlClient) => {
      if (key !== "unsafe") return own[key];

      return (sql: string, params: ReadonlyArray<unknown> = []) => {
        const statement = own.unsafe(sql, params);

        if (!SELECT.test(sql)) return statement;

        const values = Effect.flatMap(
          Effect.serviceOption(own.transactionService),
          (transaction) =>
            Option.isSome(transaction)
              ? statement.values
              : Effect.request(new JoinedRead({ sql, params }), resolver),
        );

        return new Proxy(statement, {
          get: (run, name: keyof typeof statement) => (name === "values" ? values : run[name]),
        });
      };
    },
  });
}

export function withReadsJoined<A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, Exclude<R, Database> | SqlClient.SqlClient> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    Effect.provideServiceEffect(
      joiningReads(effect),
      Database,
      Effect.provideService(
        makeDatabase,
        PgClient.PgClient,
        // SAFETY: Drizzle runs its statements through the client's `unsafe` and `withTransaction` alone, which every SqlClient has.
        joiningClient(client) as PgClient.PgClient,
      ),
    ),
  );
}
