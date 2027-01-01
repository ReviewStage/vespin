import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Array as Arr, Clock, Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import { Redis } from "../../core/redis.js";
import { memberDb } from "../../core/scoped-db.js";
import { getTestDB, openAccount } from "../../testing/index.js";
import {
  forgetHeldPushes,
  HELD_PUSH_KEPT,
  holdPush,
  readOverdueHolders,
  takeAbsentHoldsOf,
} from "../held-push-store.js";
import { stampPresence } from "../presence-store.js";

const WINDOW_MS = Duration.toMillis(Duration.minutes(2));

const turnSubject = () => ({ agentId: randomUUID(), turnId: randomUUID() });

const heldFor = (stamp: boolean) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;

    if (stamp) yield* stampPresence(userId);
    yield* holdPush(yield* memberDb(userId), turnSubject());

    return userId;
  });

const takenOf = (userId: string, activeSince: number) =>
  Effect.flatMap(memberDb(userId), (db) => takeAbsentHoldsOf(db, new Date(activeSince)));

const overdueOf = (userIds: readonly string[], dueBefore: number) =>
  Effect.map(readOverdueHolders(new Date(dueBefore), WINDOW_MS, 100), (holders) =>
    holders
      .filter((holder) => userIds.includes(holder.userId))
      .map((holder) => [holder.userId, holder.dueAt.getTime()]),
  );

it.layer(getTestDB())("held pushes", (it) => {
  it.effect("wait out their own member's last activity, and an unseen member's do not wait", () =>
    Effect.gen(function* () {
      const start = yield* Clock.currentTimeMillis;
      const first = yield* heldFor(true);
      yield* TestClock.adjust("1 minute");
      const second = yield* heldFor(true);
      const unseen = yield* heldFor(false);

      assert.equal((yield* takenOf(first, start + 30_000)).length, 1);
      assert.equal((yield* takenOf(second, start + 30_000)).length, 0);
      assert.equal((yield* takenOf(unseen, start + 30_000)).length, 1);
      assert.equal((yield* takenOf(second, start + 60_000)).length, 1);
    }),
  );

  it.effect("are taken and forgotten by their own member, never another", () =>
    Effect.gen(function* () {
      const heldAt = yield* Clock.currentTimeMillis;
      const owner = yield* memberDb(yield* openAccount);
      const other = yield* memberDb(yield* openAccount);
      const mine = turnSubject();
      const theirs = { ...mine, turnId: randomUUID() };
      yield* holdPush(owner, mine);
      yield* holdPush(other, theirs);

      yield* forgetHeldPushes(other);
      assert.deepEqual(yield* takenOf(other.userId, 1), []);
      yield* holdPush(other, theirs);

      assert.deepEqual(yield* takenOf(owner.userId, 1), [{ subject: mine, heldAt }]);
      assert.deepEqual(yield* takenOf(other.userId, 1), [{ subject: theirs, heldAt }]);
      assert.deepEqual(yield* overdueOf([owner.userId, other.userId], heldAt + 1), []);
    }),
  );

  it.effect("keep one for each thread, reminder, and agent, whose latest turn stands", () =>
    Effect.gen(function* () {
      const heldAt = yield* Clock.currentTimeMillis;
      const db = yield* memberDb(yield* openAccount);
      const itemId = randomUUID();
      const laterItemId = randomUUID();
      const turn = turnSubject();
      const later = { ...turn, turnId: randomUUID() };

      for (const subject of [{ itemId }, { laterItemId }, turn]) yield* holdPush(db, subject);
      yield* TestClock.adjust("1 second");

      for (const subject of [{ itemId }, later]) yield* holdPush(db, subject);

      const taken = yield* takenOf(db.userId, 1);

      assert.equal(taken.length, 3);
      assert.deepEqual(
        new Set(taken.map((hold) => JSON.stringify(hold))),
        new Set(
          [
            { subject: { itemId }, heldAt: heldAt + 1000 },
            { subject: { laterItemId }, heldAt },
            { subject: later, heldAt: heldAt + 1000 },
          ].map((hold) => JSON.stringify(hold)),
        ),
      );
    }),
  );

  it.effect("are taken once when two take them together", () =>
    Effect.gen(function* () {
      const userId = yield* heldFor(false);

      const taken = yield* Effect.all([takenOf(userId, 1), takenOf(userId, 1)], {
        concurrency: "unbounded",
      });

      assert.equal(taken.flat().length, 1);
    }),
  );

  it.effect("are overdue once their member's absence passed the window and the grace", () =>
    Effect.gen(function* () {
      const activeAt = yield* Clock.currentTimeMillis;
      const owner = yield* heldFor(true);
      const dueAt = activeAt + WINDOW_MS;

      assert.deepEqual(yield* overdueOf([owner], dueAt), []);
      assert.deepEqual(yield* overdueOf([owner], dueAt + 1), [[owner, dueAt]]);
      yield* takenOf(owner, dueAt);
      assert.deepEqual(yield* overdueOf([owner], dueAt + 1), []);
    }),
  );

  it.effect("are read a page at a time, past present members to the overdue ones behind them", () =>
    Effect.gen(function* () {
      const redis = yield* Redis;
      yield* redis.use((client) => client.del("held-push-holders"));
      const present: string[] = [];

      for (let nth = 0; nth < 3; nth += 1) present.push(yield* heldFor(false));
      yield* TestClock.adjust("1 second");
      const overdue = [yield* heldFor(false), yield* heldFor(false), yield* heldFor(false)];
      yield* TestClock.adjust("1 minute");

      for (const userId of present) yield* stampPresence(userId);
      const replies: number[] = [];

      const read = yield* readOverdueHolders(
        new Date(yield* Clock.currentTimeMillis),
        WINDOW_MS,
        2,
      ).pipe(
        Effect.provideService(Redis, {
          ...redis,
          use: (call) =>
            Effect.tap(redis.use(call), (reply) =>
              Effect.sync(() => replies.push(Arr.isArray(reply) ? reply.length / 2 : 0)),
            ),
        }),
      );

      assert.equal(read.length, 2);
      assert.ok(read.every(({ userId }) => overdue.includes(userId)));
      assert.deepEqual(
        Arr.chunksOf(replies, 2).map(([holders, presences]) => ({ holders, presences })),
        Array.from({ length: 3 }, () => ({ holders: 2, presences: 2 })),
      );
    }),
  );

  it.effect("are kept for a day and no longer", () =>
    Effect.gen(function* () {
      const { use } = yield* Redis;
      const keptMs = Duration.toMillis(HELD_PUSH_KEPT);
      const heldAt = yield* Clock.currentTimeMillis;
      const userId = yield* openAccount;
      const itemId = randomUUID();
      yield* holdPush(yield* memberDb(userId), { itemId });

      const [expiresIn = 0] = yield* use((client) =>
        client.hpttl(`held-push:${userId}`, `item:${itemId}`),
      );

      assert.ok(expiresIn > 0 && expiresIn <= keptMs);

      yield* TestClock.adjust(Duration.millis(keptMs - 1));
      assert.deepEqual(yield* overdueOf([userId], heldAt + keptMs), [[userId, heldAt]]);
      yield* TestClock.adjust(Duration.millis(1));
      assert.deepEqual(yield* overdueOf([userId], heldAt + keptMs), []);

      yield* heldFor(false);
      assert.equal(yield* use((client) => client.zscore("held-push-holders", userId)), null);
    }),
  );
});
