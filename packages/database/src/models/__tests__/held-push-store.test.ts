/**
 * held-push-store.test.ts -- a member's held alerts: their timer takes only that member's, and the reconcile finds whose are overdue.
 */

import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Clock, Duration, Effect } from "effect";
import { TestClock } from "effect/testing";
import { getTestDB, openAccounts, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { holdTurnPush, readOverdueHolders, takeAbsentHoldsOf } from "../held-push-store.js";
import { stampPresence } from "../presence-store.js";

const WINDOW_MS = Duration.toMillis(Duration.minutes(2));

const heldFor = (userId: string) =>
  Effect.gen(function* () {
    const agentId = yield* openAgentOnOwnTask(userId, yield* openWorkspace(userId));
    yield* stampPresence(userId);
    yield* holdTurnPush(userId, agentId, `turn-${agentId}`);
  });

it.layer(getTestDB())("a member's held alerts", (it) => {
  it.effect("are taken by their own member's timer, never another's", () =>
    Effect.gen(function* () {
      const { owner, other } = yield* openAccounts;
      yield* heldFor(owner);
      yield* heldFor(other);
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
      const { owner } = yield* openAccounts;
      const activeAt = yield* Clock.currentTimeMillis;
      yield* heldFor(owner);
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
