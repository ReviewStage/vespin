import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { LATER_SUBJECT } from "@repo/database/later-vocabulary";
import { createAgent, readAgentOfConversation } from "@repo/database/models/agent-store";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import {
  completeLaterItem,
  putLaterItem,
  removeLaterItem,
  uncompleteLaterItem,
} from "@repo/database/models/later-items";
import {
  MANAGER_CHAT_OUTCOME,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { stampPresence } from "@repo/database/models/presence-store";
import { registerPushDevice, setPushDeviceNotify } from "@repo/database/models/push-device-store";
import {
  type SettledAgentTurn,
  SettledTurnListener,
  storeWriter,
} from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { PUSH_KIND } from "@repo/features/inbox-push-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
} from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { PRESENCE } from "@repo/features/presence-wire";
import { PUSH_ENVIRONMENT, PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { TURN_FAILURE } from "@repo/features/turn-run";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, DateTime, Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  dueCheckMoved,
} from "../due-checks/due-check-handler.js";
import { dueCheckListener } from "../due-checks/due-checks.js";
import { recordingApnsSender } from "../testing/apns-fake.js";
import {
  heldPushDueCheck,
  laterReminderDueCheck,
  pushSettledTurn,
  pushThreadPost,
} from "./inbox-pushes.js";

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

const pushedFor = (turn: SettledAgentTurn) =>
  Effect.flatMap(readAgentOfConversation(turn.userId, turn.conversationId), (agent) =>
    pushSettledTurn(turn, agent),
  );

const REMINDED_AT = new Date("2026-12-07T12:00:00Z");
const IN_AN_HOUR = new Date("2026-12-07T13:00:00Z");
const IN_TWO_HOURS = new Date("2026-12-07T14:00:00Z");

const messageSubject = (messageId: string) => ({ kind: LATER_SUBJECT.MESSAGE, messageId });

const askOfNewItem = (userId: string, workspaceId: string, agentId: string) =>
  Effect.gen(function* () {
    const itemId = yield* openInboxItem(userId, workspaceId, null, agentId, true);

    const [ask] = yield* Database.use((db) =>
      db.select({ id: inboxMessage.id }).from(inboxMessage).where(eq(inboxMessage.itemId, itemId)),
    );

    return { itemId, messageId: ask?.id ?? assert.fail("the ask was not written") };
  });

const chatMessageOf = (userId: string, agentId: string) =>
  Effect.gen(function* () {
    const chatId = randomUUID();

    const written = yield* writeManagerChatMessage(userId, {
      agentId,
      id: chatId,
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorName: "Release manager",
      authorUserId: null,
      text: "Cut the **release** at noon.",
      attachments: [],
      inReplyTo: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      now: yield* DateTime.nowAsDate,
    });

    assert.equal(written.status, MANAGER_CHAT_OUTCOME.DONE);

    const [stored] = yield* Database.use((db) =>
      db.select({ id: inboxMessage.id }).from(inboxMessage).where(eq(inboxMessage.chatId, chatId)),
    );

    return { chatId, messageId: stored?.id ?? assert.fail("the chat message was not stored") };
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
      failureDetail: null,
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
      yield* pushedFor(yield* failedTurnOf(userId));
      const refused = yield* refusedTurnsOf(userId);
      yield* Effect.forEach(refused, pushedFor, { discard: true });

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
      yield* pushedFor(yield* failedTurnOf(userId));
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

  it.effect("sounds once when several are released together", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const userId = yield* memberAwayPhone;
      yield* stampPresence(userId);

      const turnIds: string[] = [];

      for (const _ of [1, 2, 3]) {
        const turn = yield* failedTurnOf(userId);
        yield* pushedFor(turn);
        turnIds.push(turn.turnId);
        yield* TestClock.adjust(Duration.seconds(1));
      }

      yield* TestClock.adjust(Duration.minutes(3));
      yield* heldPushDueCheck.handle(userId, yield* Clock.currentTimeMillis);

      expect(sender.sent).toHaveLength(3);

      expect(
        sender.sent
          .filter(({ payload }) => payload.aps.sound !== undefined)
          .map(({ payload }) => payload.turnId),
      ).toEqual([turnIds.at(-1)]);
    }).pipe(
      Effect.provideService(DueCheckListener, { heard: () => Effect.void }),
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

it.layer(getTestDB())("a Later reminder's phone alert", (it) => {
  it.effect(
    "goes out once for each row as it comes due, re-arms for the next, and never for a completed or removed row",
    () => {
      const sender = recordingApnsSender();
      const armed: DueCheck[] = [];

      return Effect.gen(function* () {
        yield* TestClock.setTime(REMINDED_AT.getTime());
        const userId = yield* memberAwayPhone;
        const workspaceId = yield* openWorkspace(userId);
        const manager = yield* openManagerAgent(userId, workspaceId);
        const first = yield* askOfNewItem(userId, workspaceId, manager.id);
        const second = yield* askOfNewItem(userId, workspaceId, manager.id);
        const completed = yield* askOfNewItem(userId, workspaceId, manager.id);
        const removed = yield* askOfNewItem(userId, workspaceId, manager.id);
        const chat = yield* chatMessageOf(userId, manager.id);

        const later = yield* putLaterItem(userId, messageSubject(chat.messageId), IN_TWO_HOURS);
        const sentFirst = yield* putLaterItem(userId, messageSubject(first.messageId), IN_AN_HOUR);
        const remindSecond = putLaterItem(userId, messageSubject(second.messageId), IN_AN_HOUR);
        const sentSecond = yield* remindSecond;
        const done = yield* putLaterItem(userId, messageSubject(completed.messageId), IN_AN_HOUR);
        const gone = yield* putLaterItem(userId, messageSubject(removed.messageId), IN_AN_HOUR);
        yield* completeLaterItem(userId, done.id);
        yield* removeLaterItem(userId, gone.id);

        const alerts = () =>
          sender.sent.map(({ payload: { aps, kind, ...place } }) => ({
            alert: aps.alert,
            kind,
            place,
          }));

        const ask = { title: "Reminder", body: "Rebase onto main?" };

        assert.deepEqual(
          [...new Set(armed.map((check) => JSON.stringify(check)))],
          [IN_TWO_HOURS, IN_AN_HOUR].map((at) =>
            JSON.stringify({
              kind: DUE_CHECK_KIND.LATER_REMINDER,
              id: userId,
              dueAt: at.getTime(),
            }),
          ),
        );

        yield* TestClock.setTime(IN_AN_HOUR.getTime());
        const due = yield* laterReminderDueCheck.handle(userId, IN_AN_HOUR.getTime());
        const again = yield* laterReminderDueCheck.handle(userId, IN_AN_HOUR.getTime());

        assert.deepEqual([due, again], [dueCheckMoved(IN_TWO_HOURS.getTime()), due]);

        assert.deepEqual(
          new Set(alerts().map((each) => JSON.stringify(each))),
          new Set(
            [
              { laterItemId: sentFirst.id, ...first },
              { laterItemId: sentSecond.id, ...second },
            ].map((place) => JSON.stringify({ alert: ask, kind: PUSH_KIND.REMINDER, place })),
          ),
        );

        yield* TestClock.setTime(IN_TWO_HOURS.getTime());

        assert.deepEqual(
          yield* laterReminderDueCheck.handle(userId, IN_TWO_HOURS.getTime()),
          DUE_CHECK_ACTED,
        );

        assert.deepEqual(alerts().slice(2), [
          {
            alert: { title: "Reminder", body: "Cut the release at noon." },
            kind: PUSH_KIND.REMINDER,
            place: { laterItemId: later.id, agentId: manager.id, chatId: chat.chatId },
          },
        ]);
      }).pipe(
        Effect.provideService(DueCheckListener, {
          heard: (check) => Effect.sync(() => armed.push(check)),
        }),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );

  it.effect("waits for an away-only phone's member to leave before it is taken", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      yield* TestClock.setTime(REMINDED_AT.getTime());
      const userId = yield* memberAwayPhone;
      const workspaceId = yield* openWorkspace(userId);
      const manager = yield* openManagerAgent(userId, workspaceId);
      const { messageId } = yield* askOfNewItem(userId, workspaceId, manager.id);
      yield* putLaterItem(userId, messageSubject(messageId), IN_AN_HOUR);
      yield* TestClock.setTime(IN_AN_HOUR.getTime());
      yield* stampPresence(userId);

      const held = yield* laterReminderDueCheck.handle(userId, IN_AN_HOUR.getTime());

      assert.deepEqual(
        [held, sender.sent.length],
        [dueCheckMoved(IN_AN_HOUR.getTime() + PRESENCE.WINDOW_MS), 0],
      );

      yield* TestClock.adjust(PRESENCE.WINDOW_MS);
      yield* laterReminderDueCheck.handle(userId, IN_AN_HOUR.getTime() + PRESENCE.WINDOW_MS);

      assert.equal(sender.sent.length, 1);
    }).pipe(
      Effect.provideService(DueCheckListener, { heard: () => Effect.void }),
      Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
    );
  });

  it.effect("is armed again when a reminder is brought back after its check settled", () => {
    const sender = recordingApnsSender();
    const armed: DueCheck[] = [];

    return Effect.gen(function* () {
      yield* TestClock.setTime(REMINDED_AT.getTime());
      const userId = yield* memberAwayPhone;
      const workspaceId = yield* openWorkspace(userId);
      const manager = yield* openManagerAgent(userId, workspaceId);
      const { messageId } = yield* askOfNewItem(userId, workspaceId, manager.id);
      const saved = yield* putLaterItem(userId, messageSubject(messageId), IN_AN_HOUR);
      yield* completeLaterItem(userId, saved.id);
      yield* TestClock.setTime(IN_AN_HOUR.getTime());
      const settled = yield* laterReminderDueCheck.handle(userId, IN_AN_HOUR.getTime());

      yield* TestClock.setTime(IN_TWO_HOURS.getTime());
      yield* uncompleteLaterItem(userId, saved.id);

      assert.deepEqual([settled, armed.at(-1)?.dueAt], [DUE_CHECK_SETTLED, IN_TWO_HOURS.getTime()]);
    }).pipe(
      Effect.provideService(DueCheckListener, {
        heard: (check) => Effect.sync(() => armed.push(check)),
      }),
      Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
    );
  });

  it.effect(
    "settles, rather than waiting on a present member, once its reminder is removed",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        yield* TestClock.setTime(REMINDED_AT.getTime());
        const userId = yield* memberAwayPhone;
        const workspaceId = yield* openWorkspace(userId);
        const manager = yield* openManagerAgent(userId, workspaceId);
        const { messageId } = yield* askOfNewItem(userId, workspaceId, manager.id);
        const saved = yield* putLaterItem(userId, messageSubject(messageId), IN_AN_HOUR);
        yield* removeLaterItem(userId, saved.id);
        yield* TestClock.setTime(IN_AN_HOUR.getTime());
        yield* stampPresence(userId);

        assert.deepEqual(
          yield* laterReminderDueCheck.handle(userId, IN_AN_HOUR.getTime()),
          DUE_CHECK_SETTLED,
        );
      }).pipe(
        Effect.provideService(DueCheckListener, { heard: () => Effect.void }),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );

  it.effect(
    "opens a chat reply that also stands in an Inbox thread at its place in the chat",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        yield* TestClock.setTime(REMINDED_AT.getTime());
        const userId = yield* memberAwayPhone;
        const workspaceId = yield* openWorkspace(userId);
        const manager = yield* openManagerAgent(userId, workspaceId);
        const { itemId } = yield* askOfNewItem(userId, workspaceId, manager.id);
        const chat = yield* chatMessageOf(userId, manager.id);

        yield* Database.use((db) =>
          db.update(inboxMessage).set({ itemId }).where(eq(inboxMessage.id, chat.messageId)),
        );

        const saved = yield* putLaterItem(userId, messageSubject(chat.messageId), IN_AN_HOUR);
        yield* TestClock.setTime(IN_AN_HOUR.getTime());
        yield* laterReminderDueCheck.handle(userId, IN_AN_HOUR.getTime());

        assert.deepEqual(
          sender.sent.map(({ payload: { aps: _aps, ...rest } }) => rest),
          [
            {
              kind: PUSH_KIND.REMINDER,
              laterItemId: saved.id,
              agentId: manager.id,
              chatId: chat.chatId,
            },
          ],
        );
      }).pipe(
        Effect.provideService(DueCheckListener, { heard: () => Effect.void }),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );
});
