import { Duration, Effect, type Fiber, type Scope } from "effect";

export const scheduleOnce = <A, E, R>(
  delayMs: number,
  work: Effect.Effect<A, E, R>,
): Effect.Effect<Fiber.Fiber<A, E>, never, R | Scope.Scope> =>
  Effect.forkScoped(Effect.delay(work, Duration.millis(delayMs)));
