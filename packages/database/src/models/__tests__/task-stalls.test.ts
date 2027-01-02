import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { INBOX_MESSAGE_AUTHOR, INBOX_STATUS } from "@repo/features/inbox-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { eq } from "drizzle-orm";
import { Effect, Schema } from "effect";
import { Database } from "../../core/query.js";
import { agentTable } from "../../schemas/agent.js";
import { user } from "../../schemas/auth.js";
import { inboxItem } from "../../schemas/inbox.js";
import { inboxMessage } from "../../schemas/inbox-message.js";
import { conversations, messages, turns } from "../../schemas/storage.js";
import { task } from "../../schemas/task.js";
import { MESSAGE_SENDER } from "../../storage-vocabulary.js";
import { TaskStallStateSchema } from "../../task-stall-state.js";
import {
  createTask,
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

const STARTED = new Date("2026-12-10T12:00:00Z");

const MINUTE = 60_000;

const HOUR = 60 * MINUTE;

const at = (ms: number) => new Date(STARTED.getTime() + ms);

const QUIET_FOR = 30 * MINUTE;

const UNANSWERED_FOR = 4 * HOUR;

let seq = 0;

const openOwnedWorkspace = Effect.gen(function* () {
  const db = yield* Database;
  const owner = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: owner, name: "Test User", email: `${owner}@app.test` });
  const organizationId = yield* openWorkspace(owner);

  return { owner, organizationId };
});

const conversationOf = (agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [agent] = yield* db
      .select({ conversationId: agentTable.conversationId })
      .from(agentTable)
      .where(eq(agentTable.id, agentId));

    if (agent === undefined) return yield* Effect.die("the agent just written is gone");

    return agent.conversationId;
  });

const openQuietTaskIn = (workspace: { readonly owner: string; readonly organizationId: string }) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const { owner, organizationId } = workspace;
    const { id: taskId } = yield* createTask(owner, { organizationId, name: "Flaky tests" });
    yield* db
      .update(task)
      .set({ status: TASK_STATUS.IN_PROGRESS, assigneeId: owner })
      .where(eq(task.id, taskId));
    const agentId = yield* openTaskAgent(owner, organizationId, taskId);
    const conversationId = yield* conversationOf(agentId);

    return { owner, organizationId, taskId, agentId, conversationId };
  });

const openQuietTask = Effect.flatMap(openOwnedWorkspace, openQuietTaskIn);

interface TurnLine {
  readonly senderAgentId?: string;
  readonly clientId?: string;
}

type LineSender =
  | typeof MESSAGE_SENDER.MEMBER
  | typeof MESSAGE_SENDER.APP
  | typeof MESSAGE_SENDER.AGENT;

interface Conversation {
  readonly owner: string;
  readonly conversationId: string;
}

const lineIn = (
  target: Conversation,
  turnId: string,
  sender: LineSender,
  placed: Date,
  line: TurnLine = {},
) =>
  Effect.gen(function* () {
    const db = yield* Database;
    seq += 1;
    yield* db.insert(messages).values({
      userId: target.owner,
      conversationId: target.conversationId,
      seq,
      turnId,
      clientId: line.clientId ?? randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: "Carry on." }],
      metadata: { channel: MESSAGE_CHANNEL.TYPED },
      placedAt: placed,
      finishedAt: placed,
      sender,
      senderUserId: sender === MESSAGE_SENDER.MEMBER ? target.owner : null,
      senderAgentId: line.senderAgentId ?? null,
    });
  });

const turnFrom = (
  target: Conversation,
  sender: LineSender,
  queued: Date,
  settled: Date | null,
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
        status: settled === null ? TURN_STATUS.RUNNING : TURN_STATUS.SETTLED,
        queuedAt: queued,
        startedAt: queued,
        settledAt: settled,
      })
      .returning({ id: turns.id });

    if (turn === undefined) return yield* Effect.die("the turn was not written");
    yield* lineIn(target, turn.id, sender, queued, line);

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

const stallStateOf = (taskId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [row] = yield* db
      .select({ stallState: task.stallState })
      .from(task)
      .where(eq(task.id, taskId));

    return row?.stallState;
  });

it.layer(getTestDB())("a quiet In progress task", (it) => {
  it.effect("is nudged once a stall, and again only after a line from outside starts a turn", () =>
    Effect.gen(function* () {
      const opened = yield* openQuietTask;
      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(-2 * HOUR), at(-HOUR));

      expect(yield* quietAt(opened.taskId, at(HOUR))).toEqual([]);

      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(HOUR), at(2 * HOUR));

      expect(yield* quietAt(opened.taskId, at(2 * HOUR + 20 * MINUTE))).toEqual([]);
      const quiet = yield* quietAt(opened.taskId, at(2 * HOUR + 31 * MINUTE));

      expect(quiet.map((row) => [row.ownerAgentId, row.ownerIsManager])).toEqual([
        [opened.agentId, false],
      ]);
      expect(yield* nudgedAt(opened.taskId, at(2 * HOUR + 31 * MINUTE))).toBe(true);

      yield* turnFrom(
        opened,
        MESSAGE_SENDER.APP,
        at(2 * HOUR + 31 * MINUTE),
        at(2 * HOUR + 32 * MINUTE),
      );

      expect(yield* quietAt(opened.taskId, at(5 * HOUR))).toEqual([]);

      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(5 * HOUR), at(5 * HOUR + MINUTE));

      expect(yield* nudgedAt(opened.taskId, at(7 * HOUR + 2 * MINUTE))).toBe(true);
    }),
  );

  it.effect("nudges the coder whose turn ended last, whichever was written to last", () =>
    Effect.gen(function* () {
      const first = yield* openQuietTask;
      const { owner, organizationId, taskId } = first;
      const lastId = yield* openTaskAgent(owner, organizationId, taskId);
      const last = { owner, conversationId: yield* conversationOf(lastId) };
      const unstarted = yield* conversationOf(yield* openTaskAgent(owner, organizationId, taskId));
      yield* turnFrom(last, MESSAGE_SENDER.MEMBER, at(HOUR), at(3 * HOUR));
      yield* turnFrom(first, MESSAGE_SENDER.MEMBER, at(2 * HOUR), at(2 * HOUR + MINUTE));

      const db = yield* Database;
      yield* Effect.forEach(
        [
          [last.conversationId, at(HOUR)],
          [first.conversationId, at(2 * HOUR)],
          [unstarted, at(3 * HOUR)],
        ] as const,
        ([id, lastActivityAt]) =>
          db.update(conversations).set({ lastActivityAt }).where(eq(conversations.id, id)),
      );

      const quiet = yield* quietAt(taskId, at(4 * HOUR));

      expect(quiet.map((row) => row.ownerAgentId)).toEqual([lastId]);
    }),
  );

  it.effect("is held while its agent's Manager waits on an ask it posted for it", () =>
    Effect.gen(function* () {
      const workspace = yield* openOwnedWorkspace;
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

      yield* lineIn(
        { owner: workspace.owner, conversationId: manager.conversationId },
        managerTurn,
        MESSAGE_SENDER.AGENT,
        at(2 * HOUR + MINUTE),
        { senderAgentId: other.agentId },
      );

      expect(yield* quietAt(asking.taskId, at(3 * HOUR))).toEqual([]);
      expect((yield* quietAt(other.taskId, at(3 * HOUR))).length).toBe(1);

      const db = yield* Database;
      yield* db
        .update(inboxItem)
        .set({ status: INBOX_STATUS.ANSWERED, openAskMessageId: null })
        .where(eq(inboxItem.id, askId));

      expect((yield* quietAt(asking.taskId, at(3 * HOUR))).length).toBe(1);
    }),
  );

  it.effect(
    "is not escalated once its Manager answers the nudge, and is nudged again after a longer wait",
    () =>
      Effect.gen(function* () {
        const workspace = yield* openOwnedWorkspace;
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

        expect([quiet?.ownerAgentId, quiet?.ownerIsManager, quiet?.nudges]).toEqual([
          manager.id,
          true,
          0,
        ]);
        expect(yield* nudgedAt(opened.taskId, nudge)).toBe(true);

        const managerChat = { owner: workspace.owner, conversationId: manager.conversationId };

        const nudgeTurn = yield* turnFrom(
          managerChat,
          MESSAGE_SENDER.MEMBER,
          at(3 * HOUR - 10 * MINUTE),
          null,
        );

        yield* managerSaid(manager, nudgeTurn, at(3 * HOUR - 5 * MINUTE));
        yield* lineIn(managerChat, nudgeTurn, MESSAGE_SENDER.APP, nudge, {
          clientId: sentLineId(quietTaskNudgeKey(opened.taskId, nudge)),
        });

        expect((yield* unansweredAt(opened.taskId, at(7 * HOUR + MINUTE))).length).toBe(1);

        yield* managerSaid(manager, nudgeTurn, at(3 * HOUR + MINUTE));

        expect(yield* unansweredAt(opened.taskId, at(8 * HOUR))).toEqual([]);
        expect(yield* quietAt(opened.taskId, at(5 * HOUR + MINUTE))).toEqual([]);

        yield* db
          .update(turns)
          .set({ status: TURN_STATUS.SETTLED, settledAt: at(3 * HOUR + 2 * MINUTE) })
          .where(eq(turns.id, nudgeTurn));

        expect(yield* quietAt(opened.taskId, at(4 * HOUR))).toEqual([]);

        const [again] = yield* quietAt(opened.taskId, at(5 * HOUR + MINUTE));

        expect([again?.nudges, again?.quietSince.getTime()]).toEqual([1, nudge.getTime()]);
        expect(yield* nudgedAt(opened.taskId, at(5 * HOUR + MINUTE))).toBe(true);
        expect((yield* unansweredAt(opened.taskId, at(9 * HOUR + 2 * MINUTE))).length).toBe(1);
      }),
  );

  it.effect("is told to the Chief of Staff once, 4 hours after an unanswered nudge", () =>
    Effect.gen(function* () {
      const opened = yield* openQuietTask;
      const chief = yield* openChiefOfStaff(opened.owner, opened.organizationId);
      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(HOUR), at(2 * HOUR));
      yield* nudgedAt(opened.taskId, at(3 * HOUR));

      expect(yield* unansweredAt(opened.taskId, at(6 * HOUR))).toEqual([]);
      const unanswered = yield* unansweredAt(opened.taskId, at(7 * HOUR));

      expect(
        unanswered.map((row) => [row.chiefOfStaffId, row.nudgedAgentId, row.nudgedAt.getTime()]),
      ).toEqual([[chief.id, opened.agentId, at(3 * HOUR).getTime()]]);

      const [stall] = unanswered;

      if (stall === undefined) return yield* Effect.die("the stall was not read");

      expect(yield* claimedStallEscalation(stall, at(7 * HOUR))).toBe(true);
      expect(yield* claimedStallEscalation(stall, at(7 * HOUR + MINUTE))).toBe(false);
      expect(yield* unansweredAt(opened.taskId, at(9 * HOUR))).toEqual([]);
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

      expect(yield* claimedStallEscalation(stale, at(9 * HOUR + 2 * MINUTE))).toBe(false);
      expect((yield* unansweredAt(opened.taskId, at(13 * HOUR + 3 * MINUTE))).length).toBe(1);
    }),
  );

  it.effect("keeps its stall on its own row: nudged, escalated, then nudged anew", () =>
    Effect.gen(function* () {
      const opened = yield* openQuietTask;
      yield* openChiefOfStaff(opened.owner, opened.organizationId);
      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(HOUR), at(2 * HOUR));
      expect(yield* stallStateOf(opened.taskId)).toBeNull();

      const [quiet] = yield* quietAt(opened.taskId, at(3 * HOUR));

      if (quiet === undefined) return yield* Effect.die("the task is not quiet");
      expect(yield* claimedStallNudge(quiet, at(3 * HOUR))).toBe(true);
      expect(yield* claimedStallNudge(quiet, at(3 * HOUR + MINUTE))).toBe(false);

      const nudged = {
        nudgedAt: at(3 * HOUR).toISOString(),
        nudgedAgentId: opened.agentId,
        nudgeLineId: sentLineId(quietTaskNudgeKey(opened.taskId, at(3 * HOUR))),
        nudges: 1,
        escalatedAt: null,
      };

      expect(yield* stallStateOf(opened.taskId)).toEqual(nudged);

      const [stall] = yield* unansweredAt(opened.taskId, at(7 * HOUR));

      if (stall === undefined) return yield* Effect.die("the stall was not read");
      yield* claimedStallEscalation(stall, at(7 * HOUR));

      expect(yield* stallStateOf(opened.taskId)).toEqual({
        ...nudged,
        escalatedAt: at(7 * HOUR).toISOString(),
      });

      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(8 * HOUR), at(8 * HOUR + MINUTE));
      yield* nudgedAt(opened.taskId, at(11 * HOUR));

      expect(yield* stallStateOf(opened.taskId)).toEqual({
        ...nudged,
        nudgedAt: at(11 * HOUR).toISOString(),
        nudgeLineId: sentLineId(quietTaskNudgeKey(opened.taskId, at(11 * HOUR))),
        nudges: 2,
      });
    }),
  );

  it.effect("names no nudged agent once that agent is deleted", () =>
    Effect.gen(function* () {
      const opened = yield* openQuietTask;
      yield* openChiefOfStaff(opened.owner, opened.organizationId);
      const goneId = yield* openTaskAgent(opened.owner, opened.organizationId, opened.taskId);
      const gone = { owner: opened.owner, conversationId: yield* conversationOf(goneId) };
      yield* turnFrom(opened, MESSAGE_SENDER.MEMBER, at(0), at(HOUR));
      yield* turnFrom(gone, MESSAGE_SENDER.MEMBER, at(HOUR), at(2 * HOUR));
      yield* nudgedAt(opened.taskId, at(3 * HOUR));

      const db = yield* Database;
      yield* db.delete(agentTable).where(eq(agentTable.id, goneId));
      const unanswered = yield* unansweredAt(opened.taskId, at(7 * HOUR));

      expect(unanswered.map((row) => row.nudgedAgentId)).toEqual([null]);
    }),
  );

  it.effect("leaves another workspace's stall alone, and tells only its own Chief of Staff", () =>
    Effect.gen(function* () {
      const mine = yield* openQuietTask;
      const theirs = yield* openQuietTask;
      const myChief = yield* openChiefOfStaff(mine.owner, mine.organizationId);
      const theirChief = yield* openChiefOfStaff(theirs.owner, theirs.organizationId);
      yield* turnFrom(mine, MESSAGE_SENDER.MEMBER, at(HOUR), at(2 * HOUR));
      yield* turnFrom(theirs, MESSAGE_SENDER.MEMBER, at(HOUR), at(2 * HOUR));
      yield* nudgedAt(mine.taskId, at(3 * HOUR));

      expect(yield* stallStateOf(theirs.taskId)).toBeNull();
      expect((yield* quietAt(theirs.taskId, at(3 * HOUR))).length).toBe(1);

      yield* nudgedAt(theirs.taskId, at(3 * HOUR));
      const theirStall = yield* stallStateOf(theirs.taskId);
      const [stall] = yield* unansweredAt(mine.taskId, at(7 * HOUR));

      if (stall === undefined) return yield* Effect.die("the stall was not read");
      expect(stall.chiefOfStaffId).toBe(myChief.id);
      yield* claimedStallEscalation(stall, at(7 * HOUR));

      expect(yield* stallStateOf(theirs.taskId)).toEqual(theirStall);
      const unanswered = yield* unansweredAt(theirs.taskId, at(7 * HOUR));

      expect(unanswered.map((row) => row.chiefOfStaffId)).toEqual([theirChief.id]);
    }),
  );

  it.effect("refuses a stall state that is not whole", () =>
    Effect.gen(function* () {
      const decoded = Schema.decodeUnknownEffect(TaskStallStateSchema);

      const whole = {
        nudgedAt: at(0).toISOString(),
        nudgedAgentId: null,
        nudgeLineId: null,
        nudges: 1,
        escalatedAt: null,
      };

      expect((yield* decoded(whole)).nudgedAt).toEqual(at(0));

      for (const broken of [
        { ...whole, nudgedAt: "yesterday" },
        { ...whole, nudges: 1.5 },
        { ...whole, escalatedAt: undefined },
        { nudgedAt: whole.nudgedAt },
      ]) {
        expect((yield* Effect.flip(decoded(broken)))._tag).toBe("SchemaError");
      }
    }),
  );
});
