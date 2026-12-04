import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { stampPresence } from "@repo/database/models/presence-store";
import { registerPushDevice, setPushDeviceNotify } from "@repo/database/models/push-device-store";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import { PUSH_ENVIRONMENT, PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { DateTime, Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { dueCheckListener } from "../due-checks/due-checks.js";
import { recordingApnsSender } from "../testing/apns-fake.js";
import { pushSettledTurn } from "./inbox-pushes.js";

/**
 * A phone alert held while its member is at their desk, released by its own
 * timer: synthetic accounts, agents, and tokens; the test clock starts at the epoch.
 */

/** A member whose one phone takes alerts only while they are away. */
const memberAwayPhone = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* (yield* Database)
    .insert(user)
    .values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  const phone = {
    token: randomUUID().replaceAll("-", "").repeat(2),
    environment: PUSH_ENVIRONMENT.SANDBOX,
  };

  yield* registerPushDevice(userId, { ...phone, bundleId: "dev.vespin.ios" });
  yield* setPushDeviceNotify(userId, phone, PUSH_NOTIFY.AWAY);

  return userId;
});

/** An agent of the member's whose turn just failed, as the settled-turn push hears it. */
const failedTurnOf = (userId: string) =>
  Effect.gen(function* () {
    const task = yield* startTask(userId, { name: "Relay" });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/relay",
      descriptionSnapshot: "# Relay\n",
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    });

    assert.ok(Option.isSome(started));
    const { conversationId } = started.value.agent;
    const now = yield* DateTime.nowAsDate;

    const [turn] = yield* (yield* Database)
      .insert(turns)
      .values({
        userId,
        conversationId,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.FAILED,
        queuedAt: now,
        startedAt: now,
        settledAt: now,
      })
      .returning({ id: turns.id });

    assert.ok(turn);

    return {
      userId,
      conversationId,
      turnId: turn.id,
      status: TURN_STATUS.FAILED,
      failure: null,
      ranMs: 0,
    };
  });

it.layer(getTestDB())("a held phone alert", (it) => {
  it.effect("is re-armed while its member stays active and released once they are away", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const userId = yield* memberAwayPhone;
      yield* stampPresence(userId);
      yield* pushSettledTurn(yield* failedTurnOf(userId));
      assert.equal(sender.sent.length, 0);

      yield* TestClock.adjust(Duration.minutes(1));
      yield* stampPresence(userId);

      yield* TestClock.adjust(Duration.minutes(1));
      assert.equal(sender.sent.length, 0);

      yield* TestClock.adjust(Duration.minutes(1));
      assert.equal(sender.sent.length, 1);
    }).pipe(
      Effect.provide(dueCheckListener),
      Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
    );
  });
});
