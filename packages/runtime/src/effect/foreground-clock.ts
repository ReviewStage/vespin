import { Brand, Context, Duration } from "effect";

export type ForegroundMillis = number & Brand.Brand<"ForegroundMillis">;

const foregroundMillis = Brand.nominal<ForegroundMillis>();

export interface ForegroundClock {
  now(): ForegroundMillis;
  running(): boolean;
  onRunning(listener: () => void): () => void;
}

export interface StoppingForegroundClock extends ForegroundClock {
  away(): void;
  back(): void;
}

export function foregroundClockOver(
  monotonic: () => number,
  front: boolean,
): StoppingForegroundClock {
  let stood = 0;
  let stoppedAt: number | undefined = front ? undefined : monotonic();
  const listeners = new Set<() => void>();

  return {
    now: () => foregroundMillis((stoppedAt ?? monotonic()) - stood),
    running: () => stoppedAt === undefined,
    onRunning: (listener) => {
      listeners.add(listener);

      return () => void listeners.delete(listener);
    },
    away: () => {
      stoppedAt ??= monotonic();
    },
    back: () => {
      if (stoppedAt === undefined) return;
      stood += monotonic() - stoppedAt;
      stoppedAt = undefined;

      for (const listener of [...listeners]) listener();
    },
  };
}

export const ForegroundClock = Context.Reference<ForegroundClock>("@repo/runtime/ForegroundClock", {
  defaultValue: () => foregroundClockOver(() => performance.now(), true),
});

export function foregroundAfter(at: ForegroundMillis, duration: Duration.Input): ForegroundMillis {
  return foregroundMillis(at + Duration.toMillis(duration));
}

export function foregroundPassed(clock: ForegroundClock, deadline: ForegroundMillis): boolean {
  return clock.now() > deadline;
}

export function atForeground(
  clock: ForegroundClock,
  deadline: ForegroundMillis,
  then: () => void,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unheard: () => void = () => undefined;

  const wait = (): void => {
    if (!clock.running()) {
      unheard = clock.onRunning(() => {
        unheard();
        wait();
      });

      return;
    }

    timer = setTimeout(
      () => (clock.now() >= deadline ? then() : wait()),
      Math.max(0, deadline - clock.now()),
    );
  };

  wait();

  return () => {
    clearTimeout(timer);
    unheard();
  };
}

export function everyForeground(
  clock: ForegroundClock,
  every: Duration.Input,
  then: () => void,
): () => void {
  let stop: () => void = () => undefined;

  const next = () => {
    stop = atForeground(clock, foregroundAfter(clock.now(), every), () => {
      then();
      next();
    });
  };

  next();

  return () => stop();
}
