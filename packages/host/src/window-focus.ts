import { Effect, PubSub, type Scope, Stream } from "effect";

interface Signal {
  readonly raise: Effect.Effect<void>;
  readonly heard: Effect.Effect<Stream.Stream<void>, never, Scope.Scope>;
}

export interface WindowFocus extends Signal {
  readonly socketsStale: Signal;
}

const signal: Effect.Effect<Signal, never, Scope.Scope> = Effect.map(
  Effect.acquireRelease(PubSub.unbounded<void>(), PubSub.shutdown),
  (raised) => ({
    raise: Effect.asVoid(PubSub.publish(raised, undefined)),
    heard: Effect.map(PubSub.subscribe(raised), Stream.fromSubscription),
  }),
);

export const windowFocus: Effect.Effect<WindowFocus, never, Scope.Scope> = Effect.gen(function* () {
  return { ...(yield* signal), socketsStale: yield* signal };
});
