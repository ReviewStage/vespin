import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { readAgent } from "@repo/database/models/agent-store";
import { bookAgentWakeup, deleteAgentWakeup } from "@repo/database/models/agent-wakeups";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { inboxItem } from "@repo/database/schemas";
import { inboxMessage } from "@repo/database/schemas/inbox-message";
import { messages, turns } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import { MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import {
  createTask,
  getTestDB,
  openAccount,
  openManagerAgent,
  openTaskAgent,
  openWorkspace,
} from "@repo/database/testing";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { INBOX_ASK, INBOX_REPLY } from "@repo/features/inbox-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { RUN_STATUS } from "@repo/features/turn-run";
import { memorySandbox } from "@repo/sandbox/testing";
import { MESSAGE_CHANNEL, MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Duration, Effect, Layer, Option, Result } from "effect";
import { TestClock } from "effect/testing";
import { DUE_CHECK_SETTLED, dueCheckMoved } from "../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../due-checks/due-check-handlers.js";
import {
  answerInboxAsk,
  closeInboxItem,
  INBOX_ASK_ANSWER,
  postInboxThread,
} from "../inbox/inbox-store.js";
import { lateCatches } from "../maintenance/late-catch.js";
import { endedAt } from "../testing/agent-turns.js";
import { posthogConfigured, posthogServing } from "../testing/posthog-flags.js";
import { nudgeQuietTasks } from "./quiet-task-nudges.js";

const turnNudges = posthogServing(FEATURE_FLAG.QUIET_TASK_NUDGES);

const STARTED = Date.UTC(2026, 11, 10, 12);

const MINUTE = 60_000;

const HOUR = 60 * MINUTE;

const withArmed = <A, E, R>(test: (armed: DueCheck[]) => Effect.Effect<A, E, R>) => {
  const armed: DueCheck[] = [];

  return test(armed).pipe(
    Effect.provideService(DueCheckListener, {
      heard: (check) => Effect.sync(() => void armed.push(check)),
    }),
    Effect.provide(Layer.mergeAll(noNetwork, memorySandbox().layer, posthogConfigured)),
  );
};

const openQuietTaskAgent = Effect.gen(function* () {
  const db = yield* Database;
  const owner = yield* openAccount;
  const organizationId = yield* openWorkspace(owner);
  turnNudges(owner, true);
  const { id: taskId } = yield* createTask(owner, { organizationId, name: "Flaky tests" });
  yield* db
    .update(task)
    .set({ status: TASK_STATUS.IN_PROGRESS, assigneeId: owner })
    .where(eq(task.id, taskId));
  const agentId = yield* openTaskAgent(owner, organizationId, taskId);
  const agent = yield* readAgent(owner, agentId);

  if (Option.isNone(agent)) return yield* Effect.die("the agent just written is gone");

  return { owner, organizationId, taskId, agent: agent.value };
});

const managerTurnFrom = (
  manager: { readonly userId: string; readonly conversationId: string },
  senderAgentId: string,
  at: number,
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const [turn] = yield* db
      .insert(turns)
      .values({
        userId: manager.userId,
        conversationId: manager.conversationId,
        origin: TURN_ORIGIN.TYPED,
        status: TURN_STATUS.SETTLED,
        queuedAt: new Date(at),
        startedAt: new Date(at),
        settledAt: new Date(at + MINUTE),
      })
      .returning({ id: turns.id });

    if (turn === undefined) return yield* Effect.die("the Manager's turn was not written");
    yield* db.insert(messages).values({
      userId: manager.userId,
      conversationId: manager.conversationId,
      seq: 1,
      turnId: turn.id,
      clientId: randomUUID(),
      role: MESSAGE_ROLE.USER,
      parts: [{ type: "text", text: "Which base should the fix go on?" }],
      metadata: { channel: MESSAGE_CHANNEL.TYPED },
      placedAt: new Date(at),
      finishedAt: new Date(at),
      sender: MESSAGE_SENDER.AGENT,
      senderAgentId,
    });

    return turn.id;
  });

const managerAskedIn = (
  manager: { readonly userId: string; readonly id: string },
  turnId: string,
) =>
  Effect.gen(function* () {
    const db = yield* Database;

    const item = Result.getOrThrow(
      yield* postInboxThread(
        { userId: manager.userId, taskId: null, agentId: manager.id },
        {
          key: "which-base",
          title: "Which base?",
          body: "The fix can go on `main` or on the release branch.",
          ask: { type: INBOX_ASK.DO, steps: [] },
          needsReply: false,
        },
      ),
    );

    const [asked] = yield* db
      .select({ askId: inboxItem.openAskMessageId })
      .from(inboxItem)
      .where(eq(inboxItem.id, item.id));

    if (asked?.askId == null) return yield* Effect.die("the Manager's ask is not open");
    yield* db.update(inboxMessage).set({ turnId }).where(eq(inboxMessage.id, asked.askId));

    return { itemId: item.id, askId: asked.askId };
  });

const quietChecks = (armed: readonly DueCheck[]) =>
  armed.filter((check) => check.kind === DUE_CHECK_KIND.QUIET_TASK);

const deliveredAt = (check: DueCheck, at: number) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(at);

    return yield* DUE_CHECK_HANDLERS[check.kind].handle(check.id, check.dueAt);
  });

const nudgedAtOf = (taskId: string) =>
  Effect.map(Database, (db) =>
    db.select({ stallState: task.stallState }).from(task).where(eq(task.id, taskId)),
  ).pipe(
    Effect.flatten,
    Effect.map((rows) =>
      rows.flatMap(({ stallState }) =>
        stallState === null ? [] : [new Date(stallState.nudgedAt).getTime()],
      ),
    ),
  );

it.layer(getTestDB())("a quiet task's timer", (it) => {
  it.effect(
    "is armed when its last turn ends, re-arms past newer activity, and nudges once 30 min pass",
    () =>
      withArmed((armed) =>
        Effect.gen(function* () {
          const start = STARTED + HOUR;
          yield* TestClock.setTime(start);
          const { taskId, agent } = yield* openQuietTaskAgent;
          yield* endedAt(agent, RUN_STATUS.SUCCEEDED, start);
          const [first] = quietChecks(armed);

          assert.deepEqual(first, {
            kind: DUE_CHECK_KIND.QUIET_TASK,
            id: taskId,
            dueAt: start + 30 * MINUTE,
          });

          yield* TestClock.setTime(start + 10 * MINUTE);
          yield* endedAt(agent, RUN_STATUS.SUCCEEDED, start + 10 * MINUTE);

          assert.deepEqual(
            yield* deliveredAt(first, first.dueAt),
            dueCheckMoved(start + 40 * MINUTE),
          );
          assert.deepEqual(yield* nudgedAtOf(taskId), []);

          const nudgedAt = start + 40 * MINUTE;

          assert.deepEqual(
            yield* deliveredAt({ ...first, dueAt: nudgedAt }, nudgedAt),
            dueCheckMoved(nudgedAt + Duration.toMillis(Duration.hours(2))),
          );
          assert.deepEqual(yield* nudgedAtOf(taskId), [nudgedAt]);
        }),
      ),
  );

  it.effect(
    "is armed by a turn that ends before its fired wakeup is let go, and nudges after",
    () =>
      withArmed((armed) =>
        Effect.gen(function* () {
          const start = STARTED + HOUR;
          yield* TestClock.setTime(start);
          const { taskId, agent } = yield* openQuietTaskAgent;

          const wakeupId = yield* bookAgentWakeup(agent.id, {
            at: new Date(start),
            prompt: "Look again.",
          });

          yield* endedAt(agent, RUN_STATUS.SUCCEEDED, start);
          yield* deleteAgentWakeup(wakeupId);
          const [check] = quietChecks(armed);

          assert.deepEqual(check, {
            kind: DUE_CHECK_KIND.QUIET_TASK,
            id: taskId,
            dueAt: start + 30 * MINUTE,
          });
          yield* deliveredAt(check, check.dueAt);
          assert.deepEqual(yield* nudgedAtOf(taskId), [check.dueAt]);
        }),
      ),
  );

  it.effect("is armed when its Manager's ask that held it is answered, and nudges after", () =>
    withArmed((armed) =>
      Effect.gen(function* () {
        const start = STARTED + HOUR;
        yield* TestClock.setTime(start);
        const { owner, organizationId, taskId, agent } = yield* openQuietTaskAgent;
        yield* endedAt(agent, RUN_STATUS.SUCCEEDED, start);
        const manager = yield* openManagerAgent(owner, organizationId);
        const managerTurn = yield* managerTurnFrom(manager, agent.id, start + MINUTE);
        yield* TestClock.setTime(start + 2 * MINUTE);
        const { itemId, askId } = yield* managerAskedIn(manager, managerTurn);
        const answeredAt = start + 3 * HOUR;
        yield* TestClock.setTime(answeredAt);
        armed.length = 0;

        yield* answerInboxAsk(yield* memberDb(owner), itemId, {
          answers: { ask: askId, reply: INBOX_REPLY.DONE },
          text: "",
          clientKey: randomUUID(),
        });

        expect(quietChecks(armed)).toEqual([
          { kind: DUE_CHECK_KIND.QUIET_TASK, id: taskId, dueAt: answeredAt },
        ]);

        yield* deliveredAt(
          { kind: DUE_CHECK_KIND.QUIET_TASK, id: taskId, dueAt: answeredAt },
          answeredAt,
        );

        expect(yield* nudgedAtOf(taskId)).toEqual([answeredAt]);
      }),
    ),
  );
  it.effect("is armed when its Manager withdraws the ask that held it", () =>
    withArmed((armed) =>
      Effect.gen(function* () {
        const start = STARTED + HOUR;
        yield* TestClock.setTime(start);
        const { owner, organizationId, taskId, agent } = yield* openQuietTaskAgent;
        yield* endedAt(agent, RUN_STATUS.SUCCEEDED, start);
        const manager = yield* openManagerAgent(owner, organizationId);
        const managerTurn = yield* managerTurnFrom(manager, agent.id, start + MINUTE);
        yield* TestClock.setTime(start + 2 * MINUTE);
        yield* managerAskedIn(manager, managerTurn);
        const withdrawnAt = start + 3 * HOUR;
        yield* TestClock.setTime(withdrawnAt);
        armed.length = 0;

        yield* closeInboxItem(
          { userId: manager.userId, agentId: manager.id },
          "which-base",
          "Settled on main.",
        );

        expect(quietChecks(armed)).toEqual([
          { kind: DUE_CHECK_KIND.QUIET_TASK, id: taskId, dueAt: withdrawnAt },
        ]);
      }),
    ),
  );
  it.effect("is not armed by an answer its Manager's ask refuses", () =>
    withArmed((armed) =>
      Effect.gen(function* () {
        const start = STARTED + HOUR;
        yield* TestClock.setTime(start);
        const { owner, organizationId, agent } = yield* openQuietTaskAgent;
        yield* endedAt(agent, RUN_STATUS.SUCCEEDED, start);
        const manager = yield* openManagerAgent(owner, organizationId);
        const managerTurn = yield* managerTurnFrom(manager, agent.id, start + MINUTE);
        yield* TestClock.setTime(start + 2 * MINUTE);
        const { itemId, askId } = yield* managerAskedIn(manager, managerTurn);
        yield* TestClock.setTime(start + 3 * HOUR);
        armed.length = 0;

        const answered = yield* answerInboxAsk(
          yield* memberDb(owner),
          itemId,
          {
            answers: { ask: askId, reply: INBOX_REPLY.DONE },
            text: "",
            clientKey: randomUUID(),
          },
          () => "This ask takes another reply.",
        );

        expect(Option.map(answered, (each) => each.outcome)).toEqual(
          Option.some(INBOX_ASK_ANSWER.REFUSED),
        );
        expect(quietChecks(armed)).toEqual([]);
      }),
    ),
  );

  it.effect("is nudged by the sweep only for an assignee who turned nudges on", () =>
    withArmed(() =>
      Effect.gen(function* () {
        const start = STARTED + HOUR;
        yield* TestClock.setTime(start);
        const on = yield* openQuietTaskAgent;
        const off = yield* openQuietTaskAgent;
        const unassigned = yield* openQuietTaskAgent;
        turnNudges(off.owner, false);
        yield* Database.use((db) =>
          db.update(task).set({ assigneeId: null }).where(eq(task.id, unassigned.taskId)),
        );

        for (const { agent } of [off, unassigned, on]) {
          yield* endedAt(agent, RUN_STATUS.SUCCEEDED, start);
        }

        const at = start + 31 * MINUTE;
        yield* TestClock.setTime(at);
        yield* nudgeQuietTasks(at, lateCatches());

        expect(yield* nudgedAtOf(on.taskId)).toEqual([at]);
        expect(yield* nudgedAtOf(off.taskId)).toEqual([]);
        expect(yield* nudgedAtOf(unassigned.taskId)).toEqual([]);

        expect(
          yield* deliveredAt({ kind: DUE_CHECK_KIND.QUIET_TASK, id: off.taskId, dueAt: at }, at),
        ).toEqual(DUE_CHECK_SETTLED);
        expect(yield* nudgedAtOf(off.taskId)).toEqual([]);
      }),
    ),
  );
});
