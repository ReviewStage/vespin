import { Effect, Semaphore } from "effect";

interface Taken<A> {
  readonly run: number;
  readonly value: A;
}

export const FRESH_FROM = { RAN: "ran", JOINED: "joined" } as const;

export type FreshFrom = (typeof FRESH_FROM)[keyof typeof FRESH_FROM];

export interface Freshened<A> {
  readonly value: A;
  readonly from: FreshFrom;
}

export function freshOnce<A, E, R>(run: Effect.Effect<A, E, R>): Effect.Effect<Freshened<A>, E, R> {
  const lock = Semaphore.makeUnsafe(1);
  let started = 0;
  let last: Taken<A> | undefined;

  return Effect.suspend(() => {
    const asked = started;

    return lock.withPermits(1)(
      Effect.suspend((): Effect.Effect<Freshened<A>, E, R> => {
        if (last !== undefined && last.run > asked) {
          return Effect.succeed({ value: last.value, from: FRESH_FROM.JOINED });
        }

        started += 1;
        const taken = started;

        return Effect.map(run, (value) => {
          last = { run: taken, value };

          return { value, from: FRESH_FROM.RAN };
        });
      }),
    );
  });
}
