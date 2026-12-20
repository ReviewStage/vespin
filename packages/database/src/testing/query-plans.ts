import { Effect } from "effect";
import { SqlClient, type SqlError } from "effect/sql";

const PLANNED = "planned_statement";

export function planOf(
  statement: string,
): Effect.Effect<string, SqlError.SqlError, SqlClient.SqlClient> {
  return Effect.flatMap(SqlClient.SqlClient, (client) =>
    client.withTransaction(
      Effect.gen(function* () {
        yield* client.unsafe("set local enable_seqscan = off");
        yield* client.unsafe("set local plan_cache_mode = force_generic_plan");
        yield* client.unsafe(`prepare ${PLANNED} as ${statement}`);

        const [prepared] = yield* client.unsafe<{ readonly parameters: number }>(
          "select cardinality(parameter_types) as parameters from pg_prepared_statements where name = $1",
          [PLANNED],
        );

        const nulls = Array.from({ length: prepared?.parameters ?? 0 }, () => "null").join(", ");

        const rows = yield* client.unsafe<{ readonly "QUERY PLAN": string }>(
          nulls.length === 0
            ? `explain execute ${PLANNED}`
            : `explain execute ${PLANNED}(${nulls})`,
        );

        return rows.map((row) => row["QUERY PLAN"]).join("\n");
      }).pipe(Effect.ensuring(Effect.ignore(client.unsafe(`deallocate ${PLANNED}`)))),
    ),
  );
}
