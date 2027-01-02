import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { getTestDB } from "@repo/database/testing";
import { Duration, Effect, Option, Queue } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { sentTelemetry } from "../testing/sent-telemetry.js";
import { deliveredInProcess } from "./in-process-delivery.js";

it.layer(getTestDB())("a message delivered in process", (it) => {
  it.effect("leaves the transaction it was published in", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const joined = yield* Queue.unbounded<boolean>();

      yield* client.withTransaction(
        deliveredInProcess({
          queue: "due-checks",
          consume: () =>
            Effect.flatMap(Effect.serviceOption(client.transactionService), (transaction) =>
              Queue.offer(joined, Option.isSome(transaction)),
            ),
          delay: Duration.zero,
          until: Number.POSITIVE_INFINITY,
          again: Duration.seconds(1),
          label: "a test message",
        }),
      );
      yield* TestClock.adjust(Duration.zero);

      expect(yield* Queue.take(joined)).toBe(false);
    }),
  );

  it.effect(
    "comes again with its count and its system handle after a failure, until it is no longer kept",
    () =>
      Effect.gen(function* () {
        const counts: number[] = [];
        const handles: unknown[] = [];
        const now = yield* Effect.clockWith((clock) => clock.currentTimeMillis);

        yield* deliveredInProcess({
          queue: "due-checks",
          consume: (count) =>
            Effect.flatMap(Database, (db) => {
              counts.push(count);
              handles.push(db);

              return Effect.fail("not yet");
            }),
          delay: Duration.seconds(5),
          until: now + Duration.toMillis(Duration.seconds(25)),
          again: Duration.seconds(10),
          label: "a test message",
        });

        yield* TestClock.adjust(Duration.seconds(4));
        expect(counts).toEqual([]);

        yield* TestClock.adjust(Duration.seconds(11));
        expect(counts).toEqual([1, 2]);

        yield* TestClock.adjust(Duration.minutes(1));
        expect(counts).toEqual([1, 2]);

        const system = expect.objectContaining({ job: "due-checks" });
        expect(handles).toEqual([system, system]);
      }),
  );

  it.effect("tells how long each delivery took, its retry, and its drop once no longer kept", () =>
    Effect.gen(function* () {
      const context = yield* Effect.context<Database | SqlClient.SqlClient>();
      const now = yield* Effect.clockWith((clock) => clock.currentTimeMillis);

      const told = yield* sentTelemetry(
        Effect.gen(function* () {
          yield* deliveredInProcess({
            queue: "due-checks",
            consume: () => Effect.andThen(Effect.sleep("25 millis"), Effect.fail("not yet")),
            delay: Duration.zero,
            until: now + Duration.toMillis(Duration.seconds(15)),
            again: Duration.seconds(10),
            label: "a test message",
          });
          yield* TestClock.adjust(Duration.minutes(1));
        }).pipe(Effect.provideContext(context)),
      );

      const attributes = { queue: "due-checks" };
      const took = { value: 25, unit: "millisecond", attributes };
      expect(told.metrics("app.queue.delivery_ms")).toEqual([took, took]);
      expect(told.metrics("app.queue.retries")).toEqual([{ value: 1, attributes }]);
      expect(told.metrics("app.queue.dropped")).toEqual([
        { value: 1, attributes: { ...attributes, reason: "expired" } },
      ]);
    }),
  );
});
