import { createHash } from "node:crypto";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { LIVE_POLL_URL, type SealedLiveQueryWire } from "@repo/features/live-wire";
import type { WireValue } from "@repo/wire";
import { Clock, Data, Effect, Predicate } from "effect";
import type { SqlClient } from "effect/sql";
import { logStoreFailure } from "../http/store-failure.js";

const SNAPSHOT_COLUMN = "_live_snapshot";

const SNAPSHOT = "pg_current_snapshot()::text";

function digestOf(rows: readonly unknown[]): string {
  const spelled = rows.map((row) => JSON.stringify(row)).toSorted();

  return createHash("md5").update(spelled.join("\n")).digest("hex");
}

export const NO_ROWS_DIGEST = digestOf([]);

class SealRefused extends Data.TaggedError("SealRefused")<{ readonly reason: string }> {}

export interface LiveSealer {
  readonly url: string;
  readonly seal: (statement: LiveStatement) => Effect.Effect<SealedLiveQueryWire, SealRefused>;
  readonly rows: (statement: LiveStatement) => Effect.Effect<SealedLiveQueryWire, SealRefused>;
  readonly sealTogether: (
    statements: readonly LiveStatement[],
  ) => Effect.Effect<readonly SealedLiveQueryWire[], SealRefused>;
}

const PRESENT_COLUMN = "_live_present";

export function rowsSql(statement: LiveStatement): string {
  return `with live_rows as materialized (select true as "${PRESENT_COLUMN}", live_statement.* from (${statement.sql}\n) as live_statement) select case when row_number() over () = 1 then ${SNAPSHOT} end as "${SNAPSHOT_COLUMN}", live_rows.* from (select 1) as live_seal left join live_rows on true`;
}

const PART_COLUMN = "_live_part";

const ROW_COLUMN = "_live_row";

const QUOTED_OR_PARAMETER = /'(?:[^']|'')*'|"(?:[^"]|"")*"|\$(\d+)/gu;

export function numberedFrom(offset: number, sql: string): string {
  return sql.replace(QUOTED_OR_PARAMETER, (found, parameter?: string) =>
    parameter === undefined ? found : `$${Number(parameter) + offset}`,
  );
}

export function togetherSql(statements: readonly LiveStatement[]): LiveStatement {
  const params: LiveStatement["params"][number][] = [];

  const parts = statements.map((statement, part) => {
    const sql = numberedFrom(params.length, statement.sql);
    params.push(...statement.params);

    return {
      held: `live_part_${part} as materialized (${sql}\n)`,
      read: `select ${part}, null, row_to_json(live_part_${part}.*) from live_part_${part}`,
    };
  });

  const seal = `select null::int as "${PART_COLUMN}", ${SNAPSHOT} as "${SNAPSHOT_COLUMN}", null::json as "${ROW_COLUMN}"`;
  const held = parts.map((part) => part.held).join(", ");

  return {
    sql: `with ${held} ${[seal, ...parts.map(({ read }) => read)].join(" union all ")}`,
    params,
  };
}

interface TogetherRow {
  readonly [PART_COLUMN]: number | null;
  readonly [SNAPSHOT_COLUMN]: string | null;
  readonly [ROW_COLUMN]: Readonly<Record<string, WireValue>> | null;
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

  const rows = (statement: LiveStatement) =>
    Effect.all({
      read: sql.unsafe<Readonly<Record<string, WireValue>>>(rowsSql(statement), statement.params),
      now: Clock.currentTimeMillis,
    }).pipe(
      Effect.tapError(logStoreFailure),
      Effect.mapError(refused),
      Effect.flatMap(({ read, now }) => {
        const snapshot = read[0]?.[SNAPSHOT_COLUMN];

        if (!Predicate.isString(snapshot)) return Effect.fail(refused());

        const carried = read.flatMap(
          ({ [SNAPSHOT_COLUMN]: _snapshot, [PRESENT_COLUMN]: present, ...row }) =>
            present === true ? [row] : [],
        );

        return Effect.succeed(sealedAt(now, { rows: carried, snapshot }));
      }),
    );

  const sealTogether = (statements: readonly LiveStatement[]) => {
    const together = togetherSql(statements);

    return Effect.all({
      read: sql.unsafe<TogetherRow>(together.sql, together.params),
      now: Clock.currentTimeMillis,
    }).pipe(
      Effect.tapError(logStoreFailure),
      Effect.mapError(refused),
      Effect.flatMap(({ read, now }) => {
        const snapshot = read.find((row) => row[PART_COLUMN] === null)?.[SNAPSHOT_COLUMN];

        if (!Predicate.isString(snapshot)) return Effect.fail(refused());
        const carried = statements.map((): Readonly<Record<string, WireValue>>[] => []);

        for (const { [PART_COLUMN]: part, [ROW_COLUMN]: row } of read) {
          if (part !== null && row !== null) carried[part]?.push(row);
        }

        return Effect.succeed(
          carried.map((rows) => sealedAt(now, { rows, snapshot, digest: digestOf(rows) })),
        );
      }),
    );
  };

  return {
    url: LIVE_POLL_URL,
    rows,
    sealTogether,
    seal: (statement) =>
      Effect.map(rows(statement), (sealed) => ({ ...sealed, digest: digestOf(sealed.rows) })),
  };
}
