import * as schemas from "@repo/database/schemas";
import * as Sentry from "@sentry/effect";
import { getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { Clock, Duration, Effect } from "effect";

const DATABASE_METRIC = {
  QUERY_MILLIS: "app.db.query_ms",
  POOL_WAIT_MILLIS: "app.db.pool.wait_ms",
  ERRORS: "app.db.errors",
} as const;

const SLOW_QUERY_MILLIS = 250;

const OTHER_OPERATION = "other";

const UNCODED = "none";

const OPERATIONS: ReadonlySet<string> = new Set([
  "select",
  "insert",
  "update",
  "delete",
  "with",
  "begin",
  "commit",
  "rollback",
  "savepoint",
  "release",
  "set",
]);

const TABLES: ReadonlySet<string> = new Set(
  Object.values(schemas).flatMap((value) => (is(value, PgTable) ? [getTableName(value)] : [])),
);

const TABLE_REFERENCE = /\b(?:from|join|into|update)\s+"([^"]+)"/gi;

function operationOf(sql: string): string {
  const word = /^\s*([a-z]+)/i.exec(sql)?.[1]?.toLowerCase();

  return word !== undefined && OPERATIONS.has(word) ? word : OTHER_OPERATION;
}

function statementName(sql: string): string {
  const named = [...sql.matchAll(TABLE_REFERENCE)].flatMap(([, table]) =>
    table !== undefined && TABLES.has(table) ? [table] : [],
  );

  return [operationOf(sql), [...new Set(named)].join(", ")].filter(Boolean).join(" ");
}

const queryReported = (sql: string, began: bigint) =>
  Effect.flatMap(Clock.monotonicTimeNanos, (ended) => {
    const queryMs = Duration.toMillis(Duration.nanos(ended - began));
    Sentry.metrics.distribution(DATABASE_METRIC.QUERY_MILLIS, queryMs, {
      unit: "millisecond",
      attributes: { operation: operationOf(sql) },
    });

    if (queryMs <= SLOW_QUERY_MILLIS) return Effect.void;

    return Effect.annotateLogs(Effect.logWarning("a database query ran slow"), {
      statement: statementName(sql),
      queryMs,
    });
  });

export const queryTimed = <A, E, R>(
  sql: string,
  query: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> =>
  Effect.flatMap(Clock.monotonicTimeNanos, (began) =>
    Effect.onExit(query, () => queryReported(sql, began)),
  );

export function poolWaitCounted(waitMs: number): void {
  Sentry.metrics.distribution(DATABASE_METRIC.POOL_WAIT_MILLIS, waitMs, { unit: "millisecond" });
}

export function databaseErrorCounted(kind: string, code: string = UNCODED): void {
  Sentry.metrics.count(DATABASE_METRIC.ERRORS, 1, { attributes: { kind, code } });
}
