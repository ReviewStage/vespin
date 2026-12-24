import type { LiveStatement } from "@repo/database/core/live-statement";
import type { PresentedClient } from "@repo/features/client-identity";
import type { AnyLiveRead, LiveReadParams } from "@repo/features/live-read";
import {
  LIVE_READ_HOLD,
  LIVE_READ_HOLD_API_VERSION,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { Context, Duration, Effect } from "effect";
import { SqlClient } from "effect/sql";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { logStoreFailureAmong } from "../http/store-failure.js";
import type { LiveTopics } from "../sync/live-query.js";
import { type BoundLiveRead, WATCHED_LOOK } from "./live-read-binding.js";
import { type LiveSealer, pollSealer } from "./poll-sealer.js";

export const LIVE_POLL_HOLD = {
  LOOK: Duration.seconds(3),
  WATCHED_LOOK,
} as const;

const OLDER_CLIENT_HOLD = Duration.seconds(25);

export const LiveHold = Context.Reference<Duration.Duration>("@repo/service/LiveHold", {
  defaultValue: () => OLDER_CLIENT_HOLD,
});

export function liveHoldOf(client: PresentedClient | undefined): Duration.Duration {
  return client !== undefined && client.apiVersion >= LIVE_READ_HOLD_API_VERSION
    ? LIVE_READ_HOLD
    : OLDER_CLIENT_HOLD;
}

const LIVE_PART_CONCURRENCY = 3;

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

  // SAFETY: every part is kept, each with the txids beside it.
  return Object.fromEntries(
    Object.entries<SealedLiveQueryWire>(queries).map(([part, sealed]) => [
      part,
      { ...sealed, txids },
    ]),
  ) as Record<Part, SealedLiveQueryWire>;
}

export interface ReadParts<Part extends string> {
  readonly url: string;
  readonly queries: Record<Part, SealedLiveQueryWire>;
}

export type PartRead = (sealer: LiveSealer) => LiveSealer["seal"];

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
    const entries = Object.entries<LiveStatement>(statements);
    const oneConnection = reading === PARTS_READ.ONE_CONNECTION && entries.length > 1;

    const parts = Effect.forEach(
      entries,
      ([part, statement]) => Effect.map(read(statement), (sealed) => [part, sealed] as const),
      { concurrency: oneConnection ? 1 : LIVE_PART_CONCURRENCY },
    );

    return Effect.map(oneConnection ? onOneConnection(sql, parts) : parts, (sealed) => ({
      url: sealer.url,
      // SAFETY: every part of `statements` is read above, and no other.
      queries: Object.fromEntries(sealed) as Record<Part, SealedLiveQueryWire>,
    }));
  }).pipe(
    Effect.tapError(logStoreFailureAmong),
    Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE),
  );
}

export function topicsNamed(named: LiveTopics) {
  return Effect.isEffect(named) ? hostedStoreOrUnavailable(named) : Effect.succeed(named);
}

export function topicsOf<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
) {
  return topicsNamed(query.topics(params));
}
