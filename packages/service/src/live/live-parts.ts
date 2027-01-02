import type { LiveStatement } from "@repo/database/core/live-statement";
import type { AnyLiveRead, LiveReadParams } from "@repo/features/live-read";
import { LIVE_POLL_URL, type SealedLiveQueryWire } from "@repo/features/live-wire";
import { Clock, Duration, Effect, Record as EffectRecord, Option } from "effect";
import { SqlClient } from "effect/sql";
import { lanedUnheld } from "../http/held-read.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { logStoreFailureAmong } from "../http/store-failure.js";
import type { LiveTopics } from "../sync/live-query.js";
import { type BoundLiveRead, type PartOf, WATCHED_LOOK } from "./live-read-binding.js";
import { type LiveSealer, NO_ROWS_DIGEST, pollSealer, sealedAt } from "./poll-sealer.js";

export const LIVE_POLL_HOLD = {
  LOOK: Duration.seconds(3),
  WATCHED_LOOK,
} as const;

const LIVE_PART_CONCURRENCY = 3;

const NO_ROWS: LiveStatement = { sql: "select where false", params: [] };

export const RETIRED_PART: Option.Option<LiveStatement> = Option.some(NO_ROWS);

function noRowsBeside(read: SealedLiveQueryWire): SealedLiveQueryWire {
  return {
    ...read,
    ...(read.rows !== undefined && { rows: [] }),
    ...(read.digest !== undefined && { digest: NO_ROWS_DIGEST }),
  };
}

export const PARTS_READ = {
  SIDE_BY_SIDE: "side-by-side",
  ONE_CONNECTION: "one-connection",
} as const;

export type PartsRead = (typeof PARTS_READ)[keyof typeof PARTS_READ];

export function partsReadOf(first: boolean): PartsRead {
  return first ? PARTS_READ.SIDE_BY_SIDE : PARTS_READ.ONE_CONNECTION;
}

export function wokenBy<Part extends string>(
  queries: Record<Part, SealedLiveQueryWire>,
  txids: readonly string[],
): Record<Part, SealedLiveQueryWire> {
  if (txids.length === 0) return queries;

  return EffectRecord.map(queries, (sealed) => ({ ...sealed, txids }));
}

export interface ReadParts<Part extends string> {
  readonly url: string;
  readonly queries: Record<Part, SealedLiveQueryWire>;
}

type PartRead = (sealer: LiveSealer) => LiveSealer["seal"];

function onOneConnection<A, E, R>(sql: SqlClient.SqlClient, effect: Effect.Effect<A, E, R>) {
  return Effect.scoped(
    Effect.flatMap(sql.reserve, (connection) =>
      Effect.provideService(effect, sql.transactionService, [connection, 0]),
    ),
  );
}

export function readParts<Part extends string>(
  statements: Readonly<Record<Part, LiveStatement>>,
  how: PartRead,
  reading: PartsRead,
): Effect.Effect<ReadParts<Part>, HostedRefusal, SqlClient.SqlClient> {
  return Effect.flatMap(SqlClient.SqlClient, (sql) => {
    const sealer = pollSealer(sql);
    const read = how(sealer);
    const declared = Object.entries<LiveStatement>(statements);
    const live = declared.filter(([, statement]) => statement !== NO_ROWS);
    const entries = live.length === 0 ? declared : live;
    const oneConnection = reading === PARTS_READ.ONE_CONNECTION && entries.length > 1;

    const parts = Effect.forEach(
      entries,
      ([part, statement]) => Effect.map(read(statement), (sealed) => [part, sealed] as const),
      { concurrency: oneConnection ? 1 : LIVE_PART_CONCURRENCY },
    );

    return Effect.map(oneConnection ? onOneConnection(sql, parts) : parts, (sealed) => {
      const answered = new Map(sealed);
      const [beside] = answered.values();

      return {
        url: sealer.url,
        // SAFETY: every part of `statements` is read above or holds no rows, and no other.
        queries: Object.fromEntries(
          declared.map(([part]) => [part, answered.get(part) ?? (beside && noRowsBeside(beside))]),
        ) as Record<Part, SealedLiveQueryWire>,
      };
    });
  }).pipe(
    Effect.tapError(logStoreFailureAmong),
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );
}

export function readPartsTogether<Part extends string>(
  statements: Readonly<Record<Part, LiveStatement>>,
): Effect.Effect<ReadParts<Part>, HostedRefusal, SqlClient.SqlClient> {
  return Effect.flatMap(SqlClient.SqlClient, (sql) => {
    const sealer = pollSealer(sql);
    const parts = Object.keys(statements);

    return Effect.map(sealer.sealTogether(Object.values<LiveStatement>(statements)), (sealed) => ({
      url: sealer.url,
      // SAFETY: each statement is sealed at its own place, under its part's name.
      queries: Object.fromEntries(parts.map((part, at) => [part, sealed[at]])) as Record<
        Part,
        SealedLiveQueryWire
      >,
    }));
  }).pipe(
    Effect.tapError(logStoreFailureAmong),
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );
}

export function emptyParts<Read extends AnyLiveRead>({
  parts,
}: Read): Effect.Effect<ReadParts<PartOf<Read>>> {
  return Effect.map(Clock.currentTimeMillis, (now) => ({
    url: LIVE_POLL_URL,
    // SAFETY: the queries are keyed by the parts the read declares.
    queries: EffectRecord.map(parts, () => sealedAt(now, { rows: [] })) as Record<
      PartOf<Read>,
      SealedLiveQueryWire
    >,
  }));
}

export function topicsNamed(named: LiveTopics, unheld: boolean) {
  return Effect.isEffect(named)
    ? lanedUnheld(unheld, hostedStoreOrUnavailable(named))
    : Effect.succeed(named);
}

export function topicsOf<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  unheld: boolean,
) {
  return topicsNamed(query.topics(params), unheld);
}
