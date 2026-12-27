import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { runAsSystem } from "@repo/database/core/scoped-db";
import { ATTACHMENT_BLOB_PURGE_NUDGE } from "@repo/database/models/attachment-blob-tombstones";
import { DUE_CHECK_KIND, type DueCheckKind } from "@repo/database/models/due-checks";
import {
  agentBootTable,
  agentSandboxTable,
  agentSessionSandboxTable,
  agentTable,
  agentWakeupTable,
  attachmentBlobTombstone,
  chiefOfStaffRound,
  device,
  heldPush,
  hostSandboxTable,
  inboxItem,
  inboxMessage,
  laterItem,
  liveActivity,
  machineCommandDeviceListener,
  pushDevice,
  task,
  turns,
} from "@repo/database/schemas";
import { CLOSE_NOTICE } from "@repo/database/storage-vocabulary";
import {
  getTestDB,
  hostSandboxOn,
  openAccount,
  openAgentConversation,
  openHost,
  openManagerAgent,
  openWorkspace,
} from "@repo/database/testing";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { INBOX_MESSAGE_AUTHOR, INBOX_STATUS } from "@repo/features/inbox-wire";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { PUSH_ENVIRONMENT } from "@repo/features/push-device-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Duration, Effect, Layer } from "effect";
import { posthogConfigured, posthogServing } from "../testing/posthog-flags.js";
import { DUE_CHECK } from "./due-check-bounds.js";
import { DUE_CHECK_HANDLERS } from "./due-check-handlers.js";

const turnNudges = posthogServing(FEATURE_FLAG.QUIET_TASK_NUDGES);

const NOW = Date.parse("2026-12-14T12:00:00Z");

const MINUTE = 60_000;

const DAY = 24 * 60 * MINUTE;

const PAST = new Date(NOW - 30 * MINUTE);

const openAgent = Effect.gen(function* () {
  const db = yield* Database;
  const userId = yield* openAccount;
  const organizationId = yield* openWorkspace(userId);
  const conversationId = yield* openAgentConversation(userId, organizationId);

  const [agent] = yield* db
    .select({ id: agentTable.id, taskId: agentTable.taskId })
    .from(agentTable)
    .where(eq(agentTable.conversationId, conversationId));

  if (agent?.taskId == null) return yield* Effect.die("the agent just written is on no task");

  return { userId, organizationId, conversationId, agentId: agent.id, taskId: agent.taskId };
});

const openTurn = (values: Partial<typeof turns.$inferInsert>) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const agent = yield* openAgent;
    const id = randomUUID();
    yield* db.insert(turns).values({
      id,
      userId: agent.userId,
      conversationId: agent.conversationId,
      origin: TURN_ORIGIN.TYPED,
      status: TURN_STATUS.RUNNING,
      ...values,
    });

    return { ...agent, id };
  });

const openSeenHost = Effect.gen(function* () {
  const db = yield* Database;
  const host = yield* openHost(yield* openAccount);
  const stale = new Date(NOW - DAY);
  yield* db.update(device).set({ lastSeenAt: stale }).where(eq(device.id, host.deviceId));
  yield* db
    .insert(machineCommandDeviceListener)
    .values({ deviceId: host.deviceId, seenAt: stale })
    .onConflictDoUpdate({ target: machineCommandDeviceListener.deviceId, set: { seenAt: stale } });

  return host;
});

const openSandbox = (
  sandbox: Partial<typeof agentSandboxTable.$inferInsert>,
  session: Partial<typeof agentSessionSandboxTable.$inferInsert>,
) =>
  Effect.gen(function* () {
    const { agentId } = yield* openAgent;
    const sandboxName = `sandbox-${randomUUID()}`;
    const sessionId = `session-${randomUUID()}`;
    yield* Database.use((db) =>
      db.insert(agentSandboxTable).values({ sandboxName, agentId, usedAt: PAST, ...sandbox }),
    );
    yield* Database.use((db) =>
      db.insert(agentSessionSandboxTable).values({
        sessionId,
        agentId,
        provider: MEMORY_PROVIDER,
        instanceId: sandboxName,
        recordedAt: PAST,
        ...session,
      }),
    );

    return { sandboxName, sessionId };
  });

const OVERDUE_ROW = {
  [DUE_CHECK_KIND.TURN_DEADLINE]: Effect.map(openTurn({ leaseUntil: PAST }), ({ id }) => id),
  [DUE_CHECK_KIND.WAITED_TURN]: Effect.map(openTurn({ waitsUntil: PAST }), ({ id }) => id),
  [DUE_CHECK_KIND.AGENT_BOOT]: Effect.gen(function* () {
    const { agentId } = yield* openAgent;
    yield* Database.use((db) =>
      db
        .insert(agentBootTable)
        .values({ agentId, phase: BOOT_PHASE.STARTING, phaseAt: PAST, deadlineAt: PAST }),
    );

    return agentId;
  }),
  [DUE_CHECK_KIND.AGENT_WAKEUP]: Effect.gen(function* () {
    const { agentId } = yield* openAgent;
    const id = randomUUID();
    yield* Database.use((db) =>
      db.insert(agentWakeupTable).values({ id, agentId, prompt: "Read the checks", dueAt: PAST }),
    );

    return id;
  }),
  [DUE_CHECK_KIND.HOST_AWAY]: Effect.map(openSeenHost, ({ deviceId }) => deviceId),
  [DUE_CHECK_KIND.COMMANDS_AWAY]: Effect.map(openSeenHost, ({ deviceId }) => deviceId),
  [DUE_CHECK_KIND.LIVE_ACTIVITY]: Effect.gen(function* () {
    const userId = yield* openAccount;
    const id = randomUUID();
    yield* Database.use((db) =>
      db.insert(pushDevice).values({
        id,
        userId,
        token: id,
        environment: PUSH_ENVIRONMENT.SANDBOX,
        bundleId: "app.test",
        lastSeenAt: PAST,
      }),
    );
    yield* Database.use((db) =>
      db.insert(liveActivity).values({ pushDeviceId: id, refreshDueAt: PAST }),
    );

    return userId;
  }),
  [DUE_CHECK_KIND.HELD_PUSH]: Effect.gen(function* () {
    const { userId, agentId } = yield* openAgent;
    yield* Database.use((db) =>
      db.insert(heldPush).values({ userId, agentId, turnId: randomUUID(), heldAt: PAST }),
    );

    return userId;
  }),
  [DUE_CHECK_KIND.ATTACHMENT_BLOB_PURGE]: Effect.as(
    Database.use((db) =>
      db
        .insert(attachmentBlobTombstone)
        .values({ key: `attachments/${randomUUID()}`, createdAt: PAST }),
    ),
    ATTACHMENT_BLOB_PURGE_NUDGE.ID,
  ),
  [DUE_CHECK_KIND.LATER_REMINDER]: Effect.gen(function* () {
    const userId = yield* openAccount;
    const manager = yield* openManagerAgent(userId);
    const messageId = randomUUID();
    yield* Database.use((db) =>
      db.insert(inboxMessage).values({
        id: messageId,
        agentId: manager.id,
        chatId: randomUUID(),
        author: INBOX_MESSAGE_AUTHOR.MEMBER,
        authorName: "Test User",
        text: "Ship it",
        createdAt: PAST,
      }),
    );
    yield* Database.use((db) =>
      db.insert(laterItem).values({
        userId,
        subjectKind: LATER_SUBJECT.MESSAGE,
        messageId,
        savedAt: PAST,
        remindAt: PAST,
      }),
    );

    return userId;
  }),
  [DUE_CHECK_KIND.INBOX_CLOSE_NOTICE]: Effect.gen(function* () {
    const { userId, organizationId, agentId, taskId } = yield* openAgent;
    const id = randomUUID();
    yield* Database.use((db) =>
      db.insert(inboxItem).values({
        id,
        userId,
        organizationId,
        agentId,
        taskId,
        key: "invite-copy",
        revision: 1,
        version: 1,
        title: "What should the invitation email say?",
        needsReply: true,
        status: INBOX_STATUS.CLOSED,
        answerKey: randomUUID(),
        closedBy: userId,
        closeNotice: CLOSE_NOTICE.HELD,
        postedAt: PAST,
        settledAt: PAST,
        updatedAt: PAST,
      }),
    );

    return id;
  }),
  [DUE_CHECK_KIND.QUIET_TASK]: Effect.gen(function* () {
    const settledAt = new Date(NOW - 60 * MINUTE);

    const { userId, taskId } = yield* openTurn({
      status: TURN_STATUS.SETTLED,
      settledAt,
    });

    turnNudges(userId, true);
    yield* Database.use((db) =>
      db
        .update(task)
        .set({ status: TASK_STATUS.IN_PROGRESS, assigneeId: userId })
        .where(eq(task.id, taskId)),
    );

    return taskId;
  }),
  [DUE_CHECK_KIND.HOST_VM_IDLE]: Effect.gen(function* () {
    const host = yield* openHost(yield* openAccount);
    const sandbox = hostSandboxOn(host, {});
    yield* Database.use((db) =>
      db
        .update(device)
        .set({ lastSeenAt: new Date(NOW) })
        .where(eq(device.id, host.deviceId)),
    );
    yield* Database.use((db) => db.insert(hostSandboxTable).values(sandbox));

    return sandbox.name;
  }),
  [DUE_CHECK_KIND.CHIEF_OF_STAFF_ROUND]: Effect.gen(function* () {
    const { userId, agentId } = yield* openAgent;
    yield* Database.use((db) =>
      db.insert(chiefOfStaffRound).values({ agentId, userId, nextRoundAt: PAST }),
    );

    return agentId;
  }),
  [DUE_CHECK_KIND.SANDBOX_IDLE]: Effect.map(openSandbox({}, {}), ({ sandboxName }) => sandboxName),
  [DUE_CHECK_KIND.SANDBOX_SNAPSHOT]: Effect.map(
    openSandbox({}, { takingSince: PAST, takingSource: "source" }),
    ({ sessionId }) => sessionId,
  ),
  [DUE_CHECK_KIND.SANDBOX_SAVE]: Effect.map(
    openSandbox({}, { snapshotAt: PAST }),
    ({ sandboxName }) => sandboxName,
  ),
  [DUE_CHECK_KIND.SANDBOX_DELETE]: Effect.map(
    openSandbox({ deletePendingSince: PAST }, {}),
    ({ sandboxName }) => sandboxName,
  ),
} satisfies Record<
  Exclude<
    DueCheckKind,
    typeof DUE_CHECK_KIND.UNQUEUED_PULL_REQUEST | typeof DUE_CHECK_KIND.WORKFLOW_START
  >,
  Effect.Effect<string, unknown, unknown>
>;

it.layer(getTestDB())("under the due checks' system handle", (it) => {
  for (const [kind, overdueRow] of Object.entries(OVERDUE_ROW)) {
    it.effect(`the ${kind} check still finds its overdue row`, () =>
      Effect.gen(function* () {
        const id = yield* overdueRow;

        // SAFETY: OVERDUE_ROW's keys are due-check kinds.
        const overdue = yield* DUE_CHECK_HANDLERS[kind as DueCheckKind]
          .overdue(NOW, 0, 1_000)
          .pipe(runAsSystem(DUE_CHECK.TOPIC));

        expect(overdue.map((item) => item.id)).toContain(id);
      }).pipe(
        Effect.provide(
          Layer.mergeAll(
            noNetwork,
            memorySandbox({}, { pausedSavedAfter: Duration.minutes(5) }).layer,
            posthogConfigured,
          ),
        ),
      ),
    );
  }
});
