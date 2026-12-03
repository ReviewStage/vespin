import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import {
  LIVE_ACTIVITY_TOKEN,
  registerLiveActivityToken,
} from "@repo/database/models/live-activity-store";
import { registerPushDevice } from "@repo/database/models/push-device-store";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import { PUSH_ENVIRONMENT } from "@repo/features/push-device-wire";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { eq } from "drizzle-orm";
import { DateTime, Effect, Option } from "effect";
import { recordingApnsSender } from "../testing/apns-fake.js";
import { LIVE_ACTIVITY_CAUSE, refreshLiveActivity } from "./live-activities.js";

/**
 * A member's Live Activity, over a real store and the recording APNs sender:
 * one member's refresh never pushes another's phone. Synthetic accounts,
 * agents, and tokens throughout; the test clock starts at the epoch.
 */

const BUNDLE_ID = "dev.vespin.ios";

const openUser = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* (yield* Database)
    .insert(user)
    .values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

/** A token as Apple spells one: 32 bytes in lower-case hex, synthetic. */
const token = () => randomUUID().replaceAll("-", "").repeat(2);

/** A phone of the member's that registered its push-to-start token; the tokens. */
const phoneOf = (userId: string) =>
  Effect.gen(function* () {
    const phone = { token: token(), environment: PUSH_ENVIRONMENT.SANDBOX };
    yield* registerPushDevice(userId, { ...phone, bundleId: BUNDLE_ID });
    const startToken = token();
    yield* registerLiveActivityToken(userId, phone, LIVE_ACTIVITY_TOKEN.START, startToken);

    return { phone, startToken };
  });

/** Where an agent stands toward a Manager: its task's Manager, and the agent that started it. */
interface ManagedPlace {
  readonly managerAgentId?: string;
  readonly startedByAgentId?: string;
}

/** An agent of the member's titled as given, with a turn running from now, under the Manager its place names; its id and a door to settle the turn. */
const runningAgent = (userId: string, title: string, place: ManagedPlace = {}) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const { managerAgentId, startedByAgentId } = place;

    const task = yield* managerAgentId === undefined
      ? startTask(userId, { name: title })
      : startTask(userId, { name: title, managerAgentId });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/relay",
      descriptionSnapshot: `# ${title}\n`,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      startedByAgentId,
    });

    assert.ok(Option.isSome(started));
    const { agent } = started.value;
    yield* db.update(agentTable).set({ title }).where(eq(agentTable.id, agent.id));
    const now = yield* DateTime.nowAsDate;

    const [turn] = yield* db
      .insert(turns)
      .values({
        userId,
        conversationId: agent.conversationId,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.RUNNING,
        queuedAt: now,
        startedAt: now,
      })
      .returning({ id: turns.id });

    assert.ok(turn);

    const settle = db
      .update(turns)
      .set({ status: TURN_STATUS.SETTLED, settledAt: yield* DateTime.nowAsDate })
      .where(eq(turns.id, turn.id));

    return { agentId: agent.id, startedAt: now.getTime(), settle };
  });

it.layer(getTestDB())("a member's live activity", (it) => {
  it.effect("one member's refresh never pushes another's phone", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const owner = yield* openUser;
      const other = yield* openUser;
      yield* phoneOf(owner);
      yield* runningAgent(other, "Their agent");

      yield* refreshLiveActivity(other, LIVE_ACTIVITY_CAUSE.ASKED);
      assert.deepEqual(sender.sent, []);
    }).pipe(Effect.provide(sender.layer));
  });
});
