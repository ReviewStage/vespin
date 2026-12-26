import type { LiveStatement } from "@repo/database/core/live-statement";
import { Effect } from "effect";
import { SqlClient } from "effect/sql";

export const runLive = (statement: LiveStatement) =>
  Effect.flatMap(SqlClient.SqlClient, (sql) => sql.unsafe(statement.sql, [...statement.params]));
