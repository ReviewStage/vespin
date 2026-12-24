import { it } from "@effect/vitest";
import { getTestDB } from "@repo/database/testing";
import { Duration, Effect, Option, Queue } from "effect";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { deliveredInProcess } from "./in-process-delivery.js";

it.layer(getTestDB())("a message delivered in process", (it) => {
  it.effect("leaves the transaction it was published in", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const joined = yield* Queue.unbounded<boolean>();

      yield* client.withTransaction(
        deliveredInProcess({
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

  it.effect("comes again with its count after a failure, until it is no longer kept", () =>
    Effect.gen(function* () {
      const counts: number[] = [];
      const now = yield* Effect.clockWith((clock) => clock.currentTimeMillis);

      yield* deliveredInProcess({
        consume: (count) => {
          counts.push(count);

          return Effect.fail("not yet");
        },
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
    }),
  );
});
