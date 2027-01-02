import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { CONNECTION_LOST_DETAIL, connectionLostFailure } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { LATER_SUBJECT } from "@repo/database/later-vocabulary";
import { writeAccountPreferences } from "@repo/database/models/account-store";
import { markAgentRead } from "@repo/database/models/agent-chat-reads";
import { createAgent, readAgentOfConversation } from "@repo/database/models/agent-store";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { holdPush } from "@repo/database/models/held-push-store";
import {
  completeLaterItem,
  putLaterItem,
  remindLaterItem,
  removeLaterItem,
  uncompleteLaterItem,
} from "@repo/database/models/later-items";
import {
  MANAGER_CHAT_OUTCOME,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { stampPresence } from "@repo/database/models/presence-store";
import {
  listPushDevices,
  registerPushDevice,
  setPushDeviceNotify,
} from "@repo/database/models/push-device-store";
import { markTargetRead } from "@repo/database/models/read-state";
import {
  type SettledAgentTurn,
  SettledTurnListener,
  storeWriter,
} from "@repo/database/models/writer";
import { READ_STATE_TARGET } from "@repo/database/read-state-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { inboxItem } from "@repo/database/schemas/inbox";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { laterItem } from "@repo/database/schemas/later-item";
import { messages, turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
  startTask,
} from "@repo/database/testing";
import { HOSTED_API_VERSION } from "@repo/features/client-identity";
import { DEVICE_LAUNCH_STEP } from "@repo/features/device-agent-wire";
import { PUSH_CATEGORY, PUSH_KIND } from "@repo/features/inbox-push-wire";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_MESSAGE_AUTHOR,
  INBOX_STATUS,
  INBOX_WIRE_VERSION,
} from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { agentName } from "@repo/features/model-label";
import { PRESENCE } from "@repo/features/presence-wire";
import { PUSH_ENVIRONMENT, PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { RUN_STATUS, TURN_FAILURE } from "@repo/features/turn-run";
import { memorySandbox } from "@repo/sandbox/testing";
import {
  CARRY_ON_REASON,
  type CarryOnLineMetadata,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  TURN_ORIGIN,
  TURN_STATUS,
} from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq, inArray } from "drizzle-orm";
import { Clock, ConfigProvider, DateTime, Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { vi } from "vitest";
import {
  HOST_VM_AWAY_DETAIL,
  hostAwayDetail,
  launchStoppedDetail,
} from "../agents/coder-host/status.js";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  dueCheckMoved,
} from "../due-checks/due-check-handler.js";
import { dueCheckListener } from "../due-checks/due-checks.js";
import { endedAt } from "../testing/agent-turns.js";
import { recordingApnsSender } from "../testing/apns-fake.js";
import { sentMetrics } from "../testing/sent-metrics.js";
import { recordingSentry, sentOfType } from "../testing/sentry-transport.js";
import {
  APNS_DELIVERY,
  APNS_PUSH_TYPE,
  type ApnsAnswer,
  ApnsSender,
  ApnsTransport,
  ApnsTransportFailure,
  apnsSenderFromEnvironment,
} from "./apns.js";
import {
  heldPushDueCheck,
  laterReminderDueCheck,
  noticeManagerSaid,
  pushSettledTurn,
  pushThreadPost,
  pushThreadSettled,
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

  yield* registerPushDevice(yield* memberDb(userId), { ...phone, bundleId: "dev.vespin.ios" });
  yield* setPushDeviceNotify(yield* memberDb(userId), phone, PUSH_NOTIFY.AWAY);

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

const chatMessageOf = (
  userId: string,
  agentId: string,
  text = "Cut the **release** at noon.",
  inReplyTo: string | null = null,
) =>
  Effect.gen(function* () {
    const chatId = randomUUID().slice(0, 8);

    const written = yield* writeManagerChatMessage(yield* memberDb(userId), {
      agentId,
      id: chatId,
      clientKey: randomUUID(),
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorName: "Release manager",
      authorUserId: null,
      text,
      attachments: [],
      inReplyTo,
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

it.layer(getTestDB())("a finished turn's phone alert", (it) => {
  it.effect("is never sent, even to a member who turned the Inbox off", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const userId = yield* memberAwayPhone;
      yield* writeAccountPreferences(yield* memberDb(userId), { inbox: false });
      const conversationId = yield* agentConversationOf(userId);
      const agent = Option.getOrThrow(yield* readAgentOfConversation(userId, conversationId));

      const turnId = yield* endedAt(
        agent,
        RUN_STATUS.SUCCEEDED,
        yield* Clock.currentTimeMillis,
        "It passed.",
      );

      yield* pushedFor({
        userId,
        conversationId,
        turnId,
        status: TURN_STATUS.SETTLED,
        failure: null,
        failureDetail: null,
        ranMs: 0,
      });

      expect(sender.sent).toEqual([]);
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

      const stampedAt = yield* Clock.currentTimeMillis;

      yield* TestClock.adjust(Duration.minutes(1));
      assert.deepEqual(
        yield* heldPushDueCheck.handle(userId, yield* Clock.currentTimeMillis),
        dueCheckMoved(stampedAt + PRESENCE.WINDOW_MS),
      );
      assert.equal(sender.sent.length, 0);

      yield* TestClock.adjust(Duration.minutes(1));
      yield* Effect.promise(() => vi.waitFor(() => assert.equal(sender.sent.length, 1)));
    }).pipe(
      Effect.provide(dueCheckListener),
      Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
    );
  });

  it.effect("tells a Manager's message once its member is away, unless they read it first", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const userId = yield* memberAwayPhone;
      const workspaceId = yield* openWorkspace(userId);

      const said = Effect.gen(function* () {
        const manager = yield* openManagerAgent(userId, workspaceId);
        const { chatId } = yield* chatMessageOf(userId, manager.id);
        yield* noticeManagerSaid(manager, {
          messageId: chatId,
          to: userId,
          text: "Shipped.",
          needsYou: false,
        });

        return { agentId: manager.id, chatId };
      });

      yield* stampPresence(userId);
      const unread = yield* said;
      const read = yield* said;
      const now = yield* DateTime.nowAsDate;
      yield* markAgentRead(yield* memberDb(userId), read.agentId, now);
      const teammate = yield* memberAwayPhone;
      yield* markAgentRead(yield* memberDb(teammate), unread.agentId, now);
      yield* markTargetRead(
        yield* memberDb(teammate),
        {
          agentId: unread.agentId,
          kind: READ_STATE_TARGET.MANAGER_CHAT_THREAD,
          threadId: unread.chatId,
        },
        now,
      );
      expect(sender.sent).toEqual([]);

      yield* TestClock.adjust(Duration.minutes(3));
      yield* heldPushDueCheck.handle(userId, yield* Clock.currentTimeMillis);

      expect(sender.sent.map(({ payload }) => [payload.agentId, payload.chatId])).toEqual([
        [unread.agentId, unread.chatId],
      ]);
    }).pipe(
      Effect.provideService(DueCheckListener, { heard: () => Effect.void }),
      Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
    );
  });

  it.effect("is not sent once its thread, reminder, message, or agent is deleted", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const userId = yield* memberAwayPhone;
      const workspaceId = yield* openWorkspace(userId);
      const db = yield* memberDb(userId);
      const manager = yield* openManagerAgent(userId, workspaceId);
      yield* stampPresence(userId);

      const heldOfEach = Effect.gen(function* () {
        const { id: taskId } = yield* createTask(userId, {
          name: "Relay",
          organizationId: workspaceId,
        });

        const itemId = yield* openInboxItem(userId, workspaceId, taskId, manager.id, true);
        const { messageId } = yield* askOfNewItem(userId, workspaceId, manager.id);
        const now = yield* DateTime.nowAsDate;
        const later = yield* putLaterItem(db, messageSubject(messageId), now);
        yield* Database.use((rows) =>
          rows.update(laterItem).set({ notifiedAt: now }).where(eq(laterItem.id, later.id)),
        );
        const teller = yield* openManagerAgent(userId, workspaceId);
        const { chatId } = yield* chatMessageOf(userId, teller.id);
        const failed = yield* failedTurnOf(userId);
        const failedAgent = yield* readAgentOfConversation(userId, failed.conversationId);
        const agentId = Option.getOrThrow(failedAgent).id;

        for (const subject of [
          { itemId },
          { laterItemId: later.id },
          { agentId: teller.id, turnId: chatId },
          { agentId, turnId: failed.turnId },
        ]) {
          yield* holdPush(db, subject);
        }

        return { itemId, laterItemId: later.id, chatId, tellerId: teller.id, agentId };
      });

      const standing = yield* heldOfEach;
      const deleted = yield* heldOfEach;

      yield* Database.use((rows) => rows.delete(inboxItem).where(eq(inboxItem.id, deleted.itemId)));
      yield* Database.use((rows) =>
        rows.delete(laterItem).where(eq(laterItem.id, deleted.laterItemId)),
      );
      yield* Database.use((rows) =>
        rows.delete(agentTable).where(inArray(agentTable.id, [deleted.tellerId, deleted.agentId])),
      );

      yield* TestClock.adjust(Duration.minutes(3));
      yield* heldPushDueCheck.handle(userId, yield* Clock.currentTimeMillis);

      expect(new Set(sender.sent.map(({ collapseId }) => collapseId))).toEqual(
        new Set([standing.itemId, standing.laterItemId, standing.chatId, standing.agentId]),
      );
      expect(sender.sent).toHaveLength(4);
    }).pipe(
      Effect.provideService(DueCheckListener, { heard: () => Effect.void }),
      Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
    );
  });

  it.effect("is neither sent nor cleared by another member's check", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const userId = yield* memberAwayPhone;
      const other = yield* memberAwayPhone;
      yield* stampPresence(userId);
      yield* pushedFor(yield* failedTurnOf(userId));
      yield* TestClock.adjust(Duration.minutes(3));
      const now = yield* Clock.currentTimeMillis;

      assert.deepEqual(yield* heldPushDueCheck.handle(other, now), DUE_CHECK_SETTLED);
      expect(sender.sent).toEqual([]);

      assert.deepEqual(yield* heldPushDueCheck.handle(userId, now), DUE_CHECK_ACTED);
      expect(sender.sent).toHaveLength(1);
    }).pipe(
      Effect.provideService(DueCheckListener, { heard: () => Effect.void }),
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
  it.effect(
    "names a Manager ask's place in its chat to a member who reads that chat, and to no one else",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const userId = yield* memberAwayPhone;
        const workspaceId = yield* openWorkspace(userId);
        const manager = yield* openManagerAgent(userId, workspaceId);
        const root = yield* chatMessageOf(userId, manager.id);
        const reply = yield* chatMessageOf(userId, manager.id, "Now?", root.chatId);

        const outsider = yield* memberAwayPhone;

        const post = (key: string, to = userId, asked = true) =>
          pushThreadPost({
            item: {
              id: randomUUID(),
              agentId: manager.id,
              key,
              revision: 1,
              version: INBOX_WIRE_VERSION,
              title: "Now?",
              needsReply: false,
              status: INBOX_STATUS.OPEN,
              waitsOn: { userId: to, name: "Test User" },
              thread: [
                {
                  id: randomUUID(),
                  author: INBOX_MESSAGE_AUTHOR.AGENT,
                  text: "Now?",
                  createdAt: 1,
                  ask: { type: INBOX_ASK.ANSWER, status: INBOX_ASK_STATUS.OPEN },
                },
                ...(asked
                  ? []
                  : [
                      {
                        id: randomUUID(),
                        author: INBOX_MESSAGE_AUTHOR.AGENT,
                        text: "Still waiting.",
                        createdAt: 2,
                      },
                    ]),
              ],
              postedAt: 1,
              updatedAt: 1,
            },
            asked,
            taskId: randomUUID(),
            workspaceId,
          });

        yield* post(root.chatId);
        yield* post(reply.chatId);
        yield* post("deadbeef");
        yield* post(reply.chatId, outsider);
        yield* post(reply.chatId, userId, false);

        yield* noticeManagerSaid(manager, {
          messageId: reply.chatId,
          to: userId,
          text: "Now?",
          needsYou: false,
        });

        expect(sender.sent.map(({ payload }) => [payload.chatId, payload.threadRoot])).toEqual([
          [root.chatId, undefined],
          [reply.chatId, root.chatId],
          [undefined, undefined],
          [undefined, undefined],
          [undefined, undefined],
          [reply.chatId, root.chatId],
        ]);
      }).pipe(
        Effect.provide(dueCheckListener),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );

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

  it.effect(
    "uses the post category for devices on the current API version and reply for older ones",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* (yield* Database)
          .insert(user)
          .values({ id: userId, name: "Test User", email: `${userId}@app.test` });

        const currentPhone = {
          token: randomUUID().replaceAll("-", "").repeat(2),
          environment: PUSH_ENVIRONMENT.SANDBOX,
        };

        const olderPhone = {
          token: randomUUID().replaceAll("-", "").repeat(2),
          environment: PUSH_ENVIRONMENT.SANDBOX,
        };

        yield* registerPushDevice(yield* memberDb(userId), {
          ...currentPhone,
          bundleId: "dev.vespin.ios",
          apiVersion: HOSTED_API_VERSION,
        });
        yield* registerPushDevice(yield* memberDb(userId), {
          ...olderPhone,
          bundleId: "dev.vespin.ios",
          apiVersion: 25,
        });
        yield* setPushDeviceNotify(yield* memberDb(userId), currentPhone, PUSH_NOTIFY.AWAY);
        yield* setPushDeviceNotify(yield* memberDb(userId), olderPhone, PUSH_NOTIFY.AWAY);

        yield* pushThreadPost({
          item: {
            id: randomUUID(),
            agentId: randomUUID(),
            key: "nightly",
            revision: 1,
            version: INBOX_WIRE_VERSION,
            title: "Nightly iOS checks are green",
            needsReply: false,
            status: INBOX_STATUS.OPEN,
            waitsOn: { userId, name: "Test User" },
            thread: [
              {
                id: randomUUID(),
                author: INBOX_MESSAGE_AUTHOR.AGENT,
                text: "All 14 flows passed.",
                createdAt: 1,
              },
            ],
            postedAt: 1,
            updatedAt: 1,
          },
          asked: false,
          taskId: randomUUID(),
          workspaceId: randomUUID(),
        });

        expect(
          new Map(sender.sent.map((sent) => [sent.device.token, sent.payload.aps.category])),
        ).toEqual(
          new Map([
            [currentPhone.token, PUSH_CATEGORY.POST],
            [olderPhone.token, PUSH_CATEGORY.REPLY],
          ]),
        );
      }).pipe(
        Effect.provide(dueCheckListener),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );

  it.effect(
    "redacts a credential in the post, one Markdown split included, and sends no Markdown",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const userId = yield* memberAwayPhone;
        const github = `ghp_${"f".repeat(36)}`;

        yield* pushThreadPost({
          item: {
            id: randomUUID(),
            agentId: randomUUID(),
            key: "deploy",
            revision: 1,
            version: INBOX_WIRE_VERSION,
            title: "Deploy pushed",
            needsReply: false,
            status: INBOX_STATUS.OPEN,
            waitsOn: { userId, name: "Test User" },
            thread: [
              {
                id: randomUUID(),
                author: INBOX_MESSAGE_AUTHOR.AGENT,
                text: `Pushed with ${github} and **sk-fix**ture0001 and it passed.`,
                createdAt: 1,
              },
            ],
            postedAt: 1,
            updatedAt: 1,
          },
          asked: false,
          taskId: randomUUID(),
          workspaceId: randomUUID(),
        });

        expect(
          sender.sent.map(({ payload }) => ({
            body: payload.aps.alert?.body,
            markdown: payload["markdown"],
          })),
        ).toEqual([
          { body: "Pushed with [redacted] and [redacted] and it passed.", markdown: undefined },
        ]);
      }).pipe(
        Effect.provide(dueCheckListener),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );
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

        const later = yield* putLaterItem(
          yield* memberDb(userId),
          messageSubject(chat.messageId),
          IN_TWO_HOURS,
        );

        const sentFirst = yield* putLaterItem(
          yield* memberDb(userId),
          messageSubject(first.messageId),
          IN_AN_HOUR,
        );

        const remindSecond = putLaterItem(
          yield* memberDb(userId),
          messageSubject(second.messageId),
          IN_AN_HOUR,
        );

        const sentSecond = yield* remindSecond;

        const done = yield* putLaterItem(
          yield* memberDb(userId),
          messageSubject(completed.messageId),
          IN_AN_HOUR,
        );

        const gone = yield* putLaterItem(
          yield* memberDb(userId),
          messageSubject(removed.messageId),
          IN_AN_HOUR,
        );

        yield* completeLaterItem(yield* memberDb(userId), done.id);
        yield* removeLaterItem(yield* memberDb(userId), gone.id);

        const alerts = () =>
          sender.sent.map(({ payload: { aps, kind, ...place } }) => ({
            alert: aps.alert,
            category: aps.category,
            mutableContent: aps["mutable-content"],
            kind,
            place,
          }));

        const managerSubtitle = agentName(manager);
        const ask = { title: "Reminder", subtitle: managerSubtitle, body: "Rebase onto main?" };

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
            ].map((place) =>
              JSON.stringify({
                alert: ask,
                category: PUSH_CATEGORY.REMINDER,
                mutableContent: 1,
                kind: PUSH_KIND.REMINDER,
                place,
              }),
            ),
          ),
        );

        yield* TestClock.setTime(IN_TWO_HOURS.getTime());

        assert.deepEqual(
          yield* laterReminderDueCheck.handle(userId, IN_TWO_HOURS.getTime()),
          DUE_CHECK_ACTED,
        );

        assert.deepEqual(alerts().slice(2), [
          {
            alert: {
              title: "Reminder",
              subtitle: managerSubtitle,
              body: "Cut the release at noon.",
            },
            category: PUSH_CATEGORY.REMINDER,
            mutableContent: 1,
            kind: PUSH_KIND.REMINDER,
            place: {
              laterItemId: later.id,
              agentId: manager.id,
              chatId: chat.chatId,
              markdown: "Cut the **release** at noon.",
            },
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

  it.effect(
    "reaches an always phone as it comes due and an away-only phone once its member leaves, unless completed or moved by then",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        yield* TestClock.setTime(REMINDED_AT.getTime());
        const userId = yield* memberAwayPhone;
        const [away] = yield* listPushDevices(userId);

        const always = {
          token: randomUUID().replaceAll("-", "").repeat(2),
          environment: PUSH_ENVIRONMENT.SANDBOX,
        };

        yield* registerPushDevice(yield* memberDb(userId), {
          ...always,
          bundleId: "dev.vespin.ios",
        });
        yield* setPushDeviceNotify(yield* memberDb(userId), always, PUSH_NOTIFY.ALWAYS);
        const workspaceId = yield* openWorkspace(userId);
        const manager = yield* openManagerAgent(userId, workspaceId);

        const remind = Effect.gen(function* () {
          const { messageId } = yield* askOfNewItem(userId, workspaceId, manager.id);

          return yield* putLaterItem(
            yield* memberDb(userId),
            messageSubject(messageId),
            IN_AN_HOUR,
          );
        });

        const standing = yield* remind;
        const completed = yield* remind;
        const moved = yield* remind;
        yield* TestClock.setTime(IN_AN_HOUR.getTime());
        yield* stampPresence(userId);

        const sentTo = (token: string | undefined) =>
          sender.sent
            .filter(({ device }) => device.token === token)
            .map(({ payload }) => payload["laterItemId"]);

        yield* laterReminderDueCheck.handle(userId, IN_AN_HOUR.getTime());

        expect(new Set(sentTo(always.token))).toEqual(
          new Set([standing.id, completed.id, moved.id]),
        );
        expect(sentTo(away?.token)).toEqual([]);

        yield* completeLaterItem(yield* memberDb(userId), completed.id);
        yield* remindLaterItem(yield* memberDb(userId), moved.id, IN_TWO_HOURS);
        yield* TestClock.adjust(PRESENCE.WINDOW_MS);
        yield* heldPushDueCheck.handle(userId, yield* Clock.currentTimeMillis);

        expect(sentTo(away?.token)).toEqual([standing.id]);
        expect(sentTo(always.token)).toHaveLength(3);
      }).pipe(
        Effect.provideService(DueCheckListener, { heard: () => Effect.void }),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );

  it.effect("is armed again when a reminder is brought back after its check settled", () => {
    const sender = recordingApnsSender();
    const armed: DueCheck[] = [];

    return Effect.gen(function* () {
      yield* TestClock.setTime(REMINDED_AT.getTime());
      const userId = yield* memberAwayPhone;
      const workspaceId = yield* openWorkspace(userId);
      const manager = yield* openManagerAgent(userId, workspaceId);
      const { messageId } = yield* askOfNewItem(userId, workspaceId, manager.id);

      const saved = yield* putLaterItem(
        yield* memberDb(userId),
        messageSubject(messageId),
        IN_AN_HOUR,
      );

      yield* completeLaterItem(yield* memberDb(userId), saved.id);
      yield* TestClock.setTime(IN_AN_HOUR.getTime());
      const settled = yield* laterReminderDueCheck.handle(userId, IN_AN_HOUR.getTime());

      yield* TestClock.setTime(IN_TWO_HOURS.getTime());
      yield* uncompleteLaterItem(yield* memberDb(userId), saved.id);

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

        const saved = yield* putLaterItem(
          yield* memberDb(userId),
          messageSubject(messageId),
          IN_AN_HOUR,
        );

        yield* removeLaterItem(yield* memberDb(userId), saved.id);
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

        const saved = yield* putLaterItem(
          yield* memberDb(userId),
          messageSubject(chat.messageId),
          IN_AN_HOUR,
        );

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
              markdown: "Cut the **release** at noon.",
            },
          ],
        );
      }).pipe(
        Effect.provideService(DueCheckListener, { heard: () => Effect.void }),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );

  it.effect("redacts a credential in the reminded message and sends no Markdown", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      yield* TestClock.setTime(REMINDED_AT.getTime());
      const userId = yield* memberAwayPhone;
      const workspaceId = yield* openWorkspace(userId);
      const manager = yield* openManagerAgent(userId, workspaceId);
      const github = `ghp_${"f".repeat(36)}`;

      const chat = yield* chatMessageOf(
        userId,
        manager.id,
        `Pushed with ${github} and **sk-fix**ture0001 and it passed.`,
      );

      yield* putLaterItem(yield* memberDb(userId), messageSubject(chat.messageId), IN_AN_HOUR);
      yield* TestClock.setTime(IN_AN_HOUR.getTime());
      yield* laterReminderDueCheck.handle(userId, IN_AN_HOUR.getTime());

      expect(
        sender.sent.map(({ payload }) => ({
          body: payload.aps.alert?.body,
          markdown: payload["markdown"],
        })),
      ).toEqual([
        { body: "Pushed with [redacted] and [redacted] and it passed.", markdown: undefined },
      ]);
    }).pipe(
      Effect.provideService(DueCheckListener, { heard: () => Effect.void }),
      Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
    );
  });
});

const insertFailedTurn = (
  userId: string,
  conversationId: string,
  failure: string | null,
  failureDetail: string | null = null,
) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;

    const [turn] = yield* (yield* Database)
      .insert(turns)
      .values({
        userId,
        conversationId,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.FAILED,
        failure,
        failureDetail,
        queuedAt: now,
        startedAt: now,
        settledAt: now,
      })
      .returning({ id: turns.id });

    if (turn === undefined) throw new Error("turn was not inserted");

    return {
      userId,
      conversationId,
      turnId: turn.id,
      status: TURN_STATUS.FAILED,
      failure,
      failureDetail,
      ranMs: 0,
    } satisfies SettledAgentTurn;
  });

const insertTurnMessage = (
  userId: string,
  conversationId: string,
  turnId: string,
  seq: number,
  sender: (typeof MESSAGE_SENDER)[keyof typeof MESSAGE_SENDER],
  metadata: CarryOnLineMetadata | null = null,
) =>
  Effect.gen(function* () {
    const now = yield* DateTime.nowAsDate;

    yield* (yield* Database).insert(messages).values({
      userId,
      conversationId,
      seq,
      turnId,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.USER,
      sender,
      parts: [{ type: "text", text: "Check status" }],
      metadata,
      createdAt: now,
      placedAt: now,
    });
  });

it.layer(getTestDB())("PR 1 push copy, suppression, subtitles, and TTL", (it) => {
  it.effect(
    "maps every TURN_FAILURE code and failureDetail to actionable copy and subtitle",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const userId = yield* memberAwayPhone;

        const cases: readonly {
          readonly failure: string | null;
          readonly failureDetail?: string | null | undefined;
          readonly exhaustCarryOn?: boolean;
          readonly expectedSubtitle: string;
          readonly expectedBody: string;
        }[] = [
          {
            failure: TURN_FAILURE.MODEL,
            failureDetail: "Internal stack trace with leaked-marker-value",
            expectedSubtitle: "Relay · Model call failed",
            expectedBody: "The model call failed.",
          },
          {
            failure: TURN_FAILURE.MODEL,
            failureDetail: "Error: prompt is too long for this model",
            expectedSubtitle: "Relay · Context limit reached",
            expectedBody: "The conversation was too long for the model.",
          },
          {
            failure: TURN_FAILURE.MODEL,
            failureDetail: connectionLostFailure(
              "api.anthropic.com",
              CONNECTION_LOST_DETAIL.GAVE_UP,
            ),
            expectedSubtitle: "Relay · Connection lost",
            expectedBody: "The connection to the model's provider was lost and did not come back.",
          },
          {
            failure: TURN_FAILURE.MODEL,
            failureDetail: hostAwayDetail("Studio"),
            exhaustCarryOn: true,
            expectedSubtitle: "Relay · Machine offline",
            expectedBody: "The agent's machine went offline. Unpushed changes stay on it.",
          },
          {
            failure: TURN_FAILURE.MODEL,
            failureDetail: HOST_VM_AWAY_DETAIL,
            exhaustCarryOn: true,
            expectedSubtitle: "Relay · Machine offline",
            expectedBody: "The agent's machine went offline. Unpushed changes stay on it.",
          },
          {
            failure: TURN_FAILURE.MACHINE_AWAY,
            failureDetail: hostAwayDetail("Studio"),
            exhaustCarryOn: true,
            expectedSubtitle: "Relay · Machine offline",
            expectedBody: "The agent's machine went offline. Unpushed changes stay on it.",
          },
          {
            failure: TURN_FAILURE.MACHINE_AWAY,
            failureDetail: HOST_VM_AWAY_DETAIL,
            exhaustCarryOn: true,
            expectedSubtitle: "Relay · Machine offline",
            expectedBody: "The agent's machine went offline. Unpushed changes stay on it.",
          },
          {
            failure: TURN_FAILURE.MODEL,
            failureDetail: launchStoppedDetail(DEVICE_LAUNCH_STEP.FETCHING),
            expectedSubtitle: "Relay · Could not start",
            expectedBody:
              "The machine couldn't start this agent: it failed while fetching the repository. Send a message to try again.",
          },
          {
            failure: TURN_FAILURE.DEADLINE,
            expectedSubtitle: "Relay · Timed out",
            expectedBody: "It ran out of time.",
          },
          {
            failure: TURN_FAILURE.ABANDONED,
            expectedSubtitle: "Relay · Timed out",
            expectedBody: "It ran out of time.",
          },
          {
            failure: TURN_FAILURE.SESSION_ENDED,
            expectedSubtitle: "Relay · Session ended",
            expectedBody: "The agent's session ended and cannot be reached again.",
          },
          {
            failure: TURN_FAILURE.LINE_UNTAKEN,
            expectedSubtitle: "Relay · No machine available",
            expectedBody: "No machine picked the turn up in time.",
          },
          {
            failure: TURN_FAILURE.NO_PROGRESS,
            exhaustCarryOn: true,
            expectedSubtitle: "Relay · Stopped responding",
            expectedBody: "The agent stopped responding.",
          },
          {
            failure: TURN_FAILURE.RUNNER_LOST,
            exhaustCarryOn: true,
            expectedSubtitle: "Relay · Run interrupted",
            expectedBody: "The agent's run was cut off before the turn ended.",
          },
          {
            failure: TURN_FAILURE.PLAN_LIMIT,
            expectedSubtitle: "Relay · Usage limit reached",
            expectedBody: "The plan hit its usage limit and the turn could not go on.",
          },
          {
            failure: TURN_FAILURE.REFUSAL,
            expectedSubtitle: "Relay · Provider safeguard",
            expectedBody: "The model provider's safeguards flagged this conversation.",
          },
          {
            failure: TURN_FAILURE.SANDBOX,
            expectedSubtitle: "Relay · Sandbox failed",
            expectedBody: "The sandbox or checkout failed.",
          },
          {
            failure: null,
            expectedSubtitle: "Relay · Turn failed",
            expectedBody: "The turn failed unexpectedly. Open to inspect or try again.",
          },
        ];

        for (const each of cases) {
          const conversationId = yield* agentConversationOf(userId);

          const settled = yield* insertFailedTurn(
            userId,
            conversationId,
            each.failure,
            each.failureDetail ?? null,
          );

          if (each.exhaustCarryOn === true) {
            for (const seq of [1, 2, 3]) {
              yield* insertTurnMessage(
                userId,
                conversationId,
                settled.turnId,
                seq,
                MESSAGE_SENDER.APP,
                {
                  channel: MESSAGE_CHANNEL.CARRY_ON,
                  reason: CARRY_ON_REASON.RUNNER_LOST,
                },
              );
            }
          }

          const before = sender.sent.length;
          yield* pushedFor(settled);
          expect(sender.sent).toHaveLength(before + 1);
          const alert = sender.sent.at(-1)?.payload.aps.alert;
          expect(alert?.subtitle).toBe(each.expectedSubtitle);
          expect(alert?.body).toBe(each.expectedBody);
          expect(alert?.body).not.toBe("Your agent failed.");
          expect(alert?.body).not.toContain("leaked-marker-value");
          expect(alert?.body).not.toContain("Studio");
          expect(alert?.body).not.toContain("start a new one");
        }
      }).pipe(
        Effect.provide(dueCheckListener),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );

  it.effect(
    "suppresses auto-recovering carry-on failures until the carry-on limit is reached",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const userId = yield* memberAwayPhone;
        const conversationId = yield* agentConversationOf(userId);
        const settled = yield* insertFailedTurn(userId, conversationId, TURN_FAILURE.RUNNER_LOST);

        yield* pushedFor(settled);
        expect(sender.sent).toHaveLength(0);

        for (const seq of [1, 2, 3]) {
          yield* insertTurnMessage(
            userId,
            conversationId,
            settled.turnId,
            seq,
            MESSAGE_SENDER.APP,
            {
              channel: MESSAGE_CHANNEL.CARRY_ON,
              reason: CARRY_ON_REASON.RUNNER_LOST,
            },
          );
        }

        yield* pushedFor(settled);
        expect(sender.sent).toHaveLength(1);
        expect(sender.sent[0]?.payload.aps.alert?.subtitle).toBe("Relay · Run interrupted");
      }).pipe(
        Effect.provide(dueCheckListener),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );

  it.effect("suppresses failures for Manager-owned workers while the Manager is active", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const userId = yield* memberAwayPhone;
      const workspaceId = yield* openWorkspace(userId);
      const manager = yield* openManagerAgent(userId, workspaceId);
      const task = yield* createTask(userId, { name: "Build fix", organizationId: workspaceId });

      const worker = Option.getOrThrow(
        yield* createAgent(userId, {
          taskId: task.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Build fix\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          startedByAgentId: manager.id,
        }),
      ).agent;

      const settled = yield* insertFailedTurn(userId, worker.conversationId, TURN_FAILURE.SANDBOX);
      yield* pushedFor(settled);
      expect(sender.sent).toHaveLength(0);

      yield* (yield* Database)
        .update(agentTable)
        .set({ archivedAt: yield* DateTime.nowAsDate })
        .where(eq(agentTable.id, manager.id));

      yield* pushedFor(settled);
      expect(sender.sent).toHaveLength(1);
      expect(sender.sent[0]?.payload.aps.alert?.subtitle).toBe("Build fix · Sandbox failed");
    }).pipe(
      Effect.provide(dueCheckListener),
      Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
    );
  });

  it.effect(
    "suppresses Manager failures without a human asker and sends them when a member asked",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const userId = yield* memberAwayPhone;
        const workspaceId = yield* openWorkspace(userId);
        const manager = yield* openManagerAgent(userId, workspaceId);

        const wakeup = yield* insertFailedTurn(userId, manager.conversationId, TURN_FAILURE.MODEL);
        yield* insertTurnMessage(
          userId,
          manager.conversationId,
          wakeup.turnId,
          1,
          MESSAGE_SENDER.APP,
        );
        yield* pushedFor(wakeup);
        expect(sender.sent).toHaveLength(0);

        yield* TestClock.adjust(Duration.seconds(1));
        const report = yield* insertFailedTurn(userId, manager.conversationId, TURN_FAILURE.MODEL);
        yield* insertTurnMessage(
          userId,
          manager.conversationId,
          report.turnId,
          2,
          MESSAGE_SENDER.AGENT,
        );
        yield* pushedFor(report);
        expect(sender.sent).toHaveLength(0);

        yield* TestClock.adjust(Duration.seconds(1));

        const asked = yield* insertFailedTurn(
          userId,
          manager.conversationId,
          TURN_FAILURE.PLAN_LIMIT,
        );

        yield* insertTurnMessage(
          userId,
          manager.conversationId,
          asked.turnId,
          3,
          MESSAGE_SENDER.MEMBER,
        );
        yield* pushedFor(asked);
        expect(sender.sent).toHaveLength(1);
        expect(sender.sent[0]?.payload.aps.alert).toEqual({
          title: agentName(manager),
          subtitle: "Turn failed · Usage limit reached",
          body: "The plan hit its usage limit and the turn could not go on.",
        });
      }).pipe(
        Effect.provide(dueCheckListener),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );

  it.effect("sets agent and task subtitle on thread pushes and 24h TTL on alerts only", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      yield* TestClock.setTime(REMINDED_AT.getTime());
      const userId = yield* memberAwayPhone;
      const workspaceId = yield* openWorkspace(userId);
      const manager = yield* openManagerAgent(userId, workspaceId);

      const task = yield* createTask(userId, {
        name: "Release v0.25",
        organizationId: workspaceId,
      });

      const { itemId } = yield* askOfNewItem(userId, workspaceId, manager.id);

      yield* pushThreadPost({
        item: {
          id: itemId,
          agentId: manager.id,
          key: "release",
          revision: 1,
          version: INBOX_WIRE_VERSION,
          title: "Cut the release?",
          needsReply: false,
          status: INBOX_STATUS.OPEN,
          waitsOn: { userId, name: "Test User" },
          thread: [
            {
              id: randomUUID(),
              author: INBOX_MESSAGE_AUTHOR.AGENT,
              text: "All checks are green.",
              createdAt: 1,
              ask: {
                type: INBOX_ASK.DECIDE,
                options: [{ label: "Ship now" }, { label: "Wait" }],
                status: INBOX_ASK_STATUS.OPEN,
              },
            },
          ],
          postedAt: 1,
          updatedAt: 1,
        },
        asked: true,
        taskId: task.id,
        workspaceId,
      });

      const expectedExpiration = Math.floor(
        (REMINDED_AT.getTime() + Duration.toMillis(Duration.hours(24))) / 1000,
      );

      expect(sender.sent).toHaveLength(1);
      expect(sender.sent[0]?.payload.aps.alert?.subtitle).toBe(
        `${agentName(manager)} · Release v0.25`,
      );
      expect(sender.sent[0]?.expiration).toBe(expectedExpiration);

      yield* pushThreadSettled(itemId);
      expect(sender.sent).toHaveLength(2);
      expect(sender.sent[1]?.expiration).toBeUndefined();
    }).pipe(
      Effect.provide(dueCheckListener),
      Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
    );
  });

  it.effect(
    "keeps the failure category visible in subtitle even when the task name is long",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const userId = yield* memberAwayPhone;
        const workspaceId = yield* openWorkspace(userId);
        const longName = "Very long task title ".repeat(8).trim();

        const task = yield* createTask(userId, {
          name: longName,
          organizationId: workspaceId,
        });

        const started = Option.getOrThrow(
          yield* createAgent(userId, {
            taskId: task.id,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: "acme/relay",
            descriptionSnapshot: "# Long\n",
            prompt: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          }),
        );

        const settled = yield* insertFailedTurn(
          userId,
          started.agent.conversationId,
          TURN_FAILURE.PLAN_LIMIT,
        );

        yield* pushedFor(settled);
        expect(sender.sent).toHaveLength(1);
        const subtitle = sender.sent[0]?.payload.aps.alert?.subtitle ?? "";
        expect(subtitle.endsWith(" · Usage limit reached")).toBe(true);
        expect(subtitle.length).toBeLessThanOrEqual(120);
      }).pipe(
        Effect.provide(dueCheckListener),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );

  it.effect("suppresses a failed turn once a newer turn has superseded it", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const userId = yield* memberAwayPhone;
      const conversationId = yield* agentConversationOf(userId);
      const older = yield* insertFailedTurn(userId, conversationId, TURN_FAILURE.MODEL);
      yield* TestClock.adjust(Duration.seconds(1));
      yield* insertFailedTurn(userId, conversationId, TURN_FAILURE.MODEL);

      yield* pushedFor(older);
      expect(sender.sent).toHaveLength(0);
    }).pipe(
      Effect.provide(dueCheckListener),
      Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
    );
  });

  it.effect(
    "drops the optional subtitle when a choice-ask payload nears the 4 KB APNs limit",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const userId = yield* memberAwayPhone;
        const workspaceId = yield* openWorkspace(userId);
        const manager = yield* openManagerAgent(userId, workspaceId);

        const task = yield* createTask(userId, {
          name: "Release v0.25",
          organizationId: workspaceId,
        });

        const { itemId } = yield* askOfNewItem(userId, workspaceId, manager.id);
        const wideLabel = "漢".repeat(155);

        yield* pushThreadPost({
          item: {
            id: itemId,
            agentId: manager.id,
            key: "big-choice",
            revision: 1,
            version: INBOX_WIRE_VERSION,
            title: "漢".repeat(120),
            needsReply: false,
            status: INBOX_STATUS.OPEN,
            waitsOn: { userId, name: "Test User" },
            thread: [
              {
                id: randomUUID(),
                author: INBOX_MESSAGE_AUTHOR.AGENT,
                text: "漢".repeat(240),
                createdAt: 1,
                ask: {
                  type: INBOX_ASK.DECIDE,
                  options: [
                    { label: `${wideLabel}1` },
                    { label: `${wideLabel}2` },
                    { label: `${wideLabel}3` },
                    { label: `${wideLabel}4` },
                    { label: `${wideLabel}5` },
                    { label: `${wideLabel}6` },
                  ],
                  status: INBOX_ASK_STATUS.OPEN,
                },
              },
            ],
            postedAt: 1,
            updatedAt: 1,
          },
          asked: true,
          taskId: task.id,
          workspaceId,
        });

        expect(sender.sent).toHaveLength(1);
        expect(sender.sent[0]?.payload.aps.alert?.subtitle).toBeUndefined();
      }).pipe(
        Effect.provide(dueCheckListener),
        Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      );
    },
  );
});

const APNS_ANSWER_TIME = Duration.millis(120);

const apnsAnswering = (answer: Effect.Effect<ApnsAnswer, ApnsTransportFailure>) => {
  const bodies: string[] = [];

  const transport = Layer.succeed(ApnsTransport, {
    send: ({ body }) =>
      Effect.suspend(() => {
        bodies.push(body);

        return Effect.andThen(TestClock.adjust(APNS_ANSWER_TIME), answer);
      }),
  });

  return { bodies, transport };
};

const apnsEnvironment = () => ({
  APNS_KEY_ID: "KEY1234567",
  APNS_TEAM_ID: "TEAM123456",
  APNS_BUNDLE_ID: "dev.vespin.ios",
  APNS_PRIVATE_KEY: generateKeyPairSync("ec", { namedCurve: "P-256" })
    .privateKey.export({ type: "pkcs8", format: "pem" })
    .toString(),
});

it.layer(getTestDB())("a push's delivery metrics", (it) => {
  const answered = (status: number, reason?: string) =>
    Effect.succeed({ status, body: reason === undefined ? "" : JSON.stringify({ reason }) });

  it.effect.each([
    { outcome: APNS_DELIVERY.DELIVERED, answer: answered(200) },
    { outcome: APNS_DELIVERY.TOKEN_GONE, answer: answered(410, "Unregistered") },
    { outcome: APNS_DELIVERY.REFUSED, answer: answered(400, "BadTopic") },
    { outcome: APNS_DELIVERY.FAILED, answer: answered(503, "ServiceUnavailable") },
    {
      outcome: APNS_DELIVERY.FAILED,
      answer: Effect.fail(new ApnsTransportFailure({ errorName: "Timeout" })),
    },
    { outcome: APNS_DELIVERY.UNAVAILABLE, answer: answered(200), environment: {} },
  ])(
    "count an outcome of $outcome by kind, and carry no token or payload",
    ({ outcome, answer, environment }) => {
      const sentry = recordingSentry();
      const { bodies, transport } = apnsAnswering(answer);
      const tokens: string[] = [];
      const secretBody = "Cut the secret release at noon.";

      return Effect.gen(function* () {
        const userId = yield* memberAwayPhone;
        const turn = yield* failedTurnOf(userId);
        const [device] = yield* listPushDevices(userId);
        assert.ok(device);
        tokens.push(device.token);

        yield* Effect.gen(function* () {
          const sender = yield* ApnsSender;
          yield* pushedFor(turn);
          yield* sender.send({
            device,
            pushType: APNS_PUSH_TYPE.LIVE_ACTIVITY,
            payload: { aps: { alert: { title: secretBody } } },
          });
        }).pipe(
          Effect.provide(apnsSenderFromEnvironment.pipe(Layer.provide(transport))),
          Effect.provide(
            ConfigProvider.layer(ConfigProvider.fromUnknown(environment ?? apnsEnvironment())),
          ),
          Effect.provide(sentry.layer),
        );

        const metrics = sentMetrics(sentry);

        const named = (name: string) =>
          metrics
            .filter((metric) => metric.name === name)
            .map(({ value, unit, attributes }) => [
              value,
              unit,
              attributes.kind?.value,
              attributes.outcome?.value,
            ]);

        const kinds = [APNS_PUSH_TYPE.ALERT, APNS_PUSH_TYPE.LIVE_ACTIVITY];
        const reached = outcome === APNS_DELIVERY.UNAVAILABLE ? [] : kinds;
        const gone = outcome === APNS_DELIVERY.TOKEN_GONE ? kinds : [];
        const answerMs = Duration.toMillis(APNS_ANSWER_TIME);

        assert.deepEqual(
          named("app.push.sent"),
          kinds.map((kind) => [1, undefined, kind, outcome]),
        );
        assert.deepEqual(
          named("app.push.latency_ms"),
          reached.map((kind) => [answerMs, "millisecond", kind, undefined]),
        );
        assert.deepEqual(
          named("app.push.token_gone"),
          gone.map((kind) => [1, undefined, kind, undefined]),
        );

        const everything = sentry.sent.map(({ text }) => text).join("\n");
        const spans = sentOfType(sentry.sent, "span").flatMap(({ text }) => JSON.parse(text).items);
        assert.equal(spans.filter(({ name }) => name === "web/apnsRequest").length, reached.length);
        assert.equal(bodies.length, reached.length);

        const titles = bodies.flatMap((body) => {
          const { alert } = JSON.parse(body).aps;

          return [alert.title, alert.subtitle, alert.body].filter((words) => words !== undefined);
        });

        for (const secret of [...tokens, ...titles, secretBody]) {
          assert.ok(!everything.includes(secret), "telemetry carried a token or payload");
        }
      }).pipe(
        Effect.provide(dueCheckListener),
        Effect.provide(Layer.mergeAll(noNetwork, memorySandbox().layer)),
      );
    },
  );
});
