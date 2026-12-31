import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { getTestDB } from "@repo/database/testing";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { BadRequestError } from "@vercel/queue";
import { sql } from "drizzle-orm";
import { Clock, Duration, Effect, Layer, Logger, Queue } from "effect";
import { TestClock } from "effect/testing";
import { unqueuedPullRequestRecheckArmed } from "../github/unqueued-pull-requests.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckHandler,
  dueCheckMoved,
} from "./due-check-handler.js";
import {
  DueCheckRegistry,
  dueCheckArmed,
  dueCheckListener,
  dueChecksQueuedWith,
  republishOverdueDueChecks,
} from "./due-checks.js";

const TEST_KIND = "test-deadline";

const QUEUE_KEY_LIMIT = 256;

interface FakeRows {
  readonly deadlines: Map<string, number>;
  readonly acted: string[];
  readonly missed: Set<string>;
}

function fakeRows(): FakeRows {
  return { deadlines: new Map(), acted: [], missed: new Set() };
}

function handlerOver(rows: FakeRows): DueCheckHandler {
  return {
    handle: (id) =>
      Effect.gen(function* () {
        const deadline = rows.deadlines.get(id);

        if (deadline === undefined || rows.missed.has(id)) return DUE_CHECK_SETTLED;

        if (deadline > (yield* Clock.currentTimeMillis)) return dueCheckMoved(deadline);
        rows.deadlines.delete(id);
        rows.acted.push(id);

        return DUE_CHECK_ACTED;
      }),
    overdue: (now, graceMs, limit) =>
      Effect.succeed(
        [...rows.deadlines]
          .filter(([, dueAt]) => dueAt < now - graceMs)
          .slice(0, limit)
          .map(([id, dueAt]) => ({ id, dueAt })),
      ),
  };
}

const armedAfter = (rows: FakeRows, after: Duration.Duration) =>
  Effect.gen(function* () {
    const id = randomUUID();
    const dueAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(after);
    rows.deadlines.set(id, dueAt);
    yield* dueCheckArmed({ kind: TEST_KIND, id, dueAt });

    return id;
  });

const withRows = <A, E, R>(test: (rows: FakeRows) => Effect.Effect<A, E, R>) => {
  const rows = fakeRows();

  return test(rows).pipe(
    Effect.provideService(DueCheckRegistry, { [TEST_KIND]: handlerOver(rows) }),
    Effect.provide(Layer.merge(noNetwork, memorySandbox().layer)),
  );
};

it.layer(getTestDB())("a due check", (it) => {
  it.effect("acts on its row once the deadline passes, not before", () =>
    withRows((rows) =>
      Effect.gen(function* () {
        const id = yield* armedAfter(rows, Duration.minutes(1));

        yield* TestClock.adjust(Duration.seconds(59));
        assert.deepEqual(rows.acted, []);

        yield* TestClock.adjust(Duration.seconds(1));
        assert.deepEqual(rows.acted, [id]);
      }),
    ),
  );

  it.effect("re-arms for a deadline moved later and acts only then", () =>
    withRows((rows) =>
      Effect.gen(function* () {
        const id = yield* armedAfter(rows, Duration.minutes(1));
        rows.deadlines.set(
          id,
          (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.minutes(3)),
        );

        yield* TestClock.adjust(Duration.minutes(2));
        assert.deepEqual(rows.acted, []);

        yield* TestClock.adjust(Duration.minutes(1));
        assert.deepEqual(rows.acted, [id]);
      }),
    ),
  );

  it.effect("is acknowledged for a row gone by its deadline and never comes again", () =>
    withRows((rows) =>
      Effect.gen(function* () {
        const id = yield* armedAfter(rows, Duration.minutes(1));
        rows.deadlines.delete(id);

        yield* TestClock.adjust(Duration.minutes(1));
        rows.deadlines.set(id, yield* Clock.currentTimeMillis);

        yield* TestClock.adjust(Duration.hours(2));
        assert.deepEqual(rows.acted, []);
      }),
    ),
  );

  it.effect("past the queue's longest delay, waits out the whole deadline", () =>
    withRows((rows) =>
      Effect.gen(function* () {
        const id = yield* armedAfter(rows, Duration.days(10));

        yield* TestClock.adjust(Duration.days(9));
        assert.deepEqual(rows.acted, []);

        yield* TestClock.adjust(Duration.days(1));
        assert.deepEqual(rows.acted, [id]);
      }),
    ),
  );

  it.effect("whose timer was lost is published again once overdue past the grace, not before", () =>
    withRows((rows) =>
      Effect.gen(function* () {
        const now = yield* Clock.currentTimeMillis;
        rows.deadlines.set("lost", now - Duration.toMillis(Duration.minutes(3)));
        rows.deadlines.set("fresh", now - Duration.toMillis(Duration.minutes(1)));

        const caught = yield* republishOverdueDueChecks(
          now,
          Duration.toMillis(Duration.minutes(2)),
          10,
        );

        yield* TestClock.adjust(Duration.seconds(1));
        assert.equal(caught, 1);
        assert.deepEqual(rows.acted, ["lost"]);
      }),
    ),
  );

  it.effect("delivered but left overdue is delivered again by the next catch-up", () =>
    withRows((rows) =>
      Effect.gen(function* () {
        const id = yield* armedAfter(rows, Duration.minutes(1));
        rows.missed.add(id);

        yield* TestClock.adjust(Duration.minutes(1));
        rows.missed.delete(id);
        yield* TestClock.adjust(Duration.minutes(3));

        const caught = yield* republishOverdueDueChecks(
          yield* Clock.currentTimeMillis,
          Duration.toMillis(Duration.minutes(2)),
          10,
        );

        yield* TestClock.adjust(Duration.seconds(1));
        assert.equal(caught, 1);
        assert.deepEqual(rows.acted, [id]);
      }),
    ),
  );

  it.effect("whose query names a dropped column runs once, then waits for the catch-up", () =>
    withRows((rows) =>
      Effect.gen(function* () {
        const live = handlerOver(rows);
        let runs = 0;

        const ran = yield* Queue.unbounded<void>();

        const stale: DueCheckHandler = {
          ...live,
          handle: () => {
            runs += 1;

            return Database.use((db) => db.execute(sql`select dropped_column from agent`)).pipe(
              Effect.as(DUE_CHECK_ACTED),
              Effect.ensuring(Queue.offer(ran, undefined)),
            );
          },
        };

        const id = yield* Effect.gen(function* () {
          const armed = yield* armedAfter(rows, Duration.minutes(1));
          yield* TestClock.adjust(Duration.minutes(1));
          yield* Queue.take(ran);

          for (let minute = 0; minute < 5; minute += 1) {
            yield* TestClock.adjust(Duration.minutes(1));
          }

          return armed;
        }).pipe(Effect.provideService(DueCheckRegistry, { [TEST_KIND]: stale }));

        assert.equal(runs, 1);

        const caught = yield* republishOverdueDueChecks(
          yield* Clock.currentTimeMillis,
          Duration.toMillis(Duration.minutes(2)),
          10,
        );

        yield* TestClock.adjust(Duration.seconds(1));
        assert.equal(caught, 1);
        assert.deepEqual(rows.acted, [id]);
      }),
    ),
  );

  it.effect("that fails for any other reason is delivered again a minute later", () =>
    withRows((rows) =>
      Effect.gen(function* () {
        const live = handlerOver(rows);
        let runs = 0;

        yield* Effect.gen(function* () {
          const id = yield* armedAfter(rows, Duration.minutes(1));
          yield* TestClock.adjust(Duration.minutes(1));
          assert.deepEqual(rows.acted, []);

          yield* TestClock.adjust(Duration.minutes(1));
          assert.deepEqual(rows.acted, [id]);
        }).pipe(
          Effect.provideService(DueCheckRegistry, {
            [TEST_KIND]: {
              ...live,
              handle: (id, dueAt) => {
                runs += 1;

                return runs === 1 ? Effect.fail("unreachable") : live.handle(id, dueAt);
              },
            },
          }),
        );
      }),
    ),
  );

  it.effect("that keeps failing waits twice as long each time, up to fifteen minutes", () =>
    withRows((rows) =>
      Effect.gen(function* () {
        const ranAt: number[] = [];
        const start = yield* Clock.currentTimeMillis;

        yield* Effect.gen(function* () {
          yield* armedAfter(rows, Duration.zero);

          for (let minute = 0; minute <= 60; minute += 1) {
            yield* TestClock.adjust(Duration.minutes(minute === 0 ? 0 : 1));
          }
        }).pipe(
          Effect.provideService(DueCheckRegistry, {
            [TEST_KIND]: {
              ...handlerOver(rows),
              handle: () =>
                Effect.flatMap(Clock.currentTimeMillis, (now) => {
                  ranAt.push(Duration.toMinutes(Duration.millis(now - start)));

                  return Effect.fail("unreachable");
                }),
            },
          }),
        );

        assert.deepEqual(ranAt, [0, 1, 3, 7, 15, 30, 45]);
      }),
    ),
  );

  it.effect("still overdue is queued under one key by every catch-up of the same hour", () =>
    withRows((rows) =>
      Effect.gen(function* () {
        const keys: string[] = [];
        rows.deadlines.set("stuck", 0);

        const queue = dueChecksQueuedWith(async (_topic, _message, { idempotencyKey }) => {
          keys.push(idempotencyKey);

          return { messageId: null };
        });

        yield* Effect.forEach([10, 20, 30, 40, 50, 60], (minute) =>
          republishOverdueDueChecks(Duration.toMillis(Duration.minutes(minute)), 0, 10),
        ).pipe(Effect.provide(queue));

        assert.equal(keys.length, 6);
        assert.equal(new Set(keys.slice(0, 5)).size, 1);
        assert.notEqual(keys[5], keys[0]);
      }),
    ),
  );

  it.effect("is queued under a key of its own that the queue takes, however long its id", () =>
    withRows(() =>
      Effect.gen(function* () {
        const keys: string[] = [];

        const pull = {
          userId: "u".repeat(32),
          agentId: randomUUID(),
          repository: `${"o".repeat(39)}/${"r".repeat(100)}`,
          number: 1_000_000,
          branch: "b".repeat(244),
          headSha: "a".repeat(40),
        };

        const queue = dueChecksQueuedWith(async (_topic, _message, { idempotencyKey }) => {
          keys.push(idempotencyKey);

          return { messageId: null };
        });

        yield* Effect.gen(function* () {
          yield* unqueuedPullRequestRecheckArmed(pull, 0);
          yield* unqueuedPullRequestRecheckArmed(pull, 0);
          yield* unqueuedPullRequestRecheckArmed({ ...pull, headSha: "c".repeat(40) }, 0);
        }).pipe(Effect.provide(Layer.provideMerge(dueCheckListener, queue)));

        const [first, again, moved] = keys;
        assert.equal(keys.length, 3);
        assert.ok(keys.every((key) => key.length <= QUEUE_KEY_LIMIT));
        assert.equal(again, first);
        assert.notEqual(moved, first);
      }),
    ),
  );

  it.effect("the queue refuses is logged by the name of its error, without what it said", () =>
    withRows((rows) =>
      Effect.gen(function* () {
        const logged: unknown[] = [];

        const queue = dueChecksQueuedWith(async () => {
          throw new BadRequestError("refused key");
        });

        yield* armedAfter(rows, Duration.minutes(1)).pipe(
          Effect.provide(
            Layer.merge(queue, Logger.layer([Logger.make(({ message }) => logged.push(message))])),
          ),
        );

        assert.deepEqual(logged.flat(), ["a due check was not armed: BadRequestError"]);
      }),
    ),
  );
});
