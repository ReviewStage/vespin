import * as Sentry from "@sentry/effect";
import { Clock, Context, Duration, Effect, Layer, Option } from "effect";

const LANE = {
  PERMITS: 3,
  OWN_KEEP: Duration.minutes(2),
  OWN_MOST: 10_000,
  LONG_WAIT_MILLIS: 250,
} as const;

const LANE_METRIC = {
  WAIT_MILLIS: "app.look_lane.wait_ms",
  HOLD_MILLIS: "app.look_lane.hold_ms",
  IN_USE: "app.look_lane.in_use",
  WAITERS: "app.look_lane.waiters",
  ADMISSIONS: "app.look_lane.admissions",
} as const;

const ADMISSION = {
  QUEUED: "queued",
  IMMEDIATE: "immediate",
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

  const tookPermit = (by: 1 | -1) => {
    taken += by;
    Sentry.metrics.gauge(LANE_METRIC.IN_USE, taken);
  };

  const queued = (by: 1 | -1) => {
    waiting += by;
    Sentry.metrics.gauge(LANE_METRIC.WAITERS, waiting);
  };

  const claimed = (
    txids: readonly string[],
    viewer: Option.Option<string>,
    unblocked: Admission,
  ): Option.Option<Admission> => {
    if (ownOf(txids, viewer)) return Option.some(ADMISSION.OWN_BYPASS);

    if (taken >= permits) return Option.none();

    tookPermit(1);

    return Option.some(unblocked);
  };

  const claimedInTurn = (
    txids: readonly string[],
    viewer: Option.Option<string>,
    turned: Effect.Effect<void>,
  ): Effect.Effect<Admission> =>
    Effect.flatMap(turned, () =>
      Option.match(claimed(txids, viewer, ADMISSION.QUEUED), {
        onNone: () => claimedInTurn(txids, viewer, turned),
        onSome: Effect.succeed,
      }),
    );

  const admission = (
    txids: readonly string[],
    viewer: Option.Option<string>,
    turned: Effect.Effect<void>,
  ) =>
    Effect.suspend(() => {
      const atOnce = claimed(txids, viewer, ADMISSION.IMMEDIATE);

      if (Option.isSome(atOnce)) return Effect.succeed(atOnce.value);

      queued(1);

      return Effect.ensuring(
        claimedInTurn(txids, viewer, turned),
        Effect.sync(() => queued(-1)),
      );
    });

  const admitted = (mode: Admission, waitMs: number) => {
    Sentry.metrics.count(LANE_METRIC.ADMISSIONS, 1, { attributes: { mode } });
    Sentry.metrics.distribution(LANE_METRIC.WAIT_MILLIS, waitMs, IN_MILLIS);

    return waitMs > LANE.LONG_WAIT_MILLIS
      ? Effect.annotateLogs(Effect.logWarning("a woken look waited long for the look lane"), {
          waitMs,
          mode,
          inUse: taken,
          waiters: waiting,
        })
      : Effect.void;
  };

  const released = (admittedAt: number) =>
    Effect.flatMap(Clock.currentTimeMillis, (now) =>
      Effect.sync(() => {
        tookPermit(-1);
        Sentry.metrics.distribution(LANE_METRIC.HOLD_MILLIS, now - admittedAt, IN_MILLIS);
        stirred();
      }),
    );

  const woken = <A, E, R>(
    look: Effect.Effect<A, E, R>,
    txids: readonly string[],
    viewer: Option.Option<string>,
  ) =>
    Effect.uninterruptibleMask((restore) =>
      Effect.gen(function* () {
        const askedAt = yield* Clock.currentTimeMillis;
        pruned(askedAt);
        const mode = yield* admission(txids, viewer, restore(turn(txids, viewer)));
        const admittedAt = yield* Clock.currentTimeMillis;
        yield* admitted(mode, admittedAt - askedAt);

        return yield* mode === ADMISSION.OWN_BYPASS
          ? restore(look)
          : Effect.ensuring(restore(look), released(admittedAt));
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
