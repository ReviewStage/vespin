import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { BOOT_BOUNDS, BOOT_FAILURE, BOOT_PHASE } from "@repo/features/agent-boot";
import { QUEUE_PAUSE } from "@repo/features/agent-queue-wire";
import { DateTime, Effect, Option } from "effect";
import { TestClock } from "effect/testing";
import { Database } from "../../core/query.js";
import { user } from "../../schemas/auth.js";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "../../storage-vocabulary.js";
import { getTestDB, startTask } from "../../testing/index.js";
import {
  agentBootBuilding,
  agentBootBuilt,
  agentBootHandedOff,
  agentBootOf,
  agentBootRunnerUp,
  beginAgentBoot,
  endAgentBoot,
  failAgentBoot,
  lapsedAgentBoots,
  pauseQueueForStop,
  rebootAgent,
} from "../agent-boot-store.js";
import {
  agentQueueNow,
  claimQueueHead,
  holdQueuedMessage,
  pauseAgentQueue,
  queueWhileBooting,
} from "../agent-queue-store.js";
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

  it.effect("goes straight to ready where its runner comes up with nothing queued", () =>
    Effect.gen(function* () {
      const { agentId } = yield* openAccount;
      yield* beginAgentBoot(agentId, AT, undefined);

      const up = yield* agentBootRunnerUp(agentId, past(1_000), 1);

      assert.deepEqual(
        Option.map(up, (boot) => boot.phase),
        Option.some(BOOT_PHASE.READY),
      );
    }),
  );

  it.effect(
    "settles ready, its first message kept under the Stop's pause, where a Stop came while it booted or handed off, and never lapses into a failure",
    () =>
      Effect.gen(function* () {
        const booting = yield* openAccount;
        const handingOff = yield* openAccount;
        yield* beginAgentBoot(booting.agentId, AT, firstLine(booting.userId));
        yield* beginAgentBoot(handingOff.agentId, AT, firstLine(handingOff.userId));
        // One stopped while its machine boots, which comes up after; the other once it came up, before its first message went.
        yield* pauseQueueForStop(booting.agentId, past(1_000));
        yield* agentBootRunnerUp(booting.agentId, past(2_000), 1);
        yield* agentBootRunnerUp(handingOff.agentId, past(1_000), 1);
        yield* pauseQueueForStop(handingOff.agentId, past(2_000));

        const lapsed = yield* lapsedAgentBoots(past(2 * BOOT_BOUNDS.DEADLINE_MS), 100);

        for (const { agentId } of [booting, handingOff]) {
          const queue = yield* agentQueueNow(agentId);

          assert.deepEqual(
            Option.map(yield* agentBootOf(agentId), (boot) => boot.phase),
            Option.some(BOOT_PHASE.READY),
          );
          assert.equal(queue.paused?.because, QUEUE_PAUSE.STOPPED);
          assert.deepEqual(
            queue.messages.map((message) => message.text),
            ["Invite by link."],
          );
          assert.ok(!lapsed.some((boot) => boot.agentId === agentId));
        }
      }),
  );

  it.effect(
    "stands handing off where a Stop came once its first message was claimed to send, since the send still goes",
    () =>
      Effect.gen(function* () {
        const { userId, agentId } = yield* openAccount;
        yield* beginAgentBoot(agentId, AT, firstLine(userId));
        yield* agentBootRunnerUp(agentId, past(1_000), 1);
        yield* claimQueueHead(agentId);

        // Note that the Stop lands at the instant the claim was taken, which the test clock holds.
        yield* pauseQueueForStop(agentId, yield* DateTime.nowAsDate);

        assert.deepEqual(
          Option.map(yield* agentBootOf(agentId), (boot) => boot.phase),
          Option.some(BOOT_PHASE.HANDING_OFF),
        );
      }),
  );

  it.effect(
    "fails with its queue paused and its messages kept, and boots again with only its own pause lifted",
    () =>
      Effect.gen(function* () {
        const { userId, agentId } = yield* openAccount;
        yield* beginAgentBoot(agentId, AT, firstLine(userId));

        const failed = yield* failAgentBoot(agentId, BOOT_FAILURE.CHECKOUT_FAILED, past(1_000));
        const pausedBy = (yield* agentQueueNow(agentId)).paused?.because;
        const failedAgain = yield* failAgentBoot(agentId, BOOT_FAILURE.NO_RESPONSE, past(2_000));
        const rebooted = yield* rebootAgent(agentId, past(3_000));
        const afterReboot = yield* agentQueueNow(agentId);

        assert.equal(failed, true);
        assert.equal(pausedBy, QUEUE_PAUSE.BOOT_FAILED);
        assert.equal(failedAgain, false, "a failed boot fails no second time");
        assert.deepEqual(
          Option.map(rebooted, (boot) => [boot.phase, boot.attempt, boot.failure]),
          Option.some([BOOT_PHASE.STARTING, 2, undefined]),
        );
        assert.equal(afterReboot.paused, undefined);
        assert.deepEqual(
          afterReboot.messages.map((message) => message.text),
          ["Invite by link."],
        );

        // A Stop's pause is no boot's, so a Retry leaves it standing.
        yield* pauseAgentQueue(agentId, QUEUE_PAUSE.STOPPED);
        yield* failAgentBoot(agentId, BOOT_FAILURE.NO_RESPONSE, past(4_000));
        yield* rebootAgent(agentId, past(5_000));
        const stillPaused = (yield* agentQueueNow(agentId)).paused?.because;
        assert.equal(stillPaused, QUEUE_PAUSE.STOPPED);
      }),
  );

  it.effect("pauses its queue once a line is held after it failed with nothing queued", () =>
    Effect.gen(function* () {
      const { userId, agentId } = yield* openAccount;
      yield* beginAgentBoot(agentId, AT, undefined);
      yield* failAgentBoot(agentId, BOOT_FAILURE.MACHINE_UNAVAILABLE, past(1_000));

      yield* queueWhileBooting(agentId, userId, firstLine(userId));

      assert.equal((yield* agentQueueNow(agentId)).paused?.because, QUEUE_PAUSE.BOOT_FAILED);
    }),
  );

  it.effect("moves nothing for a runner up under an attempt Retry has since replaced", () =>
    Effect.gen(function* () {
      const { userId, agentId } = yield* openAccount;
      yield* beginAgentBoot(agentId, AT, firstLine(userId));
      yield* failAgentBoot(agentId, BOOT_FAILURE.NO_RESPONSE, past(1_000), 1);
      yield* rebootAgent(agentId, past(2_000));

      const staleUp = yield* agentBootRunnerUp(agentId, past(3_000), 1);
      const staleFailed = yield* failAgentBoot(agentId, BOOT_FAILURE.NO_RESPONSE, past(3_000), 1);

      assert.ok(Option.isNone(staleUp), "the first attempt's machine moves the second's not");
      assert.equal(staleFailed, false, "nor does its failure");
      assert.deepEqual(
        Option.map(yield* agentBootOf(agentId), (boot) => [boot.phase, boot.attempt]),
        Option.some([BOOT_PHASE.STARTING, 2]),
      );
      assert.ok(Option.isNone(yield* claimQueueHead(agentId)), "its first message stays held");
    }),
  );

  it.effect(
    "is read past its deadline while under way or handing off, and never once failed or ready, while an edit holds its first message, or within a deadline of the edit's end",
    () =>
      Effect.gen(function* () {
        const starting = yield* openAccount;
        const handingOff = yield* openAccount;
        const editing = yield* openAccount;
        const released = yield* openAccount;
        const failed = yield* openAccount;
        const ready = yield* openAccount;
        yield* beginAgentBoot(starting.agentId, AT, undefined);
        yield* beginAgentBoot(failed.agentId, AT, undefined);
        yield* beginAgentBoot(ready.agentId, AT, undefined);
        // A hand-off whose queue read failed stands handing off, with its first message still queued.
        yield* beginAgentBoot(handingOff.agentId, AT, firstLine(handingOff.userId));
        yield* failAgentBoot(failed.agentId, BOOT_FAILURE.MACHINE_UNAVAILABLE, AT);
        yield* agentBootRunnerUp(ready.agentId, AT, 1);
        yield* agentBootRunnerUp(handingOff.agentId, AT, 1);
        // A hand-off stopped at a first message its member is editing waits on them, past any deadline.
        const edited = firstLine(editing.userId);
        yield* beginAgentBoot(editing.agentId, AT, edited);
        yield* holdQueuedMessage(editing.userId, editing.agentId, edited.id, true);
        yield* agentBootRunnerUp(editing.agentId, AT, 1);
        // An edit let go only once the deadline passed is under way again, not lapsed, until a deadline after it.
        const releasedLine = firstLine(released.userId);
        yield* beginAgentBoot(released.agentId, AT, releasedLine);
        yield* holdQueuedMessage(released.userId, released.agentId, releasedLine.id, true);
        yield* agentBootRunnerUp(released.agentId, AT, 1);
        yield* TestClock.setTime(past(BOOT_BOUNDS.DEADLINE_MS).getTime());
        yield* holdQueuedMessage(released.userId, released.agentId, releasedLine.id, false);

        const before = yield* lapsedAgentBoots(past(BOOT_BOUNDS.DEADLINE_MS - 1), 100);
        const after = yield* lapsedAgentBoots(past(BOOT_BOUNDS.DEADLINE_MS), 100);
        const longAfter = yield* lapsedAgentBoots(past(2 * BOOT_BOUNDS.DEADLINE_MS), 100);

        const mine = (boots: readonly { readonly agentId: string }[]) =>
          boots.flatMap(({ agentId }) =>
            [
              starting.agentId,
              handingOff.agentId,
              editing.agentId,
              released.agentId,
              failed.agentId,
              ready.agentId,
            ].includes(agentId)
              ? [agentId]
              : [],
          );

        assert.deepEqual(mine(before), []);
        assert.deepEqual(mine(after).toSorted(), [starting.agentId, handingOff.agentId].toSorted());
        assert.ok(
          mine(longAfter).includes(released.agentId),
          "a hand-off that never went lapses a deadline after its edit's end",
        );
        // The sweep fails the stuck hand-off as it fails a boot that never came up, so Retry can boot it again.
        assert.equal(
          yield* failAgentBoot(
            handingOff.agentId,
            BOOT_FAILURE.NO_RESPONSE,
            past(BOOT_BOUNDS.DEADLINE_MS),
            1,
          ),
          true,
        );
      }),
  );

  it.effect(
    "waits on its workspace's drive under the building deadline, then starts under a fresh one",
    () =>
      Effect.gen(function* () {
        const lapsed = yield* openAccount;
        const built = yield* openAccount;
        yield* beginAgentBoot(lapsed.agentId, AT, undefined);
        yield* beginAgentBoot(built.agentId, AT, undefined);
        yield* agentBootBuilding(lapsed.agentId, AT);
        yield* agentBootBuilding(built.agentId, AT);

        const lapsedAt = (now: Date) =>
          Effect.map(lapsedAgentBoots(now, 100), (boots) =>
            boots.some(({ agentId }) => agentId === lapsed.agentId),
          );

        // A build runs past under way's ten minutes; only its function dying lets it reach fifteen.
        assert.equal(yield* lapsedAt(past(10 * 60 * 1000)), false);
        assert.equal(yield* lapsedAt(past(15 * 60 * 1000)), true);
        assert.equal(
          yield* failAgentBoot(lapsed.agentId, BOOT_FAILURE.NO_RESPONSE, past(15 * 60 * 1000)),
          true,
        );

        const started = yield* agentBootBuilt(built.agentId, past(60_000));

        assert.deepEqual(
          Option.map(started, (boot) => [boot.phase, boot.phaseAt.getTime(), boot.deadlineAt]),
          Option.some([BOOT_PHASE.STARTING, AT.getTime(), past(60_000 + 10 * 60 * 1000)]),
        );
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
