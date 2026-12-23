import type { LiveStatement } from "@repo/database/core/live-statement";
import type { SyncTopic } from "@repo/database/sync/notification";
import type { AnyLiveRead, LiveReadParams } from "@repo/features/live-read";
import {
  LIVE_POLL,
  liveDigestOf,
  liveDigestOn,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { type Duration, Effect, Hash, Option } from "effect";
import type { SqlClient } from "effect/sql";
import { heldOrStanding } from "../http/held-read.js";
import { HOSTED_REFUSAL, type HostedRefusal } from "../http/http-effect.js";
import { countLook, LOOK_KIND, type LookGate, lookGate } from "../sync/tail.js";
import { NO_TOPICS } from "../sync/watch.js";
import { LIVE_ANSWER_ATTRIBUTE } from "./answer-span.js";
import {
  LIVE_POLL_HOLD,
  LiveHold,
  PARTS_READ,
  type PartRead,
  type PartsRead,
  partsReadOf,
  type ReadParts,
  readParts,
  topicsOf,
  wokenBy,
} from "./live-parts.js";
import type { BoundLiveRead, PartOf } from "./live-read-binding.js";
import { NO_ROWS_DIGEST } from "./poll-sealer.js";

function movingFolded<Part extends string>(
  read: ReadParts<Part>,
  on: Part,
  moving: string,
): ReadParts<Part> {
  const part = read.queries[on];
  const digest = `${part.digest ?? ""}~${Hash.string(moving)}`;

  return { ...read, queries: { ...read.queries, [on]: { ...part, digest } } };
}

const heldParts = /* @__PURE__ */ Effect.fnUntraced(function* <Part extends string, R>(
  looked: Effect.Effect<ReadParts<Part>, HostedRefusal, R>,
  read: Effect.Effect<ReadParts<Part>, HostedRefusal, R>,
  moved: (standing: ReadParts<Part>) => boolean,
  topics: readonly SyncTopic[],
  look: Duration.Duration,
  gated: Effect.Effect<Option.Option<LookGate>>,
  onWoken?: (heardAt: number) => Effect.Effect<void>,
): Effect.fn.Return<ReadParts<Part>, HostedRefusal, R> {
  const held = yield* heldOrStanding(looked, moved, topics, look, yield* LiveHold, gated);

  if (!held.moved) return held.read;
  const answer = yield* read;

  if (onWoken !== undefined && Option.isSome(held.heardAt)) yield* onWoken(held.heardAt.value);

  return { ...answer, queries: wokenBy(answer.queries, held.txids) };
});

function standingDigest<Part extends string>(
  queries: Record<Part, SealedLiveQueryWire>,
  heldOn: readonly Part[] | undefined,
) {
  return heldOn === undefined ? liveDigestOf(queries) : liveDigestOn(queries, heldOn);
}

interface HeldLook {
  readonly read: string;
  readonly gated: Effect.Effect<Option.Option<LookGate>>;
}

function heldLookOf<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  topics: readonly SyncTopic[],
): HeldLook {
  return { read: query.name, gated: lookGate({ name: query.name, tables: query.reads, topics }) };
}

function ownLook<A, E, R>(held: HeldLook, look: Effect.Effect<A, E, R>) {
  return Effect.tap(look, () => countLook(held.read, LOOK_KIND.OWN));
}

const sealedParts = /* @__PURE__ */ Effect.fnUntraced(function* <Part extends string>(
  statements: Readonly<Record<Part, LiveStatement>>,
  asked: { readonly [LIVE_POLL.AFTER]?: string },
  held: HeldLook,
  topics: readonly SyncTopic[] = NO_TOPICS,
  look: Duration.Duration = LIVE_POLL_HOLD.LOOK,
  heldOn?: readonly Part[],
  olderParts?: readonly Part[],
): Effect.fn.Return<ReadParts<Part>, HostedRefusal, SqlClient.SqlClient> {
  const after = asked[LIVE_POLL.AFTER];
  const read = readParts(statements, (sealer) => sealer.seal, partsReadOf(after === undefined));

  yield* Effect.annotateCurrentSpan(LIVE_ANSWER_ATTRIBUTE.HELD, after !== undefined);

  if (after === undefined) return yield* read;

  return yield* heldParts(
    ownLook(
      held,
      readParts(statements, (sealer) => sealer.digest, PARTS_READ.ONE_CONNECTION),
    ),
    read,
    (standing) =>
      standingDigest(standing.queries, heldOn) !== after &&
      (olderParts === undefined || liveDigestOn(standing.queries, olderParts) !== after),
    topics,
    look,
    held.gated,
  );
});

const queryParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: { readonly [LIVE_POLL.AFTER]?: string },
  look: Duration.Duration = LIVE_POLL_HOLD.LOOK,
  heldOn?: readonly PartOf<Read>[],
  olderParts?: readonly PartOf<Read>[],
) {
  const statements = query.statements(params);

  if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const held = asked[LIVE_POLL.AFTER] !== undefined;
  const topics = held ? yield* topicsOf(query, params) : NO_TOPICS;

  return yield* sealedParts(
    statements.value,
    asked,
    heldLookOf(query, topics),
    topics,
    look,
    heldOn,
    olderParts,
  );
});

function cursorMoved<Part extends string>(
  read: ReadParts<Part>,
  after: string | undefined,
  followedParts: readonly Part[] | undefined,
) {
  const pastCursor = Object.values<SealedLiveQueryWire>(read.queries).some(
    ({ cursor, digest }) =>
      cursor !== undefined && (cursor.past === undefined || digest !== NO_ROWS_DIGEST),
  );

  return (
    pastCursor ||
    (liveDigestOf(read.queries) !== after &&
      (followedParts === undefined || liveDigestOn(read.queries, followedParts) !== after))
  );
}

const cursorParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: { readonly [LIVE_POLL.AFTER]?: string; readonly [LIVE_POLL.CURSOR]?: string },
  look: Duration.Duration = LIVE_POLL_HOLD.LOOK,
  onWoken?: (heardAt: number) => Effect.Effect<void>,
  followedParts?: readonly PartOf<Read>[],
) {
  const following = query.cursor;
  const cursor = asked[LIVE_POLL.CURSOR];

  if (following === undefined || cursor === undefined) {
    return yield* queryParts(query, params, asked, look);
  }

  const followed: ReadonlySet<string> = new Set(following.parts);

  const polled = (how: PartRead, reading: PartsRead) =>
    Effect.gen(function* () {
      const standing = yield* following
        .standing(params)
        .pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE));

      const past = standing.stands(cursor) ? cursor : undefined;
      const statements = query.statements(params, past);

      if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
      const { moving } = following;

      const [parts, moved] = yield* Effect.all(
        [
          readParts(statements.value, how, reading),
          moving === undefined
            ? Effect.succeed(undefined)
            : moving.read(params).pipe(Effect.mapError(() => HOSTED_REFUSAL.UNAVAILABLE)),
        ],
        { concurrency: reading === PARTS_READ.ONE_CONNECTION ? 1 : 2 },
      );

      const read =
        moving === undefined || moved === undefined ? parts : movingFolded(parts, moving.on, moved);

      const at = { ...(past === undefined ? undefined : { past }), next: standing.next };

      return {
        ...read,
        // SAFETY: every part is kept, each cursor part with where it stands beside it.
        queries: Object.fromEntries(
          Object.entries<SealedLiveQueryWire>(read.queries).map(([part, sealed]) => [
            part,
            followed.has(part) ? { ...sealed, cursor: at } : sealed,
          ]),
        ) as Record<PartOf<Read>, SealedLiveQueryWire>,
      };
    });

  const after = asked[LIVE_POLL.AFTER];
  const read = polled((sealer) => sealer.seal, partsReadOf(after === undefined));

  yield* Effect.annotateCurrentSpan(LIVE_ANSWER_ATTRIBUTE.HELD, after !== undefined);

  if (after === undefined) return yield* read;
  const topics = yield* topicsOf(query, params);
  const held = heldLookOf(query, topics);

  return yield* heldParts(
    ownLook(
      held,
      polled((sealer) => sealer.digest, PARTS_READ.ONE_CONNECTION),
    ),
    read,
    (standing) => cursorMoved(standing, after, followedParts),
    topics,
    look,
    held.gated,
    onWoken,
  );
});

export function liveQueryParts<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: { readonly [LIVE_POLL.AFTER]?: string },
  look?: Duration.Duration,
  heldOn?: readonly PartOf<Read>[],
  olderParts?: readonly PartOf<Read>[],
) {
  return queryParts(query, params, asked, look, heldOn, olderParts).pipe(
    Effect.withSpan(`web/live/${query.name}`),
  );
}

export function liveCursorParts<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: { readonly [LIVE_POLL.AFTER]?: string; readonly [LIVE_POLL.CURSOR]?: string },
  look?: Duration.Duration,
  onWoken?: (heardAt: number) => Effect.Effect<void>,
  followedParts?: readonly PartOf<Read>[],
) {
  return cursorParts(query, params, asked, look, onWoken, followedParts).pipe(
    Effect.withSpan(`web/live/${query.name}`),
  );
}
