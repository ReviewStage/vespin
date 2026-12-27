import type { LiveStatement } from "@repo/database/core/live-statement";
import { Effect, Schema } from "effect";
import { SqlClient } from "effect/sql";

export const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));

interface PlanNode {
  readonly "Actual Loops": number;
  readonly "Actual Rows": number;
  readonly "Rows Removed by Filter"?: number;
  readonly Plans?: readonly PlanNode[];
}

const PlanNode: Schema.Codec<PlanNode> = Schema.Struct({
  "Actual Loops": Schema.Number,
  "Actual Rows": Schema.Number,
  "Rows Removed by Filter": Schema.optionalKey(Schema.Number),
  Plans: Schema.optionalKey(Schema.Array(Schema.suspend(() => PlanNode))),
});

const Explained = Schema.Tuple([
  Schema.Struct({ "QUERY PLAN": Schema.Tuple([Schema.Struct({ Plan: PlanNode })]) }),
]);

const mostIn = (node: PlanNode, measured: (node: PlanNode) => number): number =>
  Math.max(measured(node), ...(node.Plans ?? []).map((plan) => mostIn(plan, measured)));

const mostOf = (statement: LiveStatement, measured: (node: PlanNode) => number) =>
  Effect.gen(function* () {
    const explained = yield* runLive({
      ...statement,
      sql: `explain (analyze, format json) ${statement.sql}`,
    });

    const [{ "QUERY PLAN": plan }] = yield* Schema.decodeUnknownEffect(Explained)(explained);

    return mostIn(plan[0].Plan, measured);
  });

export const mostLoopsOf = (statement: LiveStatement) =>
  mostOf(statement, (node) => node["Actual Loops"]);

export const mostRowsReadOf = (statement: LiveStatement) =>
  mostOf(
    statement,
    (node) => node["Actual Loops"] * (node["Actual Rows"] + (node["Rows Removed by Filter"] ?? 0)),
  );
