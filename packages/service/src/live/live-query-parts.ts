import type { LiveStatement } from "@repo/database/core/live-statement";
import type { SyncTopic } from "@repo/database/sync/notification";
import type { AnyLiveRead, LiveReadParams } from "@repo/features/live-read";
import {
  LIVE_POLL,
  LIVE_READ_HOLD,
  liveDigestOf,
  liveDigestOn,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { type Duration, Effect, Record as EffectRecord, Hash, Option } from "effect";
import { heldOrStanding, inLookLane } from "../http/held-read.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../http/http-effect.js";
import { countLook, LOOK_KIND, type LookGate, lookGate } from "../sync/tail.js";
import { LIVE_ANSWER_ATTRIBUTE } from "./answer-span.js";
import {
  LIVE_POLL_HOLD,
  PARTS_READ,
  type PartsRead,
  partsReadOf,
  type ReadParts,
  readParts,
  readPartsTogether,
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

function withoutRows<Part extends string>(read: ReadParts<Part>): ReadParts<Part> {
  return {
    ...read,
    queries: EffectRecord.map(
      read.queries,
      ({ rows: _rows, ...standing }): SealedLiveQueryWire => standing,
    ),
  };
}

interface AskedAfter {
  readonly [LIVE_POLL.AFTER]?: string;
  readonly [LIVE_POLL.HOLD]?: string;
}

interface AskedCursor extends AskedAfter {
  readonly [LIVE_POLL.CURSOR]?: string;
}

const heldParts = /* @__PURE__ */ Effect.fnUntraced(function* <Part extends string, R>(
  read: Effect.Effect<ReadParts<Part>, HostedRefusal, R>,
  moved: (standing: ReadParts<Part>) => boolean,
  topics: readonly SyncTopic[],
  look: Duration.Duration,
  gated: Effect.Effect<Option.Option<LookGate>>,
  unheld: boolean,
  onWoken?: (heardAt: bigint) => Effect.Effect<void>,
): Effect.fn.Return<ReadParts<Part>, HostedRefusal, R> {
  const looked = Effect.map(read, (standing) =>
    moved(standing) ? standing : withoutRows(standing),
  );

  if (unheld) return yield* inLookLane(looked);

  const held = yield* heldOrStanding(looked, moved, topics, look, LIVE_READ_HOLD, gated);

  if (!held.moved) return held.read;

  if (onWoken !== undefined && Option.isSome(held.heardAt)) yield* onWoken(held.heardAt.value);

  return { ...held.read, queries: wokenBy(held.read.queries, held.txids) };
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

function sealedParts<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  statements: Readonly<Record<PartOf<Read>, LiveStatement>>,
  reading: PartsRead,
) {
  return query.oneJsonStatement === true
    ? readPartsTogether(statements)
    : readParts(statements, (sealer) => sealer.seal, reading);
}

const queryParts = /* @__PURE__ */ Effect.fnUntraced(function* <Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: AskedAfter,
  look: Duration.Duration = LIVE_POLL_HOLD.LOOK,
  heldOn?: readonly PartOf<Read>[],
  olderParts?: readonly PartOf<Read>[],
) {
  const statements = query.statements(params);

  if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
  const after = asked[LIVE_POLL.AFTER];

  const read = sealedParts(query, statements.value, partsReadOf(after === undefined));

  const unheld = asked[LIVE_POLL.HOLD] === LIVE_POLL.UNHELD;
  yield* Effect.annotateCurrentSpan(LIVE_ANSWER_ATTRIBUTE.HELD, after !== undefined && !unheld);

  if (after === undefined) return yield* unheld ? inLookLane(read) : read;
  const topics = yield* topicsOf(query, params, unheld);
  const held = heldLookOf(query, topics);

  return yield* heldParts(
    ownLook(held, read),
    (standing) =>
      standingDigest(standing.queries, heldOn) !== after &&
      (olderParts === undefined || liveDigestOn(standing.queries, olderParts) !== after),
    topics,
    look,
    held.gated,
    unheld,
    query.woken,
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
  asked: AskedCursor,
  look: Duration.Duration = LIVE_POLL_HOLD.LOOK,
  onWoken?: (heardAt: bigint) => Effect.Effect<void>,
  followedParts?: readonly PartOf<Read>[],
) {
  const following = query.cursor;
  const cursor = asked[LIVE_POLL.CURSOR];

  if (following === undefined || cursor === undefined) {
    return yield* queryParts(query, params, asked, look);
  }

  const followed: ReadonlySet<string> = new Set(following.parts);
  const pastCursor = query.statements(params, cursor);

  const polled = (reading: PartsRead) =>
    Effect.gen(function* () {
      const standing = yield* hostedStoreOrUnavailable(following.standing(params));

      const past = standing.stands(cursor) ? cursor : undefined;
      const statements = past === undefined ? query.statements(params) : pastCursor;

      if (Option.isNone(statements)) return yield* Effect.fail(HOSTED_REFUSAL.UNAVAILABLE);
      const { moving } = following;

      const [parts, moved] = yield* Effect.all(
        [
          sealedParts(query, statements.value, reading),
          moving === undefined
            ? Effect.succeed(undefined)
            : hostedStoreOrUnavailable(moving.read(params)),
        ],
        { concurrency: reading === PARTS_READ.ONE_CONNECTION ? 1 : 2 },
      );

      const read =
        moving === undefined || moved === undefined ? parts : movingFolded(parts, moving.on, moved);

      const at = { ...(past === undefined ? undefined : { past }), next: standing.next };

      return {
        ...read,
        queries: EffectRecord.map(
          read.queries,
          (sealed, part): SealedLiveQueryWire =>
            followed.has(part) ? { ...sealed, cursor: at } : sealed,
        ),
      };
    });

  const after = asked[LIVE_POLL.AFTER];
  const read = polled(partsReadOf(after === undefined));

  const unheld = asked[LIVE_POLL.HOLD] === LIVE_POLL.UNHELD;
  yield* Effect.annotateCurrentSpan(LIVE_ANSWER_ATTRIBUTE.HELD, after !== undefined && !unheld);

  if (after === undefined) return yield* unheld ? inLookLane(read) : read;
  const topics = yield* topicsOf(query, params, unheld);
  const held = heldLookOf(query, topics);

  return yield* heldParts(
    ownLook(held, read),
    (standing) => cursorMoved(standing, after, followedParts),
    topics,
    look,
    held.gated,
    unheld,
    onWoken,
  );
});

export function liveQueryParts<Read extends AnyLiveRead>(
  query: BoundLiveRead<Read>,
  params: LiveReadParams<Read>,
  asked: AskedAfter,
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
  asked: AskedCursor,
  look?: Duration.Duration,
  onWoken?: (heardAt: bigint) => Effect.Effect<void>,
  followedParts?: readonly PartOf<Read>[],
) {
  return cursorParts(query, params, asked, look, onWoken, followedParts).pipe(
    Effect.withSpan(`web/live/${query.name}`),
  );
}
