import assert from "node:assert/strict";
import { NodeFileSystem, NodePath } from "@effect/platform-node";
import { it } from "@effect/vitest";
import { temporaryDirectoryScoped } from "@repo/runtime/testing";
import { Duration, Effect, Layer } from "effect";
import { TestClock } from "effect/testing";
import { openLocalDatabase } from "./local-database.js";
import { localOutbox, localRefused } from "./local-queues.js";
import { nodeSqliteDriverLayer } from "./node/index.js";

const ACCOUNT = "account-1";

const platform = Layer.mergeAll(NodeFileSystem.layer, NodePath.layer, nodeSqliteDriverLayer);

const RENAME = {
  name: "renameTask",
  key: "k1",
  input: { taskId: "t1", name: "First" },
  laidAt: 1_000,
};

const PIN = { name: "pinTask", key: "k2", input: { taskId: "t2", pinned: true }, laidAt: 2_000 };
const MOVE = { name: "moveTask", key: "k3", input: { taskId: "t3", status: "done" }, laidAt: 0 };
const RENAMED = { ...RENAME, input: { taskId: "t1", name: "First, then second" } };

it.effect("reads the waiting writes back oldest first after a reopen, less those removed", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();

    yield* Effect.scoped(
      Effect.gen(function* () {
        const outbox = localOutbox(yield* openLocalDatabase(root, ACCOUNT));

        yield* outbox.added(RENAME);
        yield* outbox.added(PIN);
        yield* outbox.added(MOVE);
        yield* outbox.removed(PIN);
      }),
    );

    const waiting = yield* Effect.scoped(
      Effect.flatMap(
        openLocalDatabase(root, ACCOUNT),
        (database) => localOutbox(database).restored,
      ),
    );

    assert.deepEqual(waiting, [RENAME, MOVE]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect(
  "reads each waiting write back with when it was laid, however old or rewritten since, and one kept before that was stored as laid at the reopen",
  () =>
    Effect.gen(function* () {
      const root = yield* temporaryDirectoryScoped();

      const open = Effect.map(openLocalDatabase(root, ACCOUNT), (database) => ({
        database,
        outbox: localOutbox(database),
      }));

      yield* Effect.scoped(
        Effect.gen(function* () {
          const { database, outbox } = yield* open;

          yield* outbox.added(RENAME);
          database
            .prepare("INSERT INTO outbox (name, idempotency_key, input) VALUES (?, ?, ?)")
            .run(MOVE.name, MOVE.key, JSON.stringify(MOVE.input));
        }),
      );

      yield* TestClock.adjust(Duration.days(30));
      yield* Effect.scoped(
        Effect.flatMap(open, ({ outbox }) =>
          Effect.andThen(outbox.added(PIN), outbox.replaced(RENAMED)),
        ),
      );
      const waiting = yield* Effect.scoped(Effect.flatMap(open, ({ outbox }) => outbox.restored));

      assert.deepEqual(waiting, [
        RENAMED,
        { ...MOVE, laidAt: Duration.toMillis(Duration.days(30)) },
        PIN,
      ]);
    }).pipe(Effect.scoped, Effect.provide(platform)),
);

it.effect("reads the refused messages back in order after a reopen, less those let go", () =>
  Effect.gen(function* () {
    const root = yield* temporaryDirectoryScoped();
    const first = { agentId: "a1", id: "m1", text: "First" };
    const second = { agentId: "a1", id: "m2", text: "Second" };
    const third = { agentId: "a2", id: "m3", text: "Third" };

    yield* Effect.scoped(
      Effect.gen(function* () {
        const refused = localRefused(yield* openLocalDatabase(root, ACCOUNT));

        yield* refused.keep([first, second]);
        yield* refused.keep([first, second, third]);
        yield* refused.keep([first, third]);
      }),
    );

    const kept = yield* Effect.scoped(
      Effect.flatMap(openLocalDatabase(root, ACCOUNT), (database) => localRefused(database).kept),
    );

    assert.deepEqual(kept, [first, third]);
  }).pipe(Effect.scoped, Effect.provide(platform)),
);
