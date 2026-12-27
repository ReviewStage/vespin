import type { LiveStatement } from "@repo/database/core/live-statement";
import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql";

export const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

interface PlanNode {
  readonly "Actual Loops": number;
  readonly Plans?: readonly PlanNode[];
}

const PlanNode: Schema.Codec<PlanNode> = Schema.Struct({
  "Actual Loops": Schema.Number,
  Plans: Schema.optionalKey(Schema.Array(Schema.suspend(() => PlanNode))),
});

const Explained = Schema.Tuple([
  Schema.Struct({ "QUERY PLAN": Schema.Tuple([Schema.Struct({ Plan: PlanNode })]) }),
]);

const mostLoopsIn = (node: PlanNode): number =>
  Math.max(node["Actual Loops"], ...(node.Plans ?? []).map(mostLoopsIn));

export const mostLoopsOf = (statement: LiveStatement) =>
  Effect.gen(function* () {
    const explained = yield* runLive({
      ...statement,
      sql: `explain (analyze, format json) ${statement.sql}`,
    });

    const [{ "QUERY PLAN": plan }] = yield* Schema.decodeUnknownEffect(Explained)(explained);

    return mostLoopsIn(plan[0].Plan);
  });
