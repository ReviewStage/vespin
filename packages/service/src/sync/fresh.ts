import { Effect, Semaphore } from "effect";

interface Taken<A> {
  readonly run: number;
  readonly value: A;
}

export function freshOnce<A, E, R>(run: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
  const lock = Semaphore.makeUnsafe(1);
  let started = 0;
  let last: Taken<A> | undefined;

  return Effect.suspend(() => {
    const asked = started;

    return lock.withPermits(1)(
      Effect.andThen(
        Effect.yieldNow,
        Effect.suspend((): Effect.Effect<A, E, R> => {
          if (last !== undefined && last.run > asked) return Effect.succeed(last.value);

          started += 1;
          const taken = started;

          return Effect.map(run, (value) => {
            last = { run: taken, value };

            return value;
          });
        }),
      ),
    );
  });
}
