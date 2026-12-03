import { Cause, Context, Duration, Effect, Exit } from "effect";

const RENDERER_SERVICES: Context.Context<never> = Context.empty();

export const rendererServicesNow = (): Context.Context<never> => RENDERER_SERVICES;

export const rendererPause = (ms: number): Promise<void> =>
  Effect.runPromiseWith(rendererServicesNow())(Effect.sleep(Duration.millis(ms)));

export const rendererFork = (effect: Effect.Effect<void>): (() => void) => {
  const fiber = Effect.runForkWith(rendererServicesNow())(effect);

  return () => fiber.interruptUnsafe();
};

export const rendererPromise = <A, E>(
  effect: Effect.Effect<A, E>,
  signal?: AbortSignal,
): Promise<A> =>
  Effect.runPromiseExitWith(rendererServicesNow())(effect, { signal }).then((exit) =>
    Exit.isSuccess(exit) ? exit.value : Promise.reject(Cause.squash(exit.cause)),
  );
