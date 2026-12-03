/**
 * held-push-store.test.ts -- the sweep takes absent members' holds, each with its own member's last activity.
 */

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { getTestDB, openAccount, openAgentOnOwnTask, openWorkspace } from "../../testing/index.js";
import { holdTurnPush, takeAbsentHolds } from "../held-push-store.js";
import { stampPresence } from "../presence-store.js";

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

      const taken = yield* takeAbsentHolds(new Date(10 * 60_000), 10);

      assert.deepEqual(
        new Map(taken.map((hold) => [hold.userId, hold.lastActiveAt?.getTime() ?? null])),
        new Map([
          [first, 0],
          [second, 60_000],
          [unseen, null],
        ]),
      );
    }),
  );
});
