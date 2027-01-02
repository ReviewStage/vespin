import { ServiceReach } from "@repo/features";
import { PRODUCT_CATCHUP_FALLBACK_REASON } from "@repo/features/analytics";
import { FAILURE_FACT, type FailureFacts } from "@repo/features/failure-facts";
import { LIVE_MODE, type LiveMode, type SlicedLiveRows } from "@repo/features/live-read";
import {
  LIVE_READ_HOLD,
  LIVE_SIGNED_OUT,
  liveDigestOf,
  liveDigestOn,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import {
  ForegroundClock,
  type ForegroundMillis,
  failureKind,
  foregroundAfter,
  foregroundPassed,
} from "@repo/runtime/effect";
import { type Answered, type Confirmation, SyncTelemetry } from "@repo/sync";
import { cappedExponential } from "@repo/wire/effect";
import {
  Array as Arr,
  Cause,
  Clock,
  Data,
  Deferred,
  Duration,
  Effect,
  FiberHandle,
  Option,
  Predicate,
  Queue,
  Random,
  Result,
  Schedule,
  Schema,
  SchemaAST,
  Semaphore,
  Stream,
  SubscriptionRef,
} from "effect";
import { CatchupFallbacks } from "./catchup-fallbacks.js";
import { type HostReporter, Reporter } from "./effect/seams.js";
import { millisSince } from "./elapsed.js";
import {
  CATCH_UP_CAUSE,
  type CatchUpCause,
  LIVE_READ_METRIC,
  type LiveReadMetricName,
  liveReadMetricName,
} from "./live-read-metrics.js";

const serviceRegained: Stream.Stream<boolean> = Stream.unwrap(
  Effect.map(
    Effect.serviceOption(ServiceReach),
    Option.match({
      onNone: () => Stream.never,
      onSome: (reach) =>
        SubscriptionRef.changes(reach).pipe(
          Stream.map((state) => state.reachable),
          Stream.changes,
          Stream.drop(1),
          Stream.filter((reachable) => reachable),
        ),
    }),
  ),
);

export function waitOrRegained(duration: Duration.Input): Effect.Effect<void> {
  return Effect.asVoid(Effect.race(Effect.sleep(duration), Stream.runHead(serviceRegained)));
}

function untilRegained<Output, Input, Error, Env>(
  schedule: Schedule.Schedule<Output, Input, Error, Env>,
): Schedule.Schedule<Output, Input, Error, Env> {
  return schedule.pipe(
    Schedule.modifyDelay(({ duration }) => Effect.as(waitOrRegained(duration), Duration.zero)),
  );
}

const LIVE_POLL_FLOOR = Duration.millis(500);

const LIVE_POLL_WOKEN_FLOOR = Duration.millis(100);

const POLL_AFTER = {
  FLOOR: "floor",
  WOKEN: "woken",
} as const;

type PollAfter = (typeof POLL_AFTER)[keyof typeof POLL_AFTER];

const POLL_SPACING = Schedule.spaced(LIVE_POLL_FLOOR).pipe(
  Schedule.modifyDelay(({ input, duration }: { input: PollAfter; duration: Duration.Duration }) =>
    Effect.succeed(input === POLL_AFTER.WOKEN ? LIVE_POLL_WOKEN_FLOOR : duration),
  ),
);

const POLL_BACKOFF = untilRegained(
  Schedule.min([Schedule.exponential("1 second"), Schedule.spaced("5 seconds")]).pipe(
    Schedule.modifyDelay(({ duration }) =>
      Effect.map(Random.next, (drawn) => Duration.times(duration, drawn)),
    ),
  ),
);

export type LiveFailure = {
  readonly failure: string;
  readonly cause?: FailureFacts;
  readonly gone?: boolean;
};

function ended(failed: LiveFailure): boolean {
  return failed.gone === true || failed.failure === LIVE_SIGNED_OUT.failure;
}

export const LIVE_GONE = "the read is gone";
const GONE = LIVE_GONE;

export const ROW_UNDECODED = "a row did not decode";

export function brokenBy(reason: string): FailureFacts {
  return { _tag: FAILURE_FACT.LIVE_BROKEN, reason };
}

export function liveFailureFacts({ failure, cause }: LiveFailure): FailureFacts {
  return cause ?? brokenBy(failure);
}

export class LiveBroken extends Data.TaggedError("LiveBroken")<{
  readonly reason: string;
}> {}

export const TX_WAIT_TIMEOUT = Duration.seconds(10);

const SNAPSHOT_SPELLING = /^(\d+):(\d+):((?:\d+(?:,\d+)*)?)$/;

const TXID_SPELLING = /^\d+$/;

function shows(snapshot: string, txid: string): boolean {
  const spelled = SNAPSHOT_SPELLING.exec(snapshot);

  if (spelled === null || !TXID_SPELLING.test(txid)) return false;
  const [, xmin = "", xmax = "", running = ""] = spelled;
  const id = BigInt(txid);

  if (id < BigInt(xmin)) return true;

  if (id >= BigInt(xmax)) return false;

  return running === "" || !running.split(",").some((each) => BigInt(each) === id);
}

export type TxWait = (txid: string, timeout: Duration.Duration) => Effect.Effect<void, LiveBroken>;

export interface SyncStanding {
  readonly past: string | undefined;
  readonly next: string;
  readonly at?: string;
  readonly gone: readonly string[];
  readonly paged?: true;
  readonly carried?: ReadonlySet<string>;
  readonly heldBack?: true;
}

export function answersWhole(standing: SyncStanding | undefined): boolean {
  return standing?.past === undefined || standing.paged === true;
}

function syncStandingOf<Part extends string>(read: SealedRead<Part>): SyncStanding | undefined {
  const parts = Object.values<SealedLiveQueryWire>(read.queries);
  const answered = parts.find((query) => query.sync !== undefined)?.sync;

  if (answered === undefined) return undefined;

  return {
    past: answered.past,
    next: answered.next,
    gone: [...new Set(parts.flatMap((query) => query.gone ?? []))],
    ...(answered.heldBack === true && { heldBack: true }),
  };
}

function pageOf<Part extends string>(read: SealedRead<Part>): string | undefined {
  return Object.values<SealedLiveQueryWire>(read.queries).find((query) => query.sync?.page)?.sync
    ?.page;
}

export function syncIdOf(standing: SyncStanding | undefined): bigint | undefined {
  const at = standing?.at ?? standing?.next;

  return at !== undefined && /^\d+$/.test(at) ? BigInt(at) : undefined;
}

export function answeredAs(
  standing: SyncStanding | undefined,
  gone: readonly string[] | undefined,
): Answered {
  const at = syncIdOf(standing);

  const sinceAt = {
    ...(at === undefined ? undefined : { at }),
    cursor: standing === undefined ? undefined : { at: standing.next },
  };

  return standing?.past === undefined ? sinceAt : { gone: gone ?? [], ...sinceAt };
}

export interface PagedRows<Rows> {
  keysOf(rows: Rows): Iterable<string>;
  join(held: Rows, page: Rows): Rows;
  over?(older: Rows, newer: Rows, gone: ReadonlySet<string>): Rows;
}

export interface SealedRead<Part extends string> {
  readonly url: string;
  readonly queries: Readonly<Record<Part, SealedLiveQueryWire>>;
}

export interface FirstRead<Read> {
  readonly askedAt?: bigint | undefined;
  readonly peek: () => Read;
  readonly take: () => Read;
}

type Unsealed = { readonly failure: string };

export type FirstSealed<Answer> = FirstRead<Exclude<Answer, Unsealed>> | Extract<Answer, Unsealed>;

export interface LiveFollowDependencies<Part extends string> {
  readonly poll: (
    after: string | undefined,
    cursor?: string,
    sync?: string,
    page?: string,
  ) => Effect.Effect<SealedRead<Part> | LiveFailure>;
  readonly onTxWait?: (wait: TxWait | undefined) => void;
  readonly behind?: () => void;
  readonly heldOn?: readonly Part[];
  readonly besidePages?: boolean;
}

type StreamedFollowDependencies<Part extends string> = Omit<
  LiveFollowDependencies<Part>,
  "onTxWait"
> & { readonly onTxWait?: never };

export function writeArrived(wait: TxWait, txid: string): Effect.Effect<boolean> {
  return wait(txid, TX_WAIT_TIMEOUT).pipe(
    Effect.as(true),
    Effect.catch((why) =>
      Effect.as(
        Effect.logWarning(`live-follow: a write's transaction did not arrive (${why.reason})`),
        false,
      ),
    ),
  );
}

export function confirmWrite(
  wait: TxWait | undefined,
  txid: string | undefined,
): Effect.Effect<void> {
  if (wait === undefined || txid === undefined) return Effect.void;

  return Effect.asVoid(writeArrived(wait, txid));
}

export function confirmationOf(wait: TxWait | undefined): Confirmation | undefined {
  return wait === undefined ? undefined : (txid) => writeArrived(wait, txid);
}

function txConfirmations() {
  const carried = new Map<string, number>();
  let snapshots: readonly string[] = [];
  const waiting = new Map<string, Set<Deferred.Deferred<void>>>();

  const shown = (txid: string) =>
    snapshots.length > 0 && snapshots.every((snapshot) => shows(snapshot, txid));

  const settle = (txid: string) => {
    for (const arrived of waiting.get(txid) ?? []) Deferred.doneUnsafe(arrived, Effect.void);
  };

  const forget = (now: number) => {
    for (const [txid, at] of carried) {
      if (now - at < Duration.toMillis(TX_WAIT_TIMEOUT)) return;
      carried.delete(txid);
    }
  };

  const wait: TxWait = (txid, timeout) =>
    Effect.gen(function* () {
      forget(yield* Clock.currentTimeMillis);

      if (carried.has(txid) || shown(txid)) return;
      const arrived = Deferred.makeUnsafe<void>();
      const ofTxid = waiting.get(txid) ?? new Set();
      waiting.set(txid, ofTxid.add(arrived));
      yield* Deferred.await(arrived).pipe(
        Effect.timeoutOrElse({
          duration: timeout,
          orElse: () =>
            Effect.fail(new LiveBroken({ reason: "the write's transaction did not arrive" })),
        }),
        Effect.ensuring(
          Effect.sync(() => {
            ofTxid.delete(arrived);

            if (ofTxid.size === 0 && waiting.get(txid) === ofTxid) waiting.delete(txid);
          }),
        ),
      );
    });

  return {
    wait,
    carry: (txids: readonly string[], now: number) => {
      forget(now);

      for (const txid of txids) {
        carried.delete(txid);
        carried.set(txid, now);
        settle(txid);
      }
    },
    see: (next: readonly string[]) => {
      snapshots = next;

      for (const txid of waiting.keys()) if (shown(txid)) settle(txid);
    },
  };
}

function txidsOf<Part extends string>(read: SealedRead<Part>): readonly string[] {
  return [
    ...new Set(
      Object.values<SealedLiveQueryWire>(read.queries).flatMap((query) => query.txids ?? []),
    ),
  ];
}

function snapshotsOf<Part extends string>(
  parts: readonly Part[],
  read: SealedRead<Part>,
): readonly string[] | undefined {
  const snapshots = parts.map((part) => read.queries[part].snapshot);

  return snapshots.every((snapshot) => snapshot !== undefined) ? snapshots : undefined;
}

export function cursorOf<Part extends string>(read: SealedRead<Part>): string | undefined {
  return Object.values<SealedLiveQueryWire>(read.queries).find((query) => query.cursor)?.cursor
    ?.next;
}

function pastOf<Part extends string>(read: SealedRead<Part>): boolean {
  return Object.values<SealedLiveQueryWire>(read.queries).some(
    (query) => query.cursor?.past !== undefined,
  );
}

function rowsOf<Part extends string>(
  parts: readonly Part[],
  read: SealedRead<Part>,
): Readonly<Record<Part, readonly unknown[]>> | undefined {
  const rows = parts.map((part) => [part, read.queries[part].rows] as const);

  if (rows.some(([, carried]) => carried === undefined)) return undefined;

  // SAFETY: every part is written above, each with its rows.
  return Object.fromEntries(rows) as Readonly<Record<Part, readonly unknown[]>>;
}

function startsOver<Part extends string>(parts: readonly Part[], read: SealedRead<Part>): boolean {
  return rowsOf(parts, read) !== undefined && syncStandingOf(read)?.past === undefined;
}

function modeOf<Part extends string>(read: SealedRead<Part>): LiveMode {
  if (syncStandingOf(read)?.past !== undefined) return LIVE_MODE.DELTA;

  return pastOf(read) ? LIVE_MODE.CURSOR : LIVE_MODE.SNAPSHOT;
}

function rowCountOf<Part extends string>(read: SealedRead<Part>): number {
  return Object.values<SealedLiveQueryWire>(read.queries).reduce(
    (count, query) => count + (query.rows?.length ?? 0),
    0,
  );
}

interface CatchUp {
  readonly cause: CatchUpCause;
  readonly askedAt: bigint | undefined;
  mode: LiveMode | undefined;
  rows: number;
  paging: boolean;
}

function catchUpFrom(cause: CatchUpCause, askedAt: bigint | undefined): CatchUp {
  return { cause, askedAt, mode: undefined, rows: 0, paging: false };
}

export function droppedParts<Part extends string>(
  parts: readonly Part[],
  read: SealedRead<Part>,
  decoded: { readonly [Name in Part]: readonly object[] },
): ReadonlyArray<readonly [Part, number]> {
  return parts.flatMap((part) => {
    const carried = read.queries[part].rows?.length ?? 0;
    const kept = decoded[part].length;

    return carried > kept ? [[part, carried - kept] as const] : [];
  });
}

export interface LiveAnswer<Part extends string> {
  readonly rows: Readonly<Record<Part, readonly unknown[]>>;
  readonly past: boolean;
  readonly delta: boolean;
  readonly gone: readonly string[];
}

interface HandedAnswer<Part extends string> {
  readonly answer: LiveAnswer<Part>;
  said?: string;
}

function saidOf<Part extends string>(handed: HandedAnswer<Part>): string {
  handed.said ??= JSON.stringify(handed.answer);

  return handed.said;
}

function sameAnswer<Part extends string>(
  one: HandedAnswer<Part>,
  other: HandedAnswer<Part>,
): boolean {
  if (one.answer.past !== other.answer.past) return false;
  const parts = Object.keys(one.answer.rows);

  // SAFETY: both answers carry the read's own parts, which `parts` names.
  const counted = (handed: HandedAnswer<Part>, part: string) =>
    handed.answer.rows[part as Part]?.length;

  if (parts.length !== Object.keys(other.answer.rows).length) return false;

  if (parts.some((part) => counted(one, part) !== counted(other, part))) return false;

  return saidOf(one) === saidOf(other);
}

function partsOf<Part extends string>(read: SealedRead<Part>): readonly Part[] {
  return Object.keys(read.queries).filter((part): part is Part => part in read.queries);
}

export function firstReadOf<Read>(read: Read, askedAt?: bigint): FirstRead<Read> {
  let held: Read | undefined = read;

  const peek = (): Read => {
    if (held === undefined) throw new Error("A live follow's first read was already taken.");

    return held;
  };

  return {
    askedAt,
    peek,
    take: () => {
      const taken = peek();
      held = undefined;

      return taken;
    },
  };
}

export function firstRead<Sealing extends Effect.Effect<object, unknown, unknown>>(
  sealing: Sealing,
): Effect.Effect<
  FirstSealed<Effect.Success<Sealing>>,
  Effect.Error<Sealing>,
  Effect.Services<Sealing>
> {
  // SAFETY: a failure is handed on as it came and a read only in its cell, which is what `FirstSealed` names for each member of the answer `sealing` succeeds with.
  return Effect.flatMap(Clock.monotonicTimeNanos, (askedAt) =>
    Effect.map(sealing, (answer) => ("failure" in answer ? answer : firstReadOf(answer, askedAt))),
  ) as Effect.Effect<
    FirstSealed<Effect.Success<Sealing>>,
    Effect.Error<Sealing>,
    Effect.Services<Sealing>
  >;
}

export function liveAnswers<Part extends string>(
  dependencies: LiveFollowDependencies<Part>,
  first: FirstRead<SealedRead<Part>>,
  name: LiveReadMetricName,
): Stream.Stream<LiveAnswer<Part>, LiveBroken> {
  const parts = partsOf(first.peek());
  const opening = Effect.sync(first.take);

  return Stream.callback<LiveAnswer<Part>, LiveBroken>((queue) =>
    Effect.gen(function* () {
      const opened = yield* opening;
      const telemetry = yield* SyncTelemetry;
      const countFallback = yield* CatchupFallbacks;
      let catchingUp: CatchUp | undefined = catchUpFrom(CATCH_UP_CAUSE.OPENING, first.askedAt);
      let failingSince: bigint | undefined;
      let last: HandedAnswer<Part> | undefined;

      const emit = (answer: LiveAnswer<Part>) => {
        const next: HandedAnswer<Part> = { answer };

        if (last !== undefined && sameAnswer(last, next)) return;
        last = next;
        Queue.offerUnsafe(queue, answer);
      };

      const confirmations = txConfirmations();
      let handed = false;
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          if (handed) dependencies.onTxWait?.(undefined);
        }),
      );

      const answered = (read: SealedRead<Part>) =>
        Effect.gen(function* () {
          const rows = rowsOf(parts, read);

          if (rows !== undefined) {
            const stood = syncStandingOf(read);
            emit({
              rows,
              past: pastOf(read),
              delta: stood?.past !== undefined,
              gone: stood?.gone ?? [],
            });
          }

          const snapshots = snapshotsOf(parts, read);

          if (snapshots !== undefined) confirmations.see(snapshots);
          const txids = txidsOf(read);

          if (txids.length > 0) confirmations.carry(txids, yield* Clock.currentTimeMillis);

          if (!handed && (snapshots !== undefined || txids.length > 0)) {
            handed = true;
            dependencies.onTxWait?.(confirmations.wait);
          }

          return txids.length > 0 ? POLL_AFTER.WOKEN : POLL_AFTER.FLOOR;
        });

      const caughtUp = (read: SealedRead<Part>, ofPages: boolean) =>
        Effect.gen(function* () {
          const landing = catchingUp;

          if (landing === undefined) return;

          if (!ofPages && landing.paging) {
            if (!startsOver(parts, read)) return;
            landing.mode = undefined;
            landing.rows = 0;
          }

          landing.mode ??= modeOf(read);
          landing.rows += rowCountOf(read);
          landing.paging = pageOf(read) !== undefined;

          if (landing.paging) return;
          catchingUp = undefined;
          const landed = { read: name, mode: landing.mode, cause: landing.cause };
          telemetry.count(LIVE_READ_METRIC.CATCH_UPS, 1, landed);
          telemetry.distribution(LIVE_READ_METRIC.CATCH_UP_ROWS, landing.rows, landed);

          if (landing.askedAt === undefined) return;
          const took = yield* millisSince(landing.askedAt);
          telemetry.distribution(LIVE_READ_METRIC.CATCH_UP_DURATION, took, landed);
        });

      const standing = (queries: SealedRead<Part>["queries"]) =>
        dependencies.heldOn === undefined
          ? liveDigestOf(queries)
          : liveDigestOn(queries, dependencies.heldOn);

      let seen = standing(opened.queries);
      let cursor = cursorOf(opened);
      let sync = syncStandingOf(opened)?.next;
      const foreground = yield* ForegroundClock;
      let stallAt = foregroundAfter(foreground.now(), SYNC_STALL);
      let behindAt: ForegroundMillis | undefined;

      const failed = (read: LiveFailure, since: ForegroundMillis) =>
        Effect.suspend(() => {
          if (ended(read)) {
            Queue.failCauseUnsafe(queue, Cause.fail(new LiveBroken({ reason: GONE })));

            return Effect.never;
          }

          last = undefined;

          if (foregroundPassed(foreground, since)) dependencies.behind?.();

          return Effect.fail(read);
        });

      const recovered = (since: bigint, behind: boolean, askedAt: bigint) => {
        catchingUp ??= catchUpFrom(CATCH_UP_CAUSE.FAILURE, askedAt);

        if (!behind) return;
        telemetry.distribution(
          LIVE_READ_METRIC.OFFLINE_DURATION,
          Duration.toMillis(Duration.nanos(askedAt - since)),
          { read: name },
        );
      };

      const laterPages = yield* FiberHandle.make<void, LiveFailure>();

      const pagesFrom = (at: string | undefined, first: string) => {
        let page = first;
        let pageBehindAt: ForegroundMillis | undefined;
        let pageFailingSince: bigint | undefined;

        const pageOnce = Effect.gen(function* () {
          const behind = pageBehindAt !== undefined && foregroundPassed(foreground, pageBehindAt);
          const askedAt = yield* Clock.monotonicTimeNanos;
          const read = yield* dependencies.poll(undefined, undefined, at, page);

          if ("failure" in read) {
            pageFailingSince ??= yield* Clock.monotonicTimeNanos;
            pageBehindAt ??= foregroundAfter(foreground.now(), BEHIND_AFTER);

            return yield* failed(read, pageBehindAt);
          }

          if (pageFailingSince !== undefined && dependencies.besidePages !== true) {
            recovered(pageFailingSince, behind, askedAt);
          }

          pageFailingSince = undefined;
          pageBehindAt = undefined;
          yield* answered(read);
          yield* caughtUp(read, true);
          const next = pageOf(read);
          page = next ?? page;

          return next !== undefined;
        });

        return pageOnce.pipe(
          Effect.retry(POLL_BACKOFF),
          Effect.repeat({ while: (more) => more }),
          Effect.asVoid,
        );
      };

      const pagesFollowed = (read: SealedRead<Part>) => {
        const page = pageOf(read);

        if (page !== undefined) return FiberHandle.run(laterPages, pagesFrom(sync, page));

        return startsOver(parts, read) ? FiberHandle.clear(laterPages) : Effect.void;
      };

      yield* answered(opened);
      yield* caughtUp(opened, false);
      yield* pagesFollowed(opened);

      const pollOnce = Effect.gen(function* () {
        if (
          dependencies.besidePages !== true &&
          Option.isSome(yield* FiberHandle.get(laterPages))
        ) {
          yield* FiberHandle.awaitEmpty(laterPages);
          stallAt = foregroundAfter(foreground.now(), SYNC_STALL);
        }

        const stalled = sync !== undefined && foregroundPassed(foreground, stallAt);

        if (stalled) {
          stallAt = foregroundAfter(foreground.now(), SYNC_STALL);
          telemetry.count(LIVE_READ_METRIC.STALL_RESETS, 1, { read: name });
          countFallback(PRODUCT_CATCHUP_FALLBACK_REASON.STALLED);
        }

        const behind = behindAt !== undefined && foregroundPassed(foreground, behindAt);
        const askedAt = yield* Clock.monotonicTimeNanos;
        const asked = { after: seen, cursor };
        const read = yield* dependencies.poll(seen, cursor, stalled ? undefined : sync);

        if ("failure" in read) {
          seen = undefined;
          failingSince ??= yield* Clock.monotonicTimeNanos;
          behindAt ??= foregroundAfter(foreground.now(), BEHIND_AFTER);
          stallAt = foregroundAfter(foreground.now(), SYNC_STALL);

          return yield* failed(read, behindAt);
        }

        if (failingSince !== undefined) {
          recovered(failingSince, behind, askedAt);
        } else if (stalled) {
          catchingUp ??= catchUpFrom(CATCH_UP_CAUSE.STALL, askedAt);
        }

        failingSince = undefined;
        behindAt = undefined;
        seen = standing(read.queries) ?? seen;
        cursor = cursorOf(read) ?? cursor;
        const stood = syncStandingOf(read);

        if (!stalled && sync !== undefined && stood !== undefined && startsOver(parts, read)) {
          telemetry.count(LIVE_READ_METRIC.STARTED_OVER, 1, { read: name });
          countFallback(PRODUCT_CATCHUP_FALLBACK_REASON.ANSWERED_WHOLE);
        }

        if (stood !== undefined && (stood.next !== sync || !stood.heldBack)) {
          sync = stood.next;
          stallAt = foregroundAfter(foreground.now(), SYNC_STALL);
        }

        const next = yield* answered(read);
        yield* caughtUp(read, false);
        yield* pagesFollowed(read);

        const moved =
          asked.after !== undefined &&
          stood === undefined &&
          rowsOf(parts, read) !== undefined &&
          (seen !== asked.after || cursor !== asked.cursor);

        return moved ? POLL_AFTER.WOKEN : next;
      });

      yield* Effect.forkScoped(
        pollOnce.pipe(Effect.retry(POLL_BACKOFF), Effect.repeat(POLL_SPACING)),
      );
    }),
  );
}

const reportedReads = new WeakMap<HostReporter, Set<string>>();

function reportOnce(said: string, detail: string): Effect.Effect<void> {
  return Effect.map(
    Effect.serviceOption(Reporter),
    Option.match({
      onNone: () => undefined,
      onSome: (reporter) => {
        const reported = reportedReads.get(reporter) ?? new Set();

        if (reported.has(said)) return;
        reportedReads.set(reporter, reported.add(said));
        reporter.report(`${said}: ${detail}`);
      },
    }),
  );
}

function readNameOf(
  schema: Schema.Decoder<unknown>,
  carried: Readonly<Record<string, readonly unknown[]>>,
): string {
  return SchemaAST.resolveTitle(schema.ast) ?? Object.keys(carried).join(", ");
}

function reportDropped<Rows>(
  read: string,
  carried: Readonly<Record<string, readonly unknown[]>>,
  decoded: Rows,
): Effect.Effect<void> {
  const dropped = Object.entries(carried).flatMap(([part, rows]) => {
    const held = Predicate.hasProperty(decoded, part) ? decoded[part] : undefined;

    return Arr.isArray(held) && held.length < rows.length
      ? [`${part} ${rows.length - held.length}`]
      : [];
  });

  return dropped.length === 0
    ? Effect.void
    : reportOnce(`The live read ${read} dropped rows`, dropped.join(", "));
}

export function reportingDecoder<Rows>(
  schema: Schema.Decoder<Rows>,
): (carried: Readonly<Record<string, readonly unknown[]>>) => Effect.Effect<Option.Option<Rows>> {
  const decode = Schema.decodeUnknownResult(schema);

  return (carried) =>
    Effect.suspend(() => {
      const read = readNameOf(schema, carried);

      return Result.match(decode(carried), {
        onFailure: (error) =>
          Effect.as(
            reportOnce(`The live read ${read} did not decode`, failureKind(error)),
            Option.none(),
          ),
        onSuccess: (rows) => Effect.as(reportDropped(read, carried, rows), Option.some(rows)),
      });
    });
}

export function decodedLiveRows<Part extends string, Rows>(
  dependencies: StreamedFollowDependencies<Part>,
  first: FirstRead<SealedRead<Part>>,
  schema: Schema.Decoder<Rows>,
  joined?: (held: Rows, past: Rows) => Rows,
): Stream.Stream<Rows, LiveBroken> {
  const decode = rowsDecoder(schema);

  return liveAnswers(dependencies, first, liveReadMetricName(schema)).pipe(
    Stream.mapEffect((answer) =>
      Effect.flatMap(
        decode(answer.rows),
        Option.match({
          onNone: () => Effect.fail(new LiveBroken({ reason: ROW_UNDECODED })),
          onSome: (rows) => Effect.succeed({ rows, past: answer.past }),
        }),
      ),
    ),
    Stream.mapAccum(
      (): Rows | undefined => undefined,
      (held, answer) => {
        const rows =
          held !== undefined && answer.past && joined !== undefined
            ? joined(held, answer.rows)
            : answer.rows;

        return [rows, [rows]] as const;
      },
    ),
  );
}

function rowsDecoder<Rows>(
  schema: Schema.Decoder<Rows> | SlicedLiveRows<Rows>,
): (carried: Readonly<Record<string, readonly unknown[]>>) => Effect.Effect<Option.Option<Rows>> {
  if (!("decodeInSlices" in schema)) return reportingDecoder(schema);

  return (carried) =>
    Effect.flatMap(schema.decodeInSlices(carried), (rows) =>
      Effect.as(reportDropped(schema.name, carried, rows), Option.some(rows)),
    );
}

const REPLACED = Symbol("the page's whole answer was replaced");

const FIRST_PAGE: SyncStanding = { past: "", next: "", gone: [], paged: true };

interface Paging<Rows, Read> {
  page: string;
  at: string;
  readonly carried: Set<string>;
  held: Rows | undefined;
  readonly gone: Set<string>;
  moved: { readonly rows: Rows; readonly read: Read } | undefined;
}

export function followTakingRows<
  Part extends string,
  Rows,
  Read extends SealedRead<Part> = SealedRead<Part>,
>(
  dependencies: Omit<LiveFollowDependencies<Part>, "poll"> & {
    readonly poll: (
      after: string | undefined,
      cursor?: string,
      sync?: string,
      page?: string,
    ) => Effect.Effect<Read | LiveFailure>;
    readonly pages?: PagedRows<Rows>;
    readonly decoded?: (read: Read, rows: Rows) => void;
  },
  first: FirstRead<Read>,
  schema: Schema.Decoder<Rows> | SlicedLiveRows<Rows>,
  take: (rows: Rows, standing: SyncStanding | undefined, read: Read) => Effect.Effect<void>,
): Effect.Effect<void, LiveBroken> {
  const decode = rowsDecoder(schema);
  const parts = partsOf(first.peek());
  const { pages, decoded: heard } = dependencies;
  const taking = Semaphore.makeUnsafe(1).withPermits(1);
  let paging: Paging<Rows, Read> | undefined;

  const answerLanded = (read: Read, rows: Rows): Effect.Effect<unknown> => {
    const said = syncStandingOf(read);

    if (said?.past === undefined) {
      const page = pageOf(read);

      if (said === undefined || page === undefined) {
        paging = undefined;

        return take(rows, said, read);
      }

      paging = {
        page,
        at: said.next,
        carried: new Set(pages?.keysOf(rows)),
        held: undefined,
        gone: new Set(),
        moved: undefined,
      };

      return take(rows, FIRST_PAGE, read);
    }

    if (paging === undefined || pages?.over === undefined) return take(rows, said, read);

    for (const key of said.gone) paging.gone.add(key);

    for (const key of pages.keysOf(rows)) paging.gone.delete(key);

    const moved =
      paging.moved === undefined ? rows : pages.over(paging.moved.rows, rows, paging.gone);

    paging.moved = { rows: moved, read };
    paging.at = said.next;

    return take(rows, { past: said.past, next: "", at: said.next, gone: said.gone }, read);
  };

  const pageLanded = (asked: string, read: Read, rows: Rows): Effect.Effect<unknown> => {
    if (paging?.page !== asked) return Effect.succeed(REPLACED);
    const { carried, held, moved, gone, at } = paging;

    for (const key of pages?.keysOf(rows) ?? []) carried.add(key);
    const joined = held === undefined || pages === undefined ? rows : pages.join(held, rows);
    const next = pageOf(read);

    if (next !== undefined) {
      paging.page = next;
      paging.held = joined;

      return Effect.void;
    }

    paging = undefined;

    for (const key of gone) carried.delete(key);
    const standing: SyncStanding = { past: "", next: at, gone: [], paged: true, carried };

    if (moved === undefined || pages?.over === undefined) return take(joined, standing, read);

    for (const key of pages.keysOf(moved.rows)) carried.add(key);

    return take(pages.over(joined, moved.rows, gone), standing, moved.read);
  };

  const taken = (read: Read, asked?: string) => {
    const carried = rowsOf(parts, read);

    if (carried === undefined) return Effect.succeed(true);

    return Effect.flatMap(decode(carried), (decoded) =>
      Option.match(decoded, {
        onNone: () => Effect.succeed(false),
        onSome: (rows) => {
          heard?.(read, rows);

          const landed = Effect.suspend(() =>
            asked === undefined ? answerLanded(read, rows) : pageLanded(asked, read, rows),
          );

          return Effect.flatMap(taking(landed), (how) =>
            how === REPLACED ? Effect.never : Effect.succeed(true),
          );
        },
      }),
    );
  };

  const poll: LiveFollowDependencies<Part>["poll"] = (after, cursor, sync, page) =>
    Effect.flatMap(dependencies.poll(after, cursor, sync, page), (read) =>
      "failure" in read
        ? Effect.succeed(read)
        : Effect.map(taken(read, page), (decoded) =>
            decoded ? read : { failure: "a row did not decode" },
          ),
    );

  const besidePages = pages?.over !== undefined;

  const followed = (read: Read): Effect.Effect<void, LiveBroken> =>
    Effect.flatMap(taken(read), (decoded) =>
      decoded
        ? Stream.runDrain(
            liveAnswers(
              { ...dependencies, poll, besidePages },
              firstReadOf(read, first.askedAt),
              liveReadMetricName(schema),
            ),
          )
        : Effect.fail(new LiveBroken({ reason: ROW_UNDECODED })),
    );

  return Effect.flatMap(Effect.sync(first.take), followed);
}

const BEHIND_AFTER = Duration.seconds(10);

const SYNC_STALL = Duration.sum(LIVE_READ_HOLD, Duration.seconds(5));

export const FOLLOW_RESEAL = { FIRST: Duration.seconds(2), LONGEST: Duration.minutes(1) } as const;

const FOLLOW_DOUBLING = cappedExponential(FOLLOW_RESEAL.FIRST, FOLLOW_RESEAL.LONGEST);

export const FOLLOW_BACKOFF = untilRegained(FOLLOW_DOUBLING);

export function followBackoffWhile<Input>(
  again: (input: Input) => boolean,
): Schedule.Schedule<Duration.Duration, Input> {
  const doubling: Schedule.Schedule<Duration.Duration, Input> = FOLLOW_DOUBLING;

  return untilRegained(Schedule.while(doubling, ({ input }) => again(input)));
}

export function resealWait(fruitless: number): Duration.Duration {
  const doubled = Duration.times(FOLLOW_RESEAL.FIRST, 2 ** Math.max(0, fruitless - 1));

  return Duration.min(doubled, FOLLOW_RESEAL.LONGEST);
}

export const LIVE_RESTART = Duration.seconds(5);

export function restarting<E, R>(attempt: Effect.Effect<boolean, E, R>): Effect.Effect<void, E, R> {
  return Effect.asVoid(
    Effect.repeat(attempt, {
      schedule: untilRegained(Schedule.spaced(LIVE_RESTART)),
      while: (again) => again,
    }),
  );
}

export const LIVE_STATE = {
  WAITING: "waiting",
  STANDING: "standing",
  BROKEN: "broken",
  LIVE: "live",
  REFUSED: "refused",
} as const;

export type LiveState<Standing extends object, Broken extends object = Record<never, never>> =
  | { readonly kind: typeof LIVE_STATE.WAITING }
  | ({ readonly kind: typeof LIVE_STATE.STANDING } & Standing)
  | ({ readonly kind: typeof LIVE_STATE.BROKEN } & Broken);
