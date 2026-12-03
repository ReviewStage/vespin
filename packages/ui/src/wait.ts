import type { Store } from "@tanstack/react-store";
import { Clock, Context, Duration, Effect, Stream } from "effect";
import { useEffect, useRef, useState } from "react";
import { effectServices, forkEffect } from "./ui-runtime.js";

export type ForkEffect = (effect: Effect.Effect<void>) => () => void;

export function streamInto<A>(stream: Stream.Stream<A>, store: Store<A>): Effect.Effect<void> {
  return Stream.runForEach(stream, (value) => Effect.sync(() => store.setState(() => value)));
}

export interface Wait {
  readonly start: (effect: Effect.Effect<void>) => void;
  readonly stop: () => void;
}

export function createWait(fork: ForkEffect = forkEffect): Wait {
  let running: (() => void) | undefined;

  const stop = () => {
    running?.();
    running = undefined;
  };

  return {
    start: (effect) => {
      stop();
      running = fork(effect);
    },
    stop,
  };
}

export function useWait(fork?: ForkEffect): Wait {
  const [wait] = useState(() => createWait(fork));
  useEffect(() => wait.stop, [wait]);

  return wait;
}

export interface Rest<A> {
  readonly aim: (subject: A | undefined) => void;
  readonly stop: () => void;
}

export function createRest<A>(span: Duration.Input, land: (subject: A) => void): Rest<A> {
  const spanMillis = Duration.toMillis(span);
  let aimed: { readonly subject: A; readonly at: number } | undefined;
  let forks = 0;
  let sleeping: number | undefined;
  let interrupt: (() => void) | undefined;

  const settle = Effect.gen(function* () {
    for (let resting = aimed; resting !== undefined; resting = aimed) {
      const left = resting.at + spanMillis - (yield* Clock.currentTimeMillis);

      if (left <= 0) {
        aimed = undefined;
        land(resting.subject);

        return;
      }

      yield* Effect.sleep(left);
    }
  });

  return {
    aim: (subject) => {
      aimed =
        subject === undefined
          ? undefined
          : {
              subject,
              at: Context.get(effectServices.state, Clock.Clock).currentTimeMillisUnsafe(),
            };

      if (aimed === undefined || sleeping !== undefined) return;
      forks += 1;
      const own = forks;
      sleeping = own;
      interrupt = forkEffect(
        Effect.ensuring(
          settle,
          Effect.sync(() => {
            if (sleeping === own) sleeping = undefined;
          }),
        ),
      );
    },
    stop: () => {
      aimed = undefined;
      sleeping = undefined;
      interrupt?.();
      interrupt = undefined;
    },
  };
}

export function useRest<A>(span: Duration.Input, land: (subject: A) => void): Rest<A> {
  const landing = useRef(land);
  landing.current = land;
  const [rest] = useState(() => createRest<A>(span, (subject) => landing.current(subject)));
  useEffect(() => rest.stop, [rest]);

  return rest;
}
