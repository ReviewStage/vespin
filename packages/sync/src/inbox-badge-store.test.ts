import { it } from "@effect/vitest";
import { Effect, Queue } from "effect";
import { expect } from "vitest";
import { inboxBadgeStore } from "./inbox-badge-store.js";
import { EVERY_SCOPE, INVALIDATION_SOURCE, invalidationBus } from "./index.js";

const INBOX_THREAD = {};

it.effect("tells a new count alone, past a failed count and a listener that throws", () =>
  Effect.gen(function* () {
    const bus = invalidationBus();
    const answers = yield* Queue.unbounded<Effect.Effect<number, string>>();
    const asked = yield* Queue.unbounded<void>();
    const failures: string[] = [];
    const told: (number | undefined)[] = [];

    const badge = yield* inboxBadgeStore({
      engine: {
        count: () =>
          Effect.andThen(Queue.offer(asked, undefined), Effect.flatten(Queue.take(answers))),
      },
      invalidations: bus,
      inboxThread: INBOX_THREAD,
      onFailure: (failure) => Effect.sync(() => failures.push(failure)),
    });

    badge.subscribe(() => {
      throw new Error("listener");
    });
    const stop = badge.subscribe(() => told.push(badge.read()));

    const moved = () =>
      bus.emit({
        kind: INBOX_THREAD,
        scopes: EVERY_SCOPE,
        keys: [],
        source: INVALIDATION_SOURCE.SYNC,
      });

    const answered = (answer: Effect.Effect<number, string>) =>
      Effect.gen(function* () {
        yield* Queue.take(asked);
        moved();
        moved();
        yield* Queue.offer(answers, answer);
      });

    expect(badge.read()).toBeUndefined();
    yield* answered(Effect.succeed(2));
    yield* answered(Effect.fail("unread"));
    yield* answered(Effect.succeed(2));
    yield* answered(Effect.succeed(3));
    yield* Queue.take(asked);

    expect({ told, failures, now: badge.read() }).toEqual({
      told: [2, 3],
      failures: ["unread"],
      now: 3,
    });

    stop();
    yield* Queue.offer(answers, Effect.succeed(4));
    yield* Effect.yieldNow;
    expect(yield* Queue.size(asked)).toBe(0);
    expect(told).toEqual([2, 3]);
  }),
);
