import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import { stampPresence } from "@repo/database/models/presence-store";
import { registerPushDevice, setPushDeviceNotify } from "@repo/database/models/push-device-store";
import {
  type SettledAgentTurn,
  SettledTurnListener,
  storeWriter,
} from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { getTestDB, startTask } from "@repo/database/testing";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
} from "@repo/features/inbox-wire";
import { PUSH_ENVIRONMENT, PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { TURN_FAILURE } from "@repo/features/turn-run";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { DateTime, Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { dueCheckListener } from "../due-checks/due-checks.js";
import { recordingApnsSender } from "../testing/apns-fake.js";
import { pushSettledTurn, pushThreadPost } from "./inbox-pushes.js";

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

const agentConversationOf = (userId: string) =>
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

    return started.value.agent.conversationId;
  });

const failedTurnOf = (userId: string) =>
  Effect.gen(function* () {
    const conversationId = yield* agentConversationOf(userId);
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

const refusedTurnsOf = (userId: string) =>
  Effect.gen(function* () {
    const conversationId = yield* agentConversationOf(userId);
    const writer = yield* storeWriter({ tools: {} });
    const heard: SettledAgentTurn[] = [];

    yield* (yield* Database)
      .update(turns)
      .set({ status: TURN_STATUS.SETTLED, settledAt: yield* DateTime.nowAsDate })
      .where(eq(turns.conversationId, conversationId));

    yield* writer
      .writeAwaitingLine(
        { userId, conversationId },
        {
          text: "Ship it.",
          clientKey: randomUUID(),
          sender: { kind: MESSAGE_SENDER.MEMBER, userId },
        },
        Effect.succeed({
          refused: {
            failure: TURN_FAILURE.MODEL,
            failureDetail: "Not run: the plan is signed out.",
          },
        }),
      )
      .pipe(
        Effect.provideService(SettledTurnListener, {
          heard: (turn) => Effect.sync(() => heard.push(turn)),
        }),
      );

    return heard;
  });

it.layer(getTestDB())("a failed turn's phone alert", (it) => {
  it.effect("goes out for a failed turn, and never for a message refused at its hand-over", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const userId = yield* memberAwayPhone;
      yield* pushSettledTurn(yield* failedTurnOf(userId));
      const refused = yield* refusedTurnsOf(userId);
      yield* Effect.forEach(refused, pushSettledTurn, { discard: true });

      assert.deepEqual(
        [sender.sent.length, refused.map((turn) => turn.status)],
        [1, [TURN_STATUS.FAILED]],
      );
    }).pipe(
      Effect.provide(dueCheckListener),
      Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
    );
  });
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

it.layer(getTestDB())("a thread's phone alert", (it) => {
  it.effect("names the workspace the thread stands in", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const userId = yield* memberAwayPhone;
      const workspaceId = randomUUID();

      yield* pushThreadPost({
        item: {
          id: randomUUID(),
          agentId: randomUUID(),
          key: "deploy",
          revision: 1,
          version: INBOX_WIRE_VERSION,
          title: "Which account?",
          needsReply: false,
          status: INBOX_STATUS.OPEN,
          waitsOn: { userId, name: "Test User" },
          thread: [
            {
              id: randomUUID(),
              author: INBOX_MESSAGE_AUTHOR.AGENT,
              text: "Which account?",
              createdAt: 1,
              ask: {
                type: INBOX_ASK.DECIDE,
                options: [{ label: "Operating" }, { label: "Payroll" }],
                status: INBOX_ASK_STATUS.OPEN,
              },
            },
          ],
          postedAt: 1,
          updatedAt: 1,
        },
        asked: true,
        taskId: randomUUID(),
        workspaceId,
      });

      assert.deepEqual(
        sender.sent.map((sent) => sent.payload["workspaceId"]),
        [workspaceId],
      );
    }).pipe(
      Effect.provide(dueCheckListener),
      Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
    );
  });
});
