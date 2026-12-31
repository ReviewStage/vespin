import { createHash } from "node:crypto";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { LIVE_POLL_URL, type SealedLiveQueryWire } from "@repo/features/live-wire";
import type { WireValue } from "@repo/wire";
import { Clock, Data, Effect, Predicate } from "effect";
import type { SqlClient } from "effect/sql";
import { logStoreFailure } from "../http/store-failure.js";

const DIGEST_COLUMN = "_live_digest";

const SNAPSHOT_COLUMN = "_live_snapshot";

type SealedRow = Readonly<
  Partial<Record<typeof DIGEST_COLUMN | typeof SNAPSHOT_COLUMN, WireValue>>
>;

const SNAPSHOT = "pg_current_snapshot()::text";

export const NO_ROWS_DIGEST = createHash("md5").update("").digest("hex");

class SealRefused extends Data.TaggedError("SealRefused")<{ readonly reason: string }> {}

export interface LiveSealer {
  readonly url: string;
  readonly digest: (statement: LiveStatement) => Effect.Effect<SealedLiveQueryWire, SealRefused>;
  readonly seal: (statement: LiveStatement) => Effect.Effect<SealedLiveQueryWire, SealRefused>;
  readonly rows: (statement: LiveStatement) => Effect.Effect<SealedLiveQueryWire, SealRefused>;
}

function digestOver(relation: string): string {
  return `(select md5(coalesce(string_agg(live_row.digest, '' order by live_row.digest collate "C"), '')) from (select md5(row_to_json(live_statement.*)::text) as digest from ${relation} as live_statement) as live_row)`;
}

function subqueryOf(statement: LiveStatement): string {
  return `(${statement.sql}\n)`;
}

function sealedSql(statement: LiveStatement): string {
  const first = (column: string) =>
    `case when row_number() over () = 1 then live_seal."${column}" end as "${column}"`;

  return `with live_rows as materialized ${subqueryOf(statement)} select ${first(DIGEST_COLUMN)}, ${first(SNAPSHOT_COLUMN)}, live_rows.* from (select ${digestOver("live_rows")} as "${DIGEST_COLUMN}", ${SNAPSHOT} as "${SNAPSHOT_COLUMN}") as live_seal left join live_rows on true`;
}

const PRESENT_COLUMN = "_live_present";

export function rowsSql(statement: LiveStatement): string {
  return `select case when row_number() over () = 1 then ${SNAPSHOT} end as "${SNAPSHOT_COLUMN}", live_rows.* from (select 1) as live_seal left join (select true as "${PRESENT_COLUMN}", live_statement.* from ${subqueryOf(statement)} as live_statement) as live_rows on true`;
}

export function sealedAt<Read extends object>(now: number, read: Read) {
  return {
    capability: LIVE_POLL_URL,
    queryFingerprint: LIVE_POLL_URL,
    expiresAt: now,
    ...read,
  };
}

export function pollSealer(sql: SqlClient.SqlClient): LiveSealer {
  const refused = () => new SealRefused({ reason: "the statement could not be read" });

  const answered = <Row extends object, Read extends object>(
    query: string,
    statement: LiveStatement,
    readOf: (rows: readonly Row[]) => Read | undefined,
  ) =>
    Effect.all({
      rows: sql.unsafe<Row>(query, statement.params),
      now: Clock.currentTimeMillis,
    }).pipe(
      Effect.tapError(logStoreFailure),
      Effect.mapError(refused),
      Effect.flatMap(({ rows, now }) => {
        const read = readOf(rows);

        return read === undefined ? Effect.fail(refused()) : Effect.succeed(sealedAt(now, read));
      }),
    );

  return {
    url: LIVE_POLL_URL,
    digest: (statement) =>
      answered(
        `select ${digestOver(subqueryOf(statement))} as digest, ${SNAPSHOT} as snapshot`,
        statement,
        ([first]: readonly { readonly digest: unknown; readonly snapshot: unknown }[]) => {
          const digest = first?.digest;
          const snapshot = first?.snapshot;

          return Predicate.isString(digest) && Predicate.isString(snapshot)
            ? { digest, snapshot }
            : undefined;
        },
      ),
    seal: (statement) =>
      answered(sealedSql(statement), statement, (read: readonly SealedRow[]) => {
        const digest = read[0]?.[DIGEST_COLUMN];
        const snapshot = read[0]?.[SNAPSHOT_COLUMN];

        if (!Predicate.isString(digest) || !Predicate.isString(snapshot)) return undefined;

        const rows =
          digest === NO_ROWS_DIGEST
            ? []
            : read.map(({ [DIGEST_COLUMN]: _digest, [SNAPSHOT_COLUMN]: _snapshot, ...row }) => row);

        return { rows, digest, snapshot };
      }),
    rows: (statement) =>
      answered(
        rowsSql(statement),
        statement,
        (read: readonly Readonly<Record<string, WireValue>>[]) => {
          const snapshot = read[0]?.[SNAPSHOT_COLUMN];

          if (!Predicate.isString(snapshot)) return undefined;

          const rows = read.flatMap(
            ({ [SNAPSHOT_COLUMN]: _snapshot, [PRESENT_COLUMN]: present, ...row }) =>
              present === true ? [row] : [],
          );

          return { rows, snapshot };
        },
      ),
  };
}
