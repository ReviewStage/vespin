import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Clock, Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { holdTurnPush, readOverdueHolders, takeAbsentHoldsOf } from "../held-push-store.js";
import { stampPresence } from "../presence-store.js";

const WINDOW_MS = Duration.toMillis(Duration.minutes(2));

const heldFor = (stamp: boolean) =>
  Effect.gen(function* () {
    const userId = yield* openAccount;
    const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));

    if (stamp) yield* stampPresence(userId);
    yield* holdTurnPush(userId, agentId, randomUUID());

    return userId;
  });

it.layer(getTestDB())("the held-push sweep's take", (it) => {
  it.effect("answers each hold with its own member's last activity", () =>
    Effect.gen(function* () {
      const first = yield* heldFor(true);
      yield* TestClock.adjust("1 minute");
      const second = yield* heldFor(true);
      const unseen = yield* heldFor(false);

      const lastActivityTaken = (userId: string) =>
        Effect.map(takeAbsentHoldsOf(userId, new Date(10 * 60_000), 10), (taken) =>
          taken.map((hold) => [hold.userId, hold.lastActiveAt?.getTime() ?? null]),
        );

      assert.deepEqual(yield* lastActivityTaken(first), [[first, 0]]);
      assert.deepEqual(yield* lastActivityTaken(second), [[second, 60_000]]);
      assert.deepEqual(yield* lastActivityTaken(unseen), [[unseen, null]]);
    }),
  );

  it.effect("are taken by their own member's timer, never another's", () =>
    Effect.gen(function* () {
      const owner = yield* heldFor(true);
      yield* heldFor(true);
      yield* TestClock.adjust(Duration.minutes(3));

      const taken = yield* takeAbsentHoldsOf(
        owner,
        new Date((yield* Clock.currentTimeMillis) - WINDOW_MS),
        10,
      );

      assert.deepEqual(
        taken.map((hold) => hold.userId),
        [owner],
      );
    }),
  );

  it.effect("are overdue once their member's absence passed the window and the grace", () =>
    Effect.gen(function* () {
      const activeAt = yield* Clock.currentTimeMillis;
      const owner = yield* heldFor(true);
      const dueAt = activeAt + WINDOW_MS;

      const overdueBy = (graceEnd: number) =>
        Effect.map(readOverdueHolders(new Date(graceEnd), WINDOW_MS, 100), (holders) =>
          holders
            .filter((holder) => holder.userId === owner)
            .map((holder) => holder.dueAt.getTime()),
        );

      assert.deepEqual(yield* overdueBy(dueAt), []);
      assert.deepEqual(yield* overdueBy(dueAt + 1), [dueAt]);
    }),
  );
});
