import assert from "node:assert/strict";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { readAgent } from "@repo/database/models/agent-store";
import { bookAgentWakeup, deleteAgentWakeup } from "@repo/database/models/agent-wakeups";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { createTask } from "@repo/database/models/task-store";
import { taskStall, workspaceExperiment } from "@repo/database/schemas";
import { task } from "@repo/database/schemas/task";
import { getTestDB, openAccount, openTaskAgent, openWorkspace } from "@repo/database/testing";
import { TASK_STATUS } from "@repo/features/task-wire";
import { RUN_STATUS } from "@repo/features/turn-run";
import { memorySandbox } from "@repo/sandbox/testing";
import { EXPERIMENT } from "@repo/settings";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Duration, Effect, Layer, Option } from "effect";
import { TestClock } from "effect/testing";
import { dueCheckMoved } from "../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../due-checks/due-check-handlers.js";
import { endedAt } from "../testing/agent-turns.js";

const SWITCHED_ON = Date.UTC(2026, 11, 10, 12);

const MINUTE = 60_000;

const HOUR = 60 * MINUTE;

const withArmed = <A, E, R>(test: (armed: DueCheck[]) => Effect.Effect<A, E, R>) => {
  const armed: DueCheck[] = [];

  return test(armed).pipe(
    Effect.provideService(DueCheckListener, {
      heard: (check) => Effect.sync(() => void armed.push(check)),
    }),
    Effect.provide(Layer.merge(noNetwork, memorySandbox().layer)),
  );
};

const openQuietTaskAgent = Effect.gen(function* () {
  const db = yield* Database;
  const owner = yield* openAccount;
  const organizationId = yield* openWorkspace(owner);
  yield* db.insert(workspaceExperiment).values({
    organizationId,
    experiment: EXPERIMENT.QUIET_TASK_NUDGES,
    on: true,
    changedBy: owner,
    changedAt: new Date(SWITCHED_ON),
  });
  const { id: taskId } = yield* createTask(owner, { organizationId, name: "Flaky tests" });
  yield* db.update(task).set({ status: TASK_STATUS.IN_PROGRESS }).where(eq(task.id, taskId));
  const agentId = yield* openTaskAgent(owner, organizationId, taskId);
  const agent = yield* readAgent(owner, agentId);

  if (Option.isNone(agent)) return yield* Effect.die("the agent just written is gone");

  return { taskId, agent: agent.value };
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
    db.select({ nudgedAt: taskStall.nudgedAt }).from(taskStall).where(eq(taskStall.taskId, taskId)),
  ).pipe(
    Effect.flatten,
    Effect.map((rows) => rows.map((row) => row.nudgedAt.getTime())),
  );

it.layer(getTestDB())("a quiet task's timer", (it) => {
  it.effect(
    "is armed when its last turn ends, re-arms past newer activity, and nudges once 30 min pass",
    () =>
      withArmed((armed) =>
        Effect.gen(function* () {
          const start = SWITCHED_ON + HOUR;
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
            dueCheckMoved(nudgedAt + Duration.toMillis(Duration.hours(4))),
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
          const start = SWITCHED_ON + HOUR;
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
});
