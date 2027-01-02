import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import type { DatabaseServices } from "@repo/database/core/query";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent, readAgent } from "@repo/database/models/agent-store";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import {
  LIVE_ACTIVITY_TOKEN,
  listLiveActivityPhones,
  recordLiveActivityRefreshDue,
  registerLiveActivityToken,
} from "@repo/database/models/live-activity-store";
import { linkOrigins, recordOrigin } from "@repo/database/models/origins";
import { registerPushDevice, setPushDeviceNotify } from "@repo/database/models/push-device-store";
import { updateTaskCommitted } from "@repo/database/models/task-store";
import { storeWriter } from "@repo/database/models/writer";
import { ORIGIN_KIND, ORIGIN_LINK_HOW, ORIGIN_SUBJECT } from "@repo/database/origin-vocabulary";
import { agentTable } from "@repo/database/schemas/agent";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { task as taskTable } from "@repo/database/schemas/task";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  joinWorkspace,
  openAccount,
  openInboxItem,
  openManagerAgent,
  openWorkspace,
  startTask,
  takeChatLine,
} from "@repo/database/testing";
import { AGENT_ARCHIVER, AGENT_KIND } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { agentsPushStateOf } from "@repo/features/inbox-push-wire";
import { INBOX_ASK } from "@repo/features/inbox-wire";
import {
  type LiveActivityContentState,
  liveActivityContentStateSchema,
} from "@repo/features/live-activity-wire";
import { encodeMention, MENTION_KIND } from "@repo/features/mention-link";
import { PUSH_ENVIRONMENT, PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, DateTime, Duration, Effect, Layer, Option, Schema } from "effect";
import { TestClock } from "effect/testing";
import { archivedAgent, changedAgent } from "../agents/agent-change.js";
import { postToInbox } from "../agents/coder-host/inbox.js";
import type { InboxSandboxDoor } from "../agents/coder-host/inbox-image.js";
import { CODER_TOOL_SET } from "../agents/coder-host/tool-set.js";
import { deploymentSandboxDeletes } from "../agents/session-sandboxes.js";
import { unparsedWire } from "../core.js";
import { DUE_CHECK_OUTCOME } from "../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../due-checks/due-check-handlers.js";
import { DueCheckRegistry, dueCheckListener } from "../due-checks/due-checks.js";
import { remindAsMember } from "../inbox/inbox-procedures.js";
import { taskChangeSettled } from "../tasks/task-change.js";
import { recordingApnsSender } from "../testing/apns-fake.js";
import {
  APNS_DELIVERY,
  APNS_LIVE_ACTIVITY_EVENT,
  APNS_PRIORITY,
  APNS_PUSH_TYPE,
  type ApnsDelivery,
  type ApnsNotification,
} from "./apns.js";
import {
  LIVE_ACTIVITY_CAUSE,
  liveActivityDueCheck,
  refreshLiveActivitiesOfTurn,
  refreshLiveActivity,
} from "./live-activities.js";

const BUNDLE_ID = "dev.vespin.ios";

const activityPushes = (sent: readonly ApnsNotification[]) =>
  sent.filter((notification) => notification.pushType === APNS_PUSH_TYPE.LIVE_ACTIVITY);

const shownOn = <A>(
  sent: readonly ApnsNotification[],
  shown: (state: LiveActivityContentState) => A,
) =>
  activityPushes(sent).map((notification) => {
    const { aps } = notification.payload;

    return [
      aps.event,
      shown(Schema.decodeUnknownSync(liveActivityContentStateSchema)(aps["content-state"])),
    ];
  });

const managerNames = (state: LiveActivityContentState) =>
  state.managers?.map((manager) => manager.name);

const noSandbox: InboxSandboxDoor = () => Promise.reject(new Error("the sandbox was opened"));

const person = (userId: string) =>
  `[@Ada](${encodeMention({ kind: MENTION_KIND.PERSON, userId }, { workspace: "acme", repository: null })})`;

const followedDueChecks = () => {
  const published = new Set<number>();
  const handled = new Set<number>();

  const registry = Layer.succeed(DueCheckRegistry, {
    ...DUE_CHECK_HANDLERS,
    [DUE_CHECK_KIND.LIVE_ACTIVITY]: {
      ...liveActivityDueCheck,
      handle: (userId, dueAt) =>
        liveActivityDueCheck.handle(userId, dueAt).pipe(
          Effect.tap((answer) =>
            Effect.sync(() => {
              if (answer.outcome === DUE_CHECK_OUTCOME.MOVED) published.add(answer.dueAt);
            }),
          ),
          Effect.ensuring(Effect.sync(() => handled.add(dueAt))),
        ),
    },
  });

  const listener = Layer.effect(
    DueCheckListener,
    Effect.map(DueCheckListener, ({ heard }) => ({
      heard: (check: DueCheck) => {
        if (check.kind === DUE_CHECK_KIND.LIVE_ACTIVITY) published.add(check.dueAt);

        return heard(check);
      },
    })),
  ).pipe(Layer.provide(dueCheckListener));

  const passed = (duration: Duration.Duration) =>
    Effect.gen(function* () {
      yield* TestClock.adjust(duration);
      const now = yield* Clock.currentTimeMillis;

      do yield* TestClock.withLive(Effect.sleep(Duration.millis(5)));
      while ([...published].some((dueAt) => dueAt <= now && !handled.has(dueAt)));
    });

  return { layer: Layer.mergeAll(registry, listener), passed };
};

const openUser = Effect.gen(function* () {
  const userId = `user-${randomUUID()}`;
  yield* (yield* Database)
    .insert(user)
    .values({ id: userId, name: "Test User", email: `${userId}@app.test` });

  return userId;
});

const token = () => randomUUID().replaceAll("-", "").repeat(2);

const phoneOf = (userId: string) =>
  Effect.gen(function* () {
    const phone = { token: token(), environment: PUSH_ENVIRONMENT.SANDBOX };
    yield* registerPushDevice(yield* memberDb(userId), { ...phone, bundleId: BUNDLE_ID });
    const startToken = token();
    yield* registerLiveActivityToken(
      yield* memberDb(userId),
      phone,
      LIVE_ACTIVITY_TOKEN.START,
      startToken,
    );

    return { phone, startToken };
  });

interface ManagedPlace {
  readonly managerAgentId?: string;
  readonly startedByAgentId?: string;
}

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
    const { startedAt, settle } = yield* runningTurn(userId, agent.conversationId);

    return { agentId: agent.id, taskId: task.id, workspaceId: task.workspaceId, startedAt, settle };
  });

const runningTurn = (userId: string, conversationId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const now = yield* DateTime.nowAsDate;

    const [turn] = yield* db
      .insert(turns)
      .values({
        userId,
        conversationId,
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

    return { startedAt: now.getTime(), settle };
  });

const agentOn = (userId: string, taskId: string, title: string) =>
  Effect.map(
    createAgent(userId, {
      taskId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/relay",
      descriptionSnapshot: `# ${title}\n`,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      title,
    }),
    (started) => Option.getOrThrow(started).agent,
  );

const openManager = (userId: string, title: string) =>
  Effect.gen(function* () {
    const { workspaceId } = yield* startTask(userId, { name: `${title}'s desk` });

    const started = yield* createAgent(userId, {
      taskId: null,
      workspaceId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: null,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind: AGENT_KIND.MANAGER,
      title,
    });

    return Option.getOrThrow(started).agent;
  });

const agentAsked = (
  ownerId: string,
  asked: { readonly taskId: string; readonly originId: string; readonly startedBy: string },
  title: string,
) =>
  Effect.gen(function* () {
    const started = yield* createAgent(ownerId, {
      taskId: asked.taskId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: "acme/relay",
      descriptionSnapshot: `# ${title}\n`,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      startedByAgentId: asked.startedBy,
      title,
    });

    const { agent } = Option.getOrThrow(started);

    yield* linkOrigins({ kind: ORIGIN_SUBJECT.AGENT, agentId: agent.id }, [
      { originId: asked.originId, how: ORIGIN_LINK_HOW.INHERITED },
    ]);

    return agent;
  });

it.layer(getTestDB())("a member's live activity", (it) => {
  it.effect(
    "lists the worker a teammate's Manager's agent started on the member's ask, only to that member and never on a task they cannot open",
    () => {
      const sender = recordingApnsSender();

      const shownTo = (token: string) =>
        activityPushes(sender.sent).flatMap((notification) => {
          if (notification.device.token !== token) return [];

          const { running, agents } = Schema.decodeUnknownSync(liveActivityContentStateSchema)(
            notification.payload.aps["content-state"],
          );

          return [[running, agents.map((agent) => agent.title)]];
        });

      return Effect.gen(function* () {
        const maker = yield* openAccount;
        const asker = yield* openAccount;
        const stranger = yield* openAccount;
        const workspaceId = yield* openWorkspace(maker);
        yield* joinWorkspace(workspaceId, asker);
        yield* openWorkspace(stranger);
        const phones = [yield* phoneOf(asker), yield* phoneOf(maker), yield* phoneOf(stranger)];
        const manager = yield* openManagerAgent(maker, workspaceId);
        yield* takeChatLine(manager, { member: asker, chatId: "c3c3c3c3", turnId: null });

        const originId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId: "c3c3c3c3" },
          requesterUserId: asker,
        });

        const { id: taskId } = yield* createTask(maker, {
          organizationId: workspaceId,
          name: "Fix the widget",
        });

        const lead = yield* agentAsked(
          maker,
          { taskId, originId, startedBy: manager.id },
          "Lead the fix",
        );

        const worker = yield* agentAsked(
          maker,
          { taskId, originId, startedBy: lead.id },
          "Write the fix",
        );

        yield* runningTurn(maker, worker.conversationId);

        const { id: hiddenTaskId } = yield* createTask(maker, {
          organizationId: workspaceId,
          name: "Fix the private widget",
        });

        yield* (yield* Database)
          .update(taskTable)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN, repository: "acme/private" })
          .where(eq(taskTable.id, hiddenTaskId));

        const hidden = yield* agentAsked(
          maker,
          { taskId: hiddenTaskId, originId, startedBy: lead.id },
          "Patch the private widget",
        );

        yield* runningTurn(maker, hidden.conversationId);

        yield* refreshLiveActivitiesOfTurn({
          userId: maker,
          conversationId: worker.conversationId,
        });
        yield* refreshLiveActivity(stranger, LIVE_ACTIVITY_CAUSE.ASKED);

        assert.deepEqual(
          phones.map(({ startToken }) => shownTo(startToken)),
          [[[1, ["Write the fix"]]], [], []],
        );
      }).pipe(Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)));
    },
  );

  it.effect(
    "the busiest Manager's row lists its own newest agents, never itself or another's",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const owner = yield* openUser;
        yield* phoneOf(owner);
        const release = yield* openManager(owner, "Release desk");
        const triage = yield* openManager(owner, "Triage desk");
        yield* runningAgent(owner, "Cut the release", { managerAgentId: release.id });
        yield* TestClock.adjust(Duration.seconds(1));
        yield* runningAgent(owner, "Ship the invitations", { managerAgentId: triage.id });
        yield* TestClock.adjust(Duration.seconds(1));
        yield* runningAgent(owner, "Watch the release", { managerAgentId: release.id });
        yield* TestClock.adjust(Duration.seconds(1));
        yield* runningAgent(owner, "Answer the reviewers");
        yield* TestClock.adjust(Duration.seconds(1));
        yield* runningAgent(owner, "Draft the notes", { startedByAgentId: release.id });
        yield* TestClock.adjust(Duration.seconds(1));
        yield* runningTurn(owner, release.conversationId);

        yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ASKED);

        const { managers } = Schema.decodeUnknownSync(liveActivityContentStateSchema)(
          sender.sent[0]?.payload.aps["content-state"],
        );

        assert.deepEqual(
          managers?.map((row) => [
            row.name,
            row.working,
            row.agents?.map((agent) => agent.title),
            row.unlisted,
          ]),
          [
            ["Release desk", 4, ["Draft the notes", "Watch the release"], 1],
            ["Triage desk", 1, undefined, undefined],
          ],
        );
      }).pipe(Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)));
    },
  );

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

  it.effect("a new title waits out the throttle and goes out at low priority", () => {
    const sender = recordingApnsSender();

    const pushes = () =>
      shownOn(sender.sent, (state) => state.agents[0]?.title).map((shown, index) => [
        ...shown,
        activityPushes(sender.sent)[index]?.priority,
      ]);

    const started = [APNS_LIVE_ACTIVITY_EVENT.START, "First name", APNS_PRIORITY.IMMEDIATE];

    const { layer, passed } = followedDueChecks();

    return Effect.gen(function* () {
      const owner = yield* openUser;
      const { phone } = yield* phoneOf(owner);
      const { agentId } = yield* runningAgent(owner, "First name");
      yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
      yield* registerLiveActivityToken(
        yield* memberDb(owner),
        phone,
        LIVE_ACTIVITY_TOKEN.ACTIVITY,
        token(),
      );

      yield* passed(Duration.seconds(10));
      yield* (yield* Database)
        .update(agentTable)
        .set({ title: "New name" })
        .where(eq(agentTable.id, agentId));
      yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
      yield* passed(Duration.seconds(19));
      assert.deepEqual(pushes(), [started]);

      yield* passed(Duration.seconds(1));
      assert.deepEqual(pushes(), [
        started,
        [APNS_LIVE_ACTIVITY_EVENT.UPDATE, "New name", APNS_PRIORITY.CONSERVE_POWER],
      ]);
    }).pipe(
      Effect.provide(
        Layer.provideMerge(layer, Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      ),
    );
  });

  it.effect(
    "count changes within one second each go out at once, at high priority and with a later timestamp",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const owner = yield* openUser;
        const { phone } = yield* phoneOf(owner);
        const first = yield* runningAgent(owner, "First agent");
        const refreshed = refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
        yield* refreshed;
        yield* registerLiveActivityToken(
          yield* memberDb(owner),
          phone,
          LIVE_ACTIVITY_TOKEN.ACTIVITY,
          token(),
        );

        const second = yield* runningAgent(owner, "Second agent");
        yield* refreshed;
        yield* openInboxItem(owner, first.workspaceId, null, first.agentId, true);
        yield* refreshed;
        yield* first.settle;
        yield* second.settle;
        yield* refreshed;

        const pushes = activityPushes(sender.sent);
        const startedAt = Number(pushes[0]?.payload.aps.timestamp);

        assert.deepEqual(
          shownOn(sender.sent, ({ running, waiting }) => [running, waiting]),
          [
            [APNS_LIVE_ACTIVITY_EVENT.START, [1, 0]],
            [APNS_LIVE_ACTIVITY_EVENT.UPDATE, [2, 0]],
            [APNS_LIVE_ACTIVITY_EVENT.UPDATE, [2, 1]],
            [APNS_LIVE_ACTIVITY_EVENT.END, [0, 1]],
          ],
        );
        assert.deepEqual(
          pushes.map(({ payload, priority }) => [
            Number(payload.aps.timestamp) - startedAt,
            priority,
          ]),
          [0, 1, 2, 3].map((later) => [later, APNS_PRIORITY.IMMEDIATE]),
        );
      }).pipe(Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)));
    },
  );

  it.effect("while Apple keeps failing, a member's retries do not pile up", () => {
    let delivery: ApnsDelivery = APNS_DELIVERY.DELIVERED;
    const sender = recordingApnsSender(() => delivery);

    const { layer, passed } = followedDueChecks();

    return Effect.gen(function* () {
      const owner = yield* openUser;
      const { phone } = yield* phoneOf(owner);
      yield* runningAgent(owner, "First agent");
      yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
      yield* registerLiveActivityToken(
        yield* memberDb(owner),
        phone,
        LIVE_ACTIVITY_TOKEN.ACTIVITY,
        token(),
      );
      yield* runningAgent(owner, "Second agent");
      delivery = APNS_DELIVERY.FAILED;

      const refreshedLater = Effect.andThen(
        passed(Duration.seconds(45)),
        refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE),
      );

      for (let refresh = 0; refresh < 12; refresh += 1) yield* refreshedLater;
      const lastMinute = activityPushes(sender.sent).length;
      yield* passed(Duration.minutes(1));
      assert.equal(activityPushes(sender.sent).length - lastMinute, 1);
    }).pipe(
      Effect.provide(
        Layer.provideMerge(layer, Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
      ),
    );
  });

  it.effect(
    "the widget's push goes out at once for what needs you, and waits out 20 minutes for the working count",
    () => {
      const sender = recordingApnsSender();

      const widgetCounts = () =>
        sender.sent
          .filter((notification) => notification.pushType === APNS_PUSH_TYPE.BACKGROUND)
          .map((notification) => {
            const { aps, ...data } = notification.payload;

            const { running, waiting } = Schema.decodeUnknownSync(liveActivityContentStateSchema)(
              agentsPushStateOf(data),
            );

            assert.deepEqual(aps, { "content-available": 1, badge: waiting });

            return [running, waiting];
          });

      const { layer, passed } = followedDueChecks();

      return Effect.gen(function* () {
        const owner = yield* openUser;
        yield* phoneOf(owner);
        const first = yield* runningAgent(owner, "First agent");
        yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
        assert.deepEqual(widgetCounts(), [[1, 0]]);

        yield* passed(Duration.minutes(2));
        const second = yield* runningAgent(owner, "Second agent");
        yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
        assert.deepEqual(widgetCounts(), [[1, 0]]);

        yield* passed(Duration.minutes(2));
        yield* openInboxItem(owner, first.workspaceId, null, first.agentId, false);
        yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ASKED);
        assert.deepEqual(widgetCounts(), [[1, 0]]);

        yield* openInboxItem(owner, first.workspaceId, null, first.agentId, true);
        yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ASKED);
        assert.deepEqual(widgetCounts(), [
          [1, 0],
          [2, 1],
        ]);

        yield* passed(Duration.minutes(1));
        yield* second.settle;
        yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
        yield* passed(Duration.subtract(Duration.minutes(19), Duration.seconds(1)));
        assert.equal(widgetCounts().length, 2);

        yield* passed(Duration.seconds(1));
        assert.deepEqual(widgetCounts(), [
          [1, 0],
          [2, 1],
          [1, 1],
        ]);
      }).pipe(
        Effect.provide(
          Layer.provideMerge(layer, Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
        ),
      );
    },
  );

  it.effect("of a member's phones, only one set never to notify is pushed no widget state", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const owner = yield* openUser;
      const kept = yield* phoneOf(owner);
      const quiet = yield* phoneOf(owner);
      yield* setPushDeviceNotify(yield* memberDb(owner), quiet.phone, PUSH_NOTIFY.NEVER);
      yield* runningAgent(owner, "Agent at work");

      yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);

      assert.deepEqual(
        sender.sent
          .filter((notification) => notification.pushType === APNS_PUSH_TYPE.BACKGROUND)
          .map((notification) => notification.device.token),
        [kept.phone.token],
      );
    }).pipe(Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)));
  });

  it.effect(
    "a snoozed thread leaves the waiting count at once and comes back when its snooze ends",
    () => {
      const sender = recordingApnsSender();

      const waitingShown = () =>
        activityPushes(sender.sent).map((notification) => {
          const { aps } = notification.payload;

          return [aps.event, aps["content-state"]?.waiting];
        });

      const { layer, passed } = followedDueChecks();

      return Effect.gen(function* () {
        const owner = yield* openUser;
        const { phone } = yield* phoneOf(owner);
        const { agentId, workspaceId } = yield* runningAgent(owner, "Agent at work");
        const itemId = yield* openInboxItem(owner, workspaceId, null, agentId, true);
        yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
        yield* registerLiveActivityToken(
          yield* memberDb(owner),
          phone,
          LIVE_ACTIVITY_TOKEN.ACTIVITY,
          token(),
        );

        yield* passed(Duration.minutes(1));

        const snoozedUntil =
          (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.hours(1));

        yield* remindAsMember(yield* memberDb(owner), itemId, snoozedUntil);
        assert.deepEqual(waitingShown(), [
          [APNS_LIVE_ACTIVITY_EVENT.START, 1],
          [APNS_LIVE_ACTIVITY_EVENT.UPDATE, 0],
        ]);

        yield* passed(Duration.hours(1));
        assert.deepEqual(waitingShown(), [
          [APNS_LIVE_ACTIVITY_EVENT.START, 1],
          [APNS_LIVE_ACTIVITY_EVENT.UPDATE, 0],
          [APNS_LIVE_ACTIVITY_EVENT.UPDATE, 1],
        ]);
      }).pipe(
        Effect.provide(
          Layer.provideMerge(layer, Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
        ),
      );
    },
  );

  it.effect(
    "a refresh that pushed a state gone by the time it recorded it sends the standing state a second later, though another refresh moved its deadline later",
    () => {
      let meanwhile: Effect.Effect<void, never, DatabaseServices> | undefined;

      const sender = recordingApnsSender(() => {
        const changed = meanwhile;
        meanwhile = undefined;

        return changed === undefined
          ? APNS_DELIVERY.DELIVERED
          : Effect.as(changed, APNS_DELIVERY.DELIVERED);
      });

      const { layer, passed } = followedDueChecks();

      return Effect.gen(function* () {
        const owner = yield* openUser;
        const { phone } = yield* phoneOf(owner);
        yield* runningAgent(owner, "First agent");
        yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
        yield* registerLiveActivityToken(
          yield* memberDb(owner),
          phone,
          LIVE_ACTIVITY_TOKEN.ACTIVITY,
          token(),
        );

        yield* passed(Duration.minutes(1));
        const second = yield* runningAgent(owner, "Second agent");

        meanwhile = Effect.gen(function* () {
          yield* second.settle;
          yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
          const later = (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.hours(1));
          const [standing] = yield* listLiveActivityPhones(owner);
          assert.ok(standing);
          yield* recordLiveActivityRefreshDue(owner, standing.pushDeviceId, {
            read: standing.refreshDueAt,
            dueAt: new Date(later),
          });
        }).pipe(Effect.orDie);

        yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
        yield* passed(Duration.seconds(1));

        assert.deepEqual(
          shownOn(sender.sent, (state) => state.running),
          [
            [APNS_LIVE_ACTIVITY_EVENT.START, 1],
            [APNS_LIVE_ACTIVITY_EVENT.UPDATE, 2],
            [APNS_LIVE_ACTIVITY_EVENT.UPDATE, 1],
          ],
        );
      }).pipe(
        Effect.provide(
          Layer.provideMerge(layer, Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)),
        ),
      );
    },
  );

  it.effect("a task moved under another Manager regroups its running agent at once", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const owner = yield* openUser;
      const { phone } = yield* phoneOf(owner);
      const release = yield* openManager(owner, "Release desk");
      const triage = yield* openManager(owner, "Triage desk");

      const { taskId } = yield* runningAgent(owner, "Cut the release", {
        managerAgentId: release.id,
      });

      yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
      yield* registerLiveActivityToken(
        yield* memberDb(owner),
        phone,
        LIVE_ACTIVITY_TOKEN.ACTIVITY,
        token(),
      );
      yield* TestClock.adjust(Duration.minutes(1));

      const changed = yield* updateTaskCommitted(yield* memberDb(owner), taskId, {
        managerAgentId: triage.id,
      });

      yield* taskChangeSettled(deploymentSandboxDeletes, owner, Option.getOrThrow(changed));

      assert.deepEqual(shownOn(sender.sent, managerNames), [
        [APNS_LIVE_ACTIVITY_EVENT.START, ["Release desk"]],
        [APNS_LIVE_ACTIVITY_EVENT.UPDATE, ["Triage desk"]],
      ]);
    }).pipe(Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)));
  });

  it.effect(
    "a Manager's new name reaches a teammate whose agent works under it on their own task",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const maker = yield* openAccount;
        const teammate = yield* openAccount;
        const workspaceId = yield* openWorkspace(maker);
        yield* joinWorkspace(workspaceId, teammate);
        const { phone } = yield* phoneOf(teammate);
        const manager = yield* openManagerAgent(maker, workspaceId);

        const { id: taskId } = yield* createTask(teammate, {
          organizationId: workspaceId,
          name: "Fix the widget",
          managerAgentId: manager.id,
        });

        const worker = yield* agentOn(teammate, taskId, "Write the fix");
        yield* runningTurn(teammate, worker.conversationId);
        yield* refreshLiveActivity(teammate, LIVE_ACTIVITY_CAUSE.ROUTINE);
        yield* registerLiveActivityToken(
          yield* memberDb(teammate),
          phone,
          LIVE_ACTIVITY_TOKEN.ACTIVITY,
          token(),
        );
        yield* TestClock.adjust(Duration.minutes(1));

        yield* changedAgent(yield* memberDb(maker), manager, { title: "Ship desk" });

        assert.deepEqual(shownOn(sender.sent, managerNames).slice(1), [
          [APNS_LIVE_ACTIVITY_EVENT.UPDATE, ["Ship desk"]],
        ]);
      }).pipe(Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)));
    },
  );

  it.effect(
    "a task moved to a workspace its asker is not in ends the asker's activity at once",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const maker = yield* openAccount;
        const asker = yield* openAccount;
        const workspaceId = yield* openWorkspace(maker);
        const elsewhere = yield* openWorkspace(maker);
        yield* joinWorkspace(workspaceId, asker);
        const { phone } = yield* phoneOf(asker);
        const manager = yield* openManagerAgent(maker, workspaceId);
        yield* takeChatLine(manager, { member: asker, chatId: "d4d4d4d4", turnId: null });

        const originId = yield* recordOrigin({
          source: { kind: ORIGIN_KIND.MEMBER_MESSAGE, managerId: manager.id, chatId: "d4d4d4d4" },
          requesterUserId: asker,
        });

        const { id: taskId } = yield* createTask(maker, {
          organizationId: workspaceId,
          name: "Fix the widget",
        });

        const worker = yield* agentAsked(
          maker,
          { taskId, originId, startedBy: manager.id },
          "Write the fix",
        );

        yield* runningTurn(maker, worker.conversationId);
        yield* refreshLiveActivity(asker, LIVE_ACTIVITY_CAUSE.ASKED);
        yield* registerLiveActivityToken(
          yield* memberDb(asker),
          phone,
          LIVE_ACTIVITY_TOKEN.ACTIVITY,
          token(),
        );
        yield* TestClock.adjust(Duration.minutes(1));

        const changed = yield* updateTaskCommitted(yield* memberDb(maker), taskId, {
          organizationId: elsewhere,
        });

        yield* taskChangeSettled(deploymentSandboxDeletes, maker, Option.getOrThrow(changed));

        assert.deepEqual(
          shownOn(sender.sent, (state) => state.running),
          [
            [APNS_LIVE_ACTIVITY_EVENT.START, 1],
            [APNS_LIVE_ACTIVITY_EVENT.END, 0],
          ],
        );
      }).pipe(Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)));
    },
  );

  it.effect("a task marked done takes its threads out of the waiting count at once", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const owner = yield* openUser;
      const { phone } = yield* phoneOf(owner);
      const { agentId, taskId, workspaceId } = yield* runningAgent(owner, "Agent at work");
      yield* openInboxItem(owner, workspaceId, taskId, agentId, true);
      yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
      yield* registerLiveActivityToken(
        yield* memberDb(owner),
        phone,
        LIVE_ACTIVITY_TOKEN.ACTIVITY,
        token(),
      );
      yield* TestClock.adjust(Duration.minutes(1));

      const changed = yield* updateTaskCommitted(yield* memberDb(owner), taskId, {
        status: TASK_STATUS.DONE,
      });

      yield* taskChangeSettled(deploymentSandboxDeletes, owner, Option.getOrThrow(changed));

      assert.deepEqual(
        shownOn(sender.sent, (state) => state.waiting),
        [
          [APNS_LIVE_ACTIVITY_EVENT.START, 1],
          [APNS_LIVE_ACTIVITY_EVENT.UPDATE, 0],
        ],
      );
    }).pipe(Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)));
  });

  it.effect("an archived agent's threads leave the waiting count at once", () => {
    const sender = recordingApnsSender();

    return Effect.gen(function* () {
      const owner = yield* openUser;
      const { phone } = yield* phoneOf(owner);
      const { taskId, workspaceId } = yield* runningAgent(owner, "Agent at work");
      const idle = yield* agentOn(owner, taskId, "Idle agent");
      yield* (yield* runningTurn(owner, idle.conversationId)).settle;
      yield* openInboxItem(owner, workspaceId, taskId, idle.id, true);
      yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);
      yield* registerLiveActivityToken(
        yield* memberDb(owner),
        phone,
        LIVE_ACTIVITY_TOKEN.ACTIVITY,
        token(),
      );
      yield* TestClock.adjust(Duration.minutes(1));

      yield* archivedAgent(
        deploymentSandboxDeletes,
        storeWriter({ tools: CODER_TOOL_SET }),
        yield* memberDb(owner),
        Option.getOrThrow(yield* readAgent(owner, idle.id)),
        true,
        { by: AGENT_ARCHIVER.MEMBER, userId: owner },
      );

      assert.deepEqual(
        shownOn(sender.sent, (state) => state.waiting),
        [
          [APNS_LIVE_ACTIVITY_EVENT.START, 1],
          [APNS_LIVE_ACTIVITY_EVENT.UPDATE, 0],
        ],
      );
    }).pipe(Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)));
  });

  it.effect(
    "a thread an agent addresses to a teammate leaves the member it waited on at once",
    () => {
      const sender = recordingApnsSender();

      return Effect.gen(function* () {
        const maker = yield* openAccount;
        const teammate = yield* openAccount;
        const workspaceId = yield* openWorkspace(maker);
        yield* joinWorkspace(workspaceId, teammate);
        const { phone } = yield* phoneOf(maker);

        const { id: taskId } = yield* createTask(maker, {
          organizationId: workspaceId,
          name: "Fix the widget",
        });

        const agent = yield* agentOn(maker, taskId, "Write the fix");
        yield* runningTurn(maker, agent.conversationId);

        const poster = {
          userId: maker,
          taskId,
          agentId: agent.id,
          organizationId: workspaceId,
          conversationId: agent.conversationId,
        };

        const posted = (
          to: string,
          thread: {
            readonly title?: string;
            readonly ask?: { readonly type: typeof INBOX_ASK.ANSWER };
          },
        ) =>
          postToInbox(
            poster,
            unparsedWire({ to: person(to), key: "base", body: "Rebase onto main?", ...thread }),
            noSandbox,
            randomUUID(),
          );

        yield* posted(maker, { title: "Which base?", ask: { type: INBOX_ASK.ANSWER } });
        yield* registerLiveActivityToken(
          yield* memberDb(maker),
          phone,
          LIVE_ACTIVITY_TOKEN.ACTIVITY,
          token(),
        );
        yield* TestClock.adjust(Duration.minutes(1));

        yield* posted(teammate, {});

        assert.deepEqual(
          shownOn(sender.sent, (state) => state.waiting),
          [
            [APNS_LIVE_ACTIVITY_EVENT.START, 1],
            [APNS_LIVE_ACTIVITY_EVENT.UPDATE, 0],
          ],
        );
      }).pipe(Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)));
    },
  );

  it.effect(
    "the reconcile finds a member whose phone reported a running activity the service never armed",
    () => {
      const grace = Duration.toMillis(Duration.minutes(2));

      return Effect.gen(function* () {
        const owner = yield* openUser;
        const phone = { token: token(), environment: PUSH_ENVIRONMENT.SANDBOX };
        yield* registerPushDevice(yield* memberDb(owner), { ...phone, bundleId: BUNDLE_ID });
        const reported = yield* Clock.currentTimeMillis;
        yield* registerLiveActivityToken(
          yield* memberDb(owner),
          phone,
          LIVE_ACTIVITY_TOKEN.ACTIVITY,
          token(),
        );

        const overdueOwned = (now: number) =>
          Effect.map(liveActivityDueCheck.overdue(now, grace, 1_000), (items) =>
            items.filter((item) => item.id === owner),
          );

        assert.deepEqual(yield* overdueOwned(reported + grace - 1), []);
        assert.deepEqual(yield* overdueOwned(reported + grace), [{ id: owner, dueAt: reported }]);
      }).pipe(Effect.provide(Layer.mergeAll(noNetwork, memorySandbox().layer)));
    },
  );

  it.effect(
    "the reconcile finds a member whose activity was due for rotation past the grace",
    () => {
      const sender = recordingApnsSender();
      const rotatesAfter = Duration.toMillis(Duration.minutes(7 * 60 + 45));
      const grace = Duration.toMillis(Duration.minutes(2));

      const overdueOwned = (owner: string, now: number) =>
        Effect.map(liveActivityDueCheck.overdue(now, grace, 1_000), (items) =>
          items.filter((item) => item.id === owner),
        );

      return Effect.gen(function* () {
        const rotation = (yield* Clock.currentTimeMillis) + rotatesAfter;
        const owner = yield* openUser;
        yield* phoneOf(owner);
        yield* runningAgent(owner, "Long agent");
        yield* refreshLiveActivity(owner, LIVE_ACTIVITY_CAUSE.ROUTINE);

        assert.deepEqual(yield* overdueOwned(owner, rotation + grace - 1), []);
        assert.deepEqual(yield* overdueOwned(owner, rotation + grace), [
          { id: owner, dueAt: rotation },
        ]);
      }).pipe(Effect.provide(Layer.mergeAll(sender.layer, noNetwork, memorySandbox().layer)));
    },
  );
});
