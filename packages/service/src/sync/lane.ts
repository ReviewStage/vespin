import { Clock, Context, Duration, Effect, Layer, Option } from "effect";

const LANE = {
  PERMITS: 3,
  OWN_KEEP: Duration.minutes(2),
  OWN_MOST: 10_000,
} as const;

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

  const woken = <A, E, R>(
    look: Effect.Effect<A, E, R>,
    txids: readonly string[],
    viewer: Option.Option<string>,
  ) =>
    Effect.flatMap(Clock.currentTimeMillis, (now) => {
      pruned(now);

      return admittedLook(look, txids, viewer);
    });

  const admittedLook = <A, E, R>(
    look: Effect.Effect<A, E, R>,
    txids: readonly string[],
    viewer: Option.Option<string>,
  ) =>
    Effect.uninterruptibleMask((restore) => {
      const admitted: Effect.Effect<A, E, R> = Effect.suspend(() => {
        if (ownOf(txids, viewer)) return restore(look);

        if (taken >= permits) return Effect.flatMap(restore(turn(txids, viewer)), () => admitted);

        taken += 1;

        return Effect.ensuring(
          restore(look),
          Effect.sync(() => {
            taken -= 1;
            stirred();
          }),
        );
      });

      return admitted;
    });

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
