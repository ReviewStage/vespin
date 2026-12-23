import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { createAgent } from "@repo/database/models/agent-store";
import { bookAgentWakeup, standingAgentWakeup } from "@repo/database/models/agent-wakeups";
import { DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { createTask } from "@repo/database/models/task-store";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { noNetwork } from "@repo/wire/testing";
import { Clock, Duration, Effect, Layer, Option, Queue } from "effect";
import { TestClock } from "effect/testing";
import { DUE_CHECK_ACTED, type DueCheckAnswer } from "../../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../../due-checks/due-check-handlers.js";
import { DueCheckRegistry, republishOverdueDueChecks } from "../../due-checks/due-checks.js";
import { MAINTENANCE_RECONCILE } from "../../maintenance/maintenance-bounds.js";
import { connectAgentApiKeys } from "../../testing/agent-credentials.js";
import { recordingHarness } from "../../testing/native-harness-fake.js";
import { NATIVE_SESSION_PREFIX } from "./native-runtime.js";

const T0 = Date.UTC(2026, 11, 10, 12);

const openRunningAgent = Effect.gen(function* () {
  const userId = yield* openAccount;
  const organizationId = yield* openWorkspace(userId);
  yield* connectAgentApiKeys(userId);
  const task = yield* createTask(userId, { organizationId });

  const { agent } = Option.getOrThrow(
    yield* createAgent(userId, {
      taskId: task.id,
      descriptionSnapshot: null,
      repository: null,
      prompt: "Fix the flaky tests.",
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      payer: AGENT_PAYER.API_KEY,
    }),
  );

  yield* claimRuntimeSession(
    { userId, conversationId: agent.conversationId },
    `${NATIVE_SESSION_PREFIX.claude_code}${randomUUID()}`,
    new Date(T0),
  );

  return agent;
});

const reconciled = Effect.gen(function* () {
  return yield* republishOverdueDueChecks(
    yield* Clock.currentTimeMillis,
    Duration.toMillis(MAINTENANCE_RECONCILE.TIMER_GRACE),
    MAINTENANCE_RECONCILE.OVERDUE_PER_KIND,
  );
});

it.layer(Layer.mergeAll(getTestDB(), noNetwork, memorySandbox().layer))(
  "an agent's wakeup whose message was lost",
  (it) => {
    it.effect(
      "reaches its agent once through the reconcile, unless it is over an hour past due",
      () =>
        Effect.gen(function* () {
          yield* TestClock.setTime(T0);
          const harness = recordingHarness();
          const handled = yield* Queue.unbounded<DueCheckAnswer>();
          const wakeups = DUE_CHECK_HANDLERS[DUE_CHECK_KIND.AGENT_WAKEUP];
          const lost = yield* openRunningAgent;
          const stranded = yield* openRunningAgent;

          const lostId = yield* bookAgentWakeup(lost.id, {
            at: new Date(T0 + Duration.toMillis(Duration.minutes(90))),
            prompt: "Read the checks.",
          });

          const strandedId = yield* bookAgentWakeup(stranded.id, {
            at: new Date(T0 + Duration.toMillis(Duration.minutes(30))),
            prompt: "Read the old checks.",
          });

          yield* Effect.gen(function* () {
            yield* TestClock.adjust(Duration.minutes(95));
            expect(yield* reconciled).toBe(1);
            yield* TestClock.adjust(Duration.seconds(1));
            expect(yield* Queue.take(handled)).toEqual(DUE_CHECK_ACTED);
            yield* TestClock.adjust(Duration.minutes(10));
            expect(yield* reconciled).toBe(0);
          }).pipe(
            Effect.provideService(DueCheckRegistry, {
              [DUE_CHECK_KIND.AGENT_WAKEUP]: {
                ...wakeups,
                handle: (id, dueAt) =>
                  Effect.tap(wakeups.handle(id, dueAt), (answer) => Queue.offer(handled, answer)),
              },
            }),
            Effect.provide(harness.layer),
          );

          expect(harness.heard).toEqual([{ call: "send", account: lost.userId }]);
          expect(yield* standingAgentWakeup(lostId)).toEqual(Option.none());
          expect(Option.isSome(yield* standingAgentWakeup(strandedId))).toBe(true);
        }),
    );
  },
);
