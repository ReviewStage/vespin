import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { INBOX_MESSAGE_AUTHOR, INBOX_STATUS } from "@repo/features/inbox-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { EXPERIMENT } from "@repo/settings";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { inboxItem } from "../../schemas/inbox.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { messages, turns } from "../../schemas/storage.js";
import { task } from "../../schemas/task.js";
import { workspaceExperiment } from "../../schemas/workspace-experiment.js";
import { MESSAGE_SENDER } from "../../storage-vocabulary.js";
import {
  getTestDB,
  openChiefOfStaff,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
} from "../../testing/index.js";
import {
  claimedStallEscalation,
  claimedStallNudge,
  quietTaskNudgeKey,
  quietTasks,
  unansweredStalls,
} from "../task-stalls.js";
import { createTask } from "../task-store.js";

const SWITCHED_ON = new Date("2026-12-10T12:00:00Z");

const MINUTE = 60_000;

const HOUR = 60 * MINUTE;

const at = (ms: number) => new Date(SWITCHED_ON.getTime() + ms);

const QUIET_FOR = 30 * MINUTE;

const UNANSWERED_FOR = 4 * HOUR;

let seq = 0;

const openSwitchedOnWorkspace = Effect.gen(function* () {
  const db = yield* Database;
  const owner = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: owner, name: "Test User", email: `${owner}@app.test` });
  const organizationId = yield* openWorkspace(owner);
  yield* db.insert(workspaceExperiment).values({
    organizationId,
    experiment: EXPERIMENT.QUIET_TASK_NUDGES,
    on: true,
    changedBy: owner,
    changedAt: SWITCHED_ON,
  });

  return { owner, organizationId };
});

const openQuietTaskIn = (workspace: { readonly owner: string; readonly organizationId: string }) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const { owner, organizationId } = workspace;
    const { id: taskId } = yield* createTask(owner, { organizationId, name: "Flaky tests" });
    yield* db.update(task).set({ status: TASK_STATUS.IN_PROGRESS }).where(eq(task.id, taskId));
    const agentId = yield* openTaskAgent(owner, organizationId, taskId);

    const [agent] = yield* db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    if (agent === undefined) return yield* Effect.die("the agent just written is gone");

    return { owner, organizationId, taskId, agentId, conversationId: agent.conversationId };
  });

const openQuietTask = Effect.flatMap(openSwitchedOnWorkspace, openQuietTaskIn);

interface TurnLine {
  readonly senderAgentId?: string;
  readonly clientId?: string;
}

const turnFrom = (
  target: { readonly owner: string; readonly conversationId: string },
  sender: typeof MESSAGE_SENDER.MEMBER | typeof MESSAGE_SENDER.APP | typeof MESSAGE_SENDER.AGENT,
  queued: Date,
  settled: Date,
  line: TurnLine = {},
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [turn] = yield* db
      .insert(turns)
      .values({
        userId: target.owner,
        conversationId: target.conversationId,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.SETTLED,
        queuedAt: queued,
        startedAt: queued,
        settledAt: settled,
      })
      .returning({ id: turns.id });

    if (turn === undefined) return yield* Effect.die("the turn was not written");
    seq += 1;
    yield* db.insert(messages).values({
      userId: target.owner,
      conversationId: target.conversationId,
      seq,
      turnId: turn.id,
      clientId: line.clientId ?? randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: "Carry on." }],
      metadata: { channel: MESSAGE_CHANNEL.TYPED },
      placedAt: queued,
      finishedAt: queued,
      sender,
      senderUserId: sender === MESSAGE_SENDER.MEMBER ? target.owner : null,
      senderAgentId: line.senderAgentId ?? null,
    });

    return turn.id;
  });

const managerSaid = (manager: { readonly id: string }, turnId: string, now: Date) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [said] = yield* db
      .insert(inboxMessage)
      .values({
        agentId: manager.id,
        chatId: randomUUID(),
        author: INBOX_MESSAGE_AUTHOR.AGENT,
        authorName: "Manager",
        text: "It waits on a review.",
        turnId,
        createdAt: now,
      })
      .returning({ id: inboxMessage.id });

    if (said === undefined) return yield* Effect.die("the chat message was not written");

    return said.id;
  });

const managerAsked = (
  workspace: { readonly owner: string; readonly organizationId: string },
  manager: { readonly id: string },
  turnId: string,
  now: Date,
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const askId = yield* managerSaid(manager, turnId, now);

    const [item] = yield* db
      .insert(inboxItem)
      .values({
        userId: workspace.owner,
        taskId: null,
        organizationId: workspace.organizationId,
        agentId: manager.id,
        key: askId,
        revision: 1,
        version: 5,
        title: "Which base?",
        needsReply: true,
        status: INBOX_STATUS.OPEN,
        postedAt: now,
        updatedAt: now,
        openAskMessageId: askId,
      })
      .returning({ id: inboxItem.id });

    if (item === undefined) return yield* Effect.die("the ask was not written");

    return item.id;
  });

const quietAt = (taskId: string, now: Date) =>
  Effect.map(quietTasks(now, 100), (rows) => rows.filter((row) => row.taskId === taskId));

const unansweredAt = (taskId: string, now: Date) =>
  Effect.map(
    unansweredStalls(
      new Date(now.getTime() - UNANSWERED_FOR),
      new Date(now.getTime() - QUIET_FOR),
      100,
    ),
    (rows) => rows.filter((row) => row.taskId === taskId),
  );

const nudgedAt = (taskId: string, now: Date) =>
  Effect.gen(function* () {
    const [quiet] = yield* quietAt(taskId, now);

    if (quiet === undefined) return yield* Effect.die("the task is not quiet");

    return yield* claimedStallNudge(quiet, now);
  });

it.layer(getTestDB())("a quiet In progress task", (it) => {
  it.effect("is nudged once a stall, and again only after a line from outside starts a turn", () =>
    Effect.gen(function* () {
      const opened = yield* openQuietTask;
      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(-2 * HOUR), at(-HOUR));

      assert.deepEqual(yield* quietAt(opened.taskId, at(HOUR)), []);

      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(HOUR), at(2 * HOUR));

      assert.deepEqual(yield* quietAt(opened.taskId, at(2 * HOUR + 20 * MINUTE)), []);
      const quiet = yield* quietAt(opened.taskId, at(2 * HOUR + 31 * MINUTE));

      assert.deepEqual(
        quiet.map((row) => [row.ownerAgentId, row.ownerIsManager]),
        [[opened.agentId, false]],
      );
      assert.equal(yield* nudgedAt(opened.taskId, at(2 * HOUR + 31 * MINUTE)), true);

      yield* turnFrom(
        opened,
        MESSAGE_SENDER.APP,
        at(2 * HOUR + 31 * MINUTE),
        at(2 * HOUR + 32 * MINUTE),
      );

      assert.deepEqual(yield* quietAt(opened.taskId, at(5 * HOUR)), []);

      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(5 * HOUR), at(5 * HOUR + MINUTE));

      assert.equal(yield* nudgedAt(opened.taskId, at(7 * HOUR + 2 * MINUTE)), true);
    }),
  );

  it.effect("is held while its agent's Manager waits on an ask it posted for it", () =>
    Effect.gen(function* () {
      const workspace = yield* openSwitchedOnWorkspace;
      const asking = yield* openQuietTaskIn(workspace);
      const other = yield* openQuietTaskIn(workspace);
      const manager = yield* openManagerAgent(workspace.owner, workspace.organizationId);
      yield* turnFrom(asking, MESSAGE_SENDER.MEMBER, at(HOUR), at(2 * HOUR));
      yield* turnFrom(other, MESSAGE_SENDER.MEMBER, at(HOUR), at(2 * HOUR));

      const managerTurn = yield* turnFrom(
        { owner: workspace.owner, conversationId: manager.conversationId },
        MESSAGE_SENDER.AGENT,
        at(2 * HOUR),
        at(2 * HOUR + MINUTE),
        { senderAgentId: asking.agentId },
      );

      const askId = yield* managerAsked(workspace, manager, managerTurn, at(2 * HOUR));

      assert.deepEqual(yield* quietAt(asking.taskId, at(3 * HOUR)), []);
      assert.equal((yield* quietAt(other.taskId, at(3 * HOUR))).length, 1);

      const db = yield* Database;
      yield* db
        .update(inboxItem)
        .set({ status: INBOX_STATUS.ANSWERED, openAskMessageId: null })
        .where(eq(inboxItem.id, askId));

      assert.equal((yield* quietAt(asking.taskId, at(3 * HOUR))).length, 1);
    }),
  );

  it.effect(
    "is not escalated once its Manager answers the nudge, and is nudged again after a longer wait",
    () =>
      Effect.gen(function* () {
        const workspace = yield* openSwitchedOnWorkspace;
        const opened = yield* openQuietTaskIn(workspace);
        const manager = yield* openManagerAgent(workspace.owner, workspace.organizationId);
        yield* openChiefOfStaff(workspace.owner, workspace.organizationId);
        const db = yield* Database;
        yield* db
          .update(task)
          .set({ managerAgentId: manager.id })
          .where(eq(task.id, opened.taskId));
        yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(HOUR), at(2 * HOUR));
        const nudge = at(3 * HOUR);
        const [quiet] = yield* quietAt(opened.taskId, nudge);

        assert.deepEqual(
          [quiet?.ownerAgentId, quiet?.ownerIsManager, quiet?.nudges],
          [manager.id, true, 0],
        );
        assert.equal(yield* nudgedAt(opened.taskId, nudge), true);

        const nudgeTurn = yield* turnFrom(
          { owner: workspace.owner, conversationId: manager.conversationId },
          MESSAGE_SENDER.APP,
          nudge,
          at(3 * HOUR + MINUTE),
          { clientId: sentLineId(quietTaskNudgeKey(opened.taskId, nudge)) },
        );

        yield* managerSaid(manager, nudgeTurn, at(3 * HOUR + MINUTE));

        assert.deepEqual(yield* unansweredAt(opened.taskId, at(8 * HOUR)), []);
        assert.deepEqual(yield* quietAt(opened.taskId, at(4 * HOUR)), []);

        const [again] = yield* quietAt(opened.taskId, at(5 * HOUR + MINUTE));

        assert.deepEqual([again?.nudges, again?.quietSince.getTime()], [1, nudge.getTime()]);
        assert.equal(yield* nudgedAt(opened.taskId, at(5 * HOUR + MINUTE)), true);
        assert.equal((yield* unansweredAt(opened.taskId, at(9 * HOUR + 2 * MINUTE))).length, 1);
      }),
  );

  it.effect("is told to the Chief of Staff once, 4 hours after an unanswered nudge", () =>
    Effect.gen(function* () {
      const opened = yield* openQuietTask;
      const chief = yield* openChiefOfStaff(opened.owner, opened.organizationId);
      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(HOUR), at(2 * HOUR));
      yield* nudgedAt(opened.taskId, at(3 * HOUR));

      assert.deepEqual(yield* unansweredAt(opened.taskId, at(6 * HOUR)), []);
      const unanswered = yield* unansweredAt(opened.taskId, at(7 * HOUR));

      assert.deepEqual(
        unanswered.map((row) => [row.chiefOfStaffId, row.nudgedAgentId, row.nudgedAt.getTime()]),
        [[chief.id, opened.agentId, at(3 * HOUR).getTime()]],
      );

      const [stall] = unanswered;

      if (stall === undefined) return yield* Effect.die("the stall was not read");

      assert.equal(yield* claimedStallEscalation(stall, at(7 * HOUR)), true);
      assert.equal(yield* claimedStallEscalation(stall, at(7 * HOUR + MINUTE)), false);
      assert.deepEqual(yield* unansweredAt(opened.taskId, at(9 * HOUR)), []);
    }),
  );

  it.effect("leaves a newer stall unescalated when an escalation read before it lands late", () =>
    Effect.gen(function* () {
      const opened = yield* openQuietTask;
      yield* openChiefOfStaff(opened.owner, opened.organizationId);
      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(HOUR), at(2 * HOUR));
      yield* nudgedAt(opened.taskId, at(3 * HOUR));
      const [stale] = yield* unansweredAt(opened.taskId, at(7 * HOUR));

      if (stale === undefined) return yield* Effect.die("the stall was not read");
      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(7 * HOUR), at(7 * HOUR + MINUTE));
      yield* nudgedAt(opened.taskId, at(9 * HOUR + 2 * MINUTE));

      assert.equal(yield* claimedStallEscalation(stale, at(9 * HOUR + 2 * MINUTE)), false);
      assert.equal((yield* unansweredAt(opened.taskId, at(13 * HOUR + 3 * MINUTE))).length, 1);
    }),
  );
});
