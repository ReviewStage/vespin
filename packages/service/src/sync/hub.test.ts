import { expect, it } from "@effect/vitest";
import { SyncListener } from "@repo/database/sync/listener";
import { TOPIC } from "@repo/database/sync/notification";
import { Context, Duration, Effect, Fiber, Layer, Queue, Stream } from "effect";
import { TestClock } from "effect/testing";
import { sentMetrics } from "../testing/sent-metrics.js";
import { recordingSentry } from "../testing/sentry-transport.js";
import { syncHub } from "./hub.js";
import { Sync } from "./watch.js";

const COALESCE = Duration.millis(100);

const echoingListener = (payloads: Queue.Queue<string>) =>
  Layer.succeed(SyncListener, {
    listen: Effect.succeed({
      payloads: Stream.fromQueue(payloads),
      notify: (payload: string) => Effect.as(Queue.offer(payloads, payload), 0),
    }),
  });

it.effect(
  "a notification naming a topic kind this build does not know still wakes its known topics",
  () =>
    Effect.scoped(
      Effect.gen(function* () {
        const payloads = yield* Queue.unbounded<string>();
        const built = yield* Layer.build(syncHub.pipe(Layer.provide(echoingListener(payloads))));

        const watch = yield* Context.get(built, Sync).watch(
          [[TOPIC.TASK, "task-1"]],
          Duration.hours(1),
        );

        const woken = yield* Effect.forkChild(watch.next, { startImmediately: true });

        yield* Queue.offer(
          payloads,
          JSON.stringify({
            t: [
              ["kind-from-a-newer-build", "a-1"],
              [TOPIC.TASK, "task-1"],
            ],
            x: "42",
          }),
        );
        yield* TestClock.adjust(COALESCE);

        expect(yield* Fiber.join(woken)).toEqual(["42"]);
      }),
    ),
);

it.effect(
  "the watchers and the distinct topics they stand on are gauged as each comes and goes",
  () =>
    Effect.gen(function* () {
      const sentry = recordingSentry();

      yield* Effect.scoped(
        Effect.gen(function* () {
          const payloads = yield* Queue.unbounded<string>();
          const built = yield* Layer.build(syncHub.pipe(Layer.provide(echoingListener(payloads))));
          const { watch } = Context.get(built, Sync);

          yield* Effect.scoped(
            Effect.gen(function* () {
              yield* watch([[TOPIC.TASK, "task-1"]], Duration.hours(1));
              yield* Effect.scoped(
                watch(
                  [
                    [TOPIC.TASK, "task-1"],
                    [TOPIC.TASK, "task-2"],
                    [TOPIC.ACCOUNT, "account-1"],
                  ],
                  Duration.hours(1),
                ),
              );
            }),
          );
        }),
      ).pipe(Effect.provide(sentry.layer));

      const valuesOf = (gauge: string) =>
        sentMetrics(sentry).flatMap(({ name, value }) => (name === gauge ? [value] : []));

      expect(valuesOf("app.sync.watchers")).toEqual([1, 2, 1, 0]);
      expect(valuesOf("app.sync.topics")).toEqual([1, 3, 1, 0]);
    }),
);
