import * as Sentry from "@sentry/effect";
import { Clock, Context, Duration, Effect, Layer, Option } from "effect";

const LANE = {
  PERMITS: 6,
  OWN_KEEP: Duration.minutes(2),
  OWN_MOST: 10_000,
  LONG_WAIT_MILLIS: 250,
} as const;

const LANE_METRIC = {
  ADMISSIONS: "app.look_lane.admissions",
  WAIT_MILLIS: "app.look_lane.wait_ms",
  HOLD_MILLIS: "app.look_lane.hold_ms",
  IN_USE: "app.look_lane.in_use",
  WAITERS: "app.look_lane.waiters",
} as const;

const ADMISSION = {
  IMMEDIATE: "immediate",
  QUEUED: "queued",
  OWN_BYPASS: "own_bypass",
} as const;

type Admission = (typeof ADMISSION)[keyof typeof ADMISSION];

const IN_MILLIS = { unit: "millisecond" } as const;

export interface LookLaneService {
  readonly woken: <A, E, R>(
    look: Effect.Effect<A, E, R>,
    txids: readonly string[],
    viewer: Option.Option<string>,
  ) => Effect.Effect<A, E, R>;
  readonly wrote: (txid: string, writer: string) => Effect.Effect<void>;
}

export class LaneCaller extends Context.Service<LaneCaller, { userId: Option.Option<string> }>()(
  "@repo/service/LaneCaller",
) {}

const NO_LANE: LookLaneService = {
  woken: (look) => look,
  wrote: () => Effect.void,
};

export const LookLane = Context.Reference<LookLaneService>("@repo/service/LookLane", {
  defaultValue: () => NO_LANE,
});

interface OwnWrite {
  readonly at: number;
  readonly writer: string;
}

function laneOf(permits: number): LookLaneService {
  const writes = new Map<string, OwnWrite>();
  const waiters = new Set<() => void>();
  let taken = 0;
  let waiting = 0;

  const pruned = (now: number) => {
    const oldest = now - Duration.toMillis(LANE.OWN_KEEP);

    for (const [txid, { at }] of writes) {
      if (at >= oldest && writes.size <= LANE.OWN_MOST) break;
      writes.delete(txid);
    }
  };

  const ownOf = (txids: readonly string[], viewer: Option.Option<string>) =>
    Option.isSome(viewer) && txids.some((txid) => writes.get(txid)?.writer === viewer.value);

  const stirred = () => {
    for (const waiter of waiters) waiter();
  };

  const turn = (txids: readonly string[], viewer: Option.Option<string>) =>
    Effect.callback<void>((resume) => {
      const waiter = () => {
        if (taken >= permits && !ownOf(txids, viewer)) return;
        waiters.delete(waiter);
        resume(Effect.void);
      };

      waiters.add(waiter);
      waiter();

      return Effect.sync(() => {
        waiters.delete(waiter);
      });
    });

  const permitsTaken = (by: 1 | -1) => {
    taken += by;
    Sentry.metrics.gauge(LANE_METRIC.IN_USE, taken);
  };

  const waitersJoined = (by: 1 | -1) => {
    waiting += by;
    Sentry.metrics.gauge(LANE_METRIC.WAITERS, waiting);
  };

  const claimed = (
    txids: readonly string[],
    viewer: Option.Option<string>,
    withPermit: Admission,
  ): Option.Option<Admission> => {
    if (ownOf(txids, viewer)) return Option.some(ADMISSION.OWN_BYPASS);

    if (taken >= permits) return Option.none();

    permitsTaken(1);

    return Option.some(withPermit);
  };

  const admission = Effect.fnUntraced(function* (
    txids: readonly string[],
    viewer: Option.Option<string>,
    turned: Effect.Effect<void>,
  ) {
    const atOnce = claimed(txids, viewer, ADMISSION.IMMEDIATE);

    if (Option.isSome(atOnce)) return atOnce.value;

    waitersJoined(1);

    const inTurn: Effect.Effect<Admission> = Effect.flatMap(turned, () =>
      Option.match(claimed(txids, viewer, ADMISSION.QUEUED), {
        onNone: () => inTurn,
        onSome: Effect.succeed,
      }),
    );

    return yield* Effect.ensuring(
      inTurn,
      Effect.sync(() => waitersJoined(-1)),
    );
  });

  const reported = (mode: Admission, waited: Duration.Duration) =>
    Effect.suspend(() => {
      const waitMs = Duration.toMillis(waited);
      Sentry.metrics.count(LANE_METRIC.ADMISSIONS, 1, { attributes: { mode } });
      Sentry.metrics.distribution(LANE_METRIC.WAIT_MILLIS, waitMs, IN_MILLIS);

      if (waitMs <= LANE.LONG_WAIT_MILLIS) return Effect.void;

      return Effect.annotateLogs(Effect.logWarning("a look waited long for the look lane"), {
        waitMs,
        mode,
        inUse: taken,
        waiters: waiting,
      });
    });

  const released = (since: bigint) =>
    Effect.map(Clock.monotonicTimeNanos, (now) => {
      permitsTaken(-1);
      stirred();
      Sentry.metrics.distribution(
        LANE_METRIC.HOLD_MILLIS,
        Duration.toMillis(Duration.nanos(now - since)),
        IN_MILLIS,
      );
    });

  const woken = <A, E, R>(
    look: Effect.Effect<A, E, R>,
    txids: readonly string[],
    viewer: Option.Option<string>,
  ) =>
    Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        pruned(yield* Clock.currentTimeMillis);

        const [waited, mode] = yield* Effect.timed(
          admission(txids, viewer, restore(turn(txids, viewer))),
        );

        const admitted = Effect.andThen(reported(mode, waited), restore(look));

        if (mode === ADMISSION.OWN_BYPASS) return yield* admitted;

        return yield* Effect.ensuring(admitted, released(yield* Clock.monotonicTimeNanos));
      }),
    );

  const wrote = (txid: string, writer: string) =>
    Effect.map(Clock.currentTimeMillis, (now) => {
      writes.delete(txid);
      writes.set(txid, { at: now, writer });
      pruned(now);
      stirred();
    });

  return { woken, wrote };
}

export const lookLane = Layer.effect(
  LookLane,
  Effect.sync(() => laneOf(LANE.PERMITS)),
);
