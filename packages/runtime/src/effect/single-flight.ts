import { type Context, Deferred, Effect, Semaphore } from "effect";

export function singleFlightEffect<E>(
  run: () => Effect.Effect<void, E>,
): () => Effect.Effect<void, E> {
  const gate = Semaphore.makeUnsafe(1);
  let flight: Deferred.Deferred<void, E> | undefined;

  function join(services: Context.Context<never>): Deferred.Deferred<void, E> {
    return Effect.runSync(
      gate.withPermits(1)(
        Effect.sync(() => {
          if (flight) return flight;
          const own = Deferred.makeUnsafe<void, E>();
          flight = own;
          Effect.runForkWith(services)(run()).addObserver((exit) => {
            flight = undefined;
            Deferred.doneUnsafe(own, exit);
          });

          return own;
        }),
      ),
    );
  }

  return () =>
    Effect.flatMap(Effect.context<never>(), (services) => Deferred.await(join(services)));
}
