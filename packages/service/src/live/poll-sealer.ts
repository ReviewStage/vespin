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
}

const PRESENT_COLUMN = "_live_present";

export function rowsSql(statement: LiveStatement): string {
  return `with live_rows as materialized (select true as "${PRESENT_COLUMN}", live_statement.* from (${statement.sql}\n) as live_statement) select case when row_number() over () = 1 then ${SNAPSHOT} end as "${SNAPSHOT_COLUMN}", live_rows.* from (select 1) as live_seal left join live_rows on true`;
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

  return {
    url: LIVE_POLL_URL,
    rows,
    seal: (statement) =>
      Effect.map(rows(statement), (sealed) => ({ ...sealed, digest: digestOf(sealed.rows) })),
  };
}
