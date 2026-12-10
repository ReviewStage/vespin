import { Cause, Duration, Effect, Exit } from "effect";

export const rendererPause = (ms: number): Promise<void> =>
  Effect.runPromise(Effect.sleep(Duration.millis(ms)));

export const rendererFork = (effect: Effect.Effect<void>): (() => void) => {
  const fiber = Effect.runFork(effect);

  return () => fiber.interruptUnsafe();
};

export const rendererPromise = <A, E>(
  effect: Effect.Effect<A, E>,
  signal?: AbortSignal,
): Promise<A> =>
  Effect.runPromiseExit(effect, { signal }).then((exit) =>
    Exit.isSuccess(exit) ? exit.value : Promise.reject(Cause.squash(exit.cause)),
  );
