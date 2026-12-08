import { Clock, Context, Duration, Effect, Layer, Semaphore } from "effect";

const LANE = {
  PERMITS: 3,
  OWN_KEEP: Duration.minutes(2),
  OWN_MOST: 10_000,
} as const;

export interface LookLaneService {
  readonly woken: <A, E, R>(
    look: Effect.Effect<A, E, R>,
    txids: readonly string[],
  ) => Effect.Effect<A, E, R>;
  readonly wrote: (txid: string) => Effect.Effect<void>;
}

const NO_LANE: LookLaneService = {
  woken: (look) => look,
  wrote: () => Effect.void,
};

export const LookLane = Context.Reference<LookLaneService>("@repo/service/LookLane", {
  defaultValue: () => NO_LANE,
});

interface Waiter {
  readonly txids: ReadonlySet<string>;
  readonly wake: () => void;
}

function ownWrites() {
  const writes = new Map<string, number>();
  const waiters = new Set<Waiter>();

  const pruned = (now: number) => {
    const oldest = now - Duration.toMillis(LANE.OWN_KEEP);

    for (const [txid, at] of writes) {
      if (at >= oldest && writes.size <= LANE.OWN_MOST) break;
      writes.delete(txid);
    }
  };

  const add = (txid: string) =>
    Effect.map(Clock.currentTimeMillis, (now) => {
      writes.delete(txid);
      writes.set(txid, now);
      pruned(now);

      for (const waiter of waiters) if (waiter.txids.has(txid)) waiter.wake();
    });

  const awaited = (txids: readonly string[]) =>
    Effect.callback<void>((resume) => {
      if (txids.some((txid) => writes.has(txid))) return resume(Effect.void);

      const waiter: Waiter = {
        txids: new Set(txids),
        wake: () => {
          waiters.delete(waiter);
          resume(Effect.void);
        },
      };

      waiters.add(waiter);

      return Effect.sync(() => {
        waiters.delete(waiter);
      });
    });

  return { add, awaited };
}

function lookLaneOf(permits: number): LookLaneService {
  const lane = Semaphore.makeUnsafe(permits);
  const own = ownWrites();

  return {
    woken: (look, txids) =>
      txids.length === 0
        ? lane.withPermits(1)(look)
        : Effect.race(lane.withPermits(1)(look), Effect.andThen(own.awaited(txids), look)),
    wrote: own.add,
  };
}

export const lookLane = Layer.effect(
  LookLane,
  Effect.sync(() => lookLaneOf(LANE.PERMITS)),
);
