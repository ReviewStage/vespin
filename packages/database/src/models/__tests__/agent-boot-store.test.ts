import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import { Effect, Option } from "effect";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "../../storage-vocabulary.js";
import { getTestDB, startTask } from "../../testing/index.js";
import {
  agentBootHandedOff,
  agentBootOf,
  agentBootRunnerUp,
  beginAgentBoot,
  endAgentBoot,
} from "../agent-boot-store.js";
import { agentQueueNow, claimQueueHead, queueWhileBooting } from "../agent-queue-store.js";
import { createAgent } from "../agent-store.js";

/**
 * An agent's first launch over a real dialect: begun with its first message
 * queued, moved through its phases, failed with its queue paused and its
 * messages kept, booted again with only its own pause lifted, read by the
 * minute sweep once past its deadline, and gone once its first message
 * went; and every line sent while it boots queued as it was sent, once
 * under its key, its head held until the machine is up. Synthetic accounts
 * and agents throughout.
 */

const AT = new Date(Date.UTC(2026, 10, 10, 12));

/** An instant `ms` past `AT`. */
const past = (ms: number) => new Date(AT.getTime() + ms);

/** An account holding one agent. */
const openAccount = Effect.gen(function* () {
  const db = yield* Database;
  const userId = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` });
  const task = yield* startTask(userId, { name: "Invitations" });

  const started = yield* createAgent(userId, {
    taskId: task.id,
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    descriptionSnapshot: "# Invitations\n",
    prompt: null,
    repository: null,
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
  });

  return { userId, agentId: Option.getOrThrow(started).agent.id };
});

/** A first message as a Start queues it. */
const firstLine = (userId: string) => ({
  userId,
  id: randomUUID(),
  sendKey: randomUUID(),
  text: "Invite by link.",
  line: { sender: { kind: MESSAGE_SENDER.MEMBER, userId } },
});

it.layer(getTestDB())("an agent's first launch", (it) => {
  it.effect(
    "boots with its first message queued and held, and hands off once its runner is up",
    () =>
      Effect.gen(function* () {
        const { userId, agentId } = yield* openAccount;
        yield* beginAgentBoot(agentId, AT, firstLine(userId));
        const heldWhileStarting = yield* claimQueueHead(agentId);
        const up = yield* agentBootRunnerUp(agentId, past(2_000), 1);
        const handedOn = yield* claimQueueHead(agentId);
        yield* agentBootHandedOff(agentId, past(3_000));
        const ready = yield* agentBootOf(agentId);
        yield* endAgentBoot(agentId);

        assert.ok(Option.isNone(heldWhileStarting), "nothing goes while the machine boots");
        assert.deepEqual(
          Option.map(up, (boot) => [boot.phase, boot.phaseAt.getTime()]),
          Option.some([BOOT_PHASE.HANDING_OFF, AT.getTime()]),
          "a hand-off still counts from when its attempt began",
        );
        assert.deepEqual(
          Option.map(handedOn, (message) => message.text),
          Option.some("Invite by link."),
        );
        assert.deepEqual(
          Option.map(ready, (boot) => boot.phase),
          Option.some(BOOT_PHASE.READY),
        );
        assert.ok(Option.isNone(yield* agentBootOf(agentId)), "gone once its turn settled");
      }),
  );

  it.effect(
    "queues every line sent while it boots as it was sent, once under its key, and none once it is over",
    () =>
      Effect.gen(function* () {
        const { userId, agentId } = yield* openAccount;

        const automation = {
          id: randomUUID(),
          sendKey: JSON.stringify({ run: "run-1" }),
          text: "Triage the inbox.",
          line: {
            sender: {
              kind: MESSAGE_SENDER.AUTOMATION,
              automationId: randomUUID(),
              name: "Nightly",
            },
            serverWords: "Triage the inbox.",
          },
        };

        const beforeBoot = yield* queueWhileBooting(agentId, userId, automation);
        yield* beginAgentBoot(agentId, AT, undefined);
        const queued = yield* queueWhileBooting(agentId, userId, automation);

        const repeated = yield* queueWhileBooting(agentId, userId, {
          ...automation,
          id: randomUUID(),
        });

        const read = yield* agentQueueNow(agentId);
        yield* agentBootRunnerUp(agentId, past(1_000), 1);
        yield* agentBootHandedOff(agentId, past(2_000));

        const afterBoot = yield* queueWhileBooting(agentId, userId, {
          ...automation,
          sendKey: randomUUID(),
        });

        assert.ok(Option.isNone(beforeBoot), "no boot holds a line before it begins");
        assert.ok(Option.isSome(queued) && Option.isSome(repeated));
        assert.deepEqual(
          read.messages.map((message) => [message.text, message.sendKey, message.line]),
          [["Triage the inbox.", automation.sendKey, automation.line]],
        );
        assert.ok(Option.isNone(afterBoot), "a boot that handed off holds nothing");
      }),
  );
});
