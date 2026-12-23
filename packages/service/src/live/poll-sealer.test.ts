import { expect, it } from "@effect/vitest";
import { liveStatementOf } from "@repo/database/core/live-statement";
import { queryBuilder } from "@repo/database/core/query";
import { getTestDB } from "@repo/database/testing";
import { sql } from "drizzle-orm";
import { Effect, Option } from "effect";
import { SqlClient } from "effect/sql";
import { pollSealer } from "./poll-sealer.js";

const ROWS = 3;

const statement = Option.getOrThrow(
  liveStatementOf(
    queryBuilder
      .select({ evaluated: sql`evaluated(live_source.id)`.as("evaluated") })
      .from(sql`generate_series(1, ${ROWS}::int) as live_source(id)`),
  ),
);

it.layer(getTestDB())("a live read's digest", (it) => {
  it.effect("computes each row's columns once", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      yield* client.unsafe("create sequence evaluations");
      yield* client.unsafe(
        "create function evaluated(id int) returns bigint language sql stable as $$ select nextval('evaluations') $$",
      );

      yield* pollSealer(client).digest(statement);

      const [evaluations] = yield* client.unsafe<{ readonly count: number }>(
        "select last_value::int as count from evaluations",
      );

      expect(evaluations?.count).toBe(ROWS);
    }),
  );
});
