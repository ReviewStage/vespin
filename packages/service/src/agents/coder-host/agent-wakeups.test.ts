import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { claimQueueHead } from "@repo/database/models/agent-queue-store";
import { createAgent, readAgentOfConversation } from "@repo/database/models/agent-store";
import {
  bookAgentWakeup,
  overdueAgentWakeups,
  standingAgentWakeup,
} from "@repo/database/models/agent-wakeups";
import { DUE_CHECK_KIND } from "@repo/database/models/due-checks";
import { registerPushDevice } from "@repo/database/models/push-device-store";
import { claimRuntimeSession } from "@repo/database/models/recorded-session";
import { SettledTurnListener } from "@repo/database/models/writer";
import { agentBootTable } from "@repo/database/schemas/agent-boot";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { createTask, getTestDB, openAccount, openWorkspace } from "@repo/database/testing";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { PUSH_ENVIRONMENT } from "@repo/features/push-device-wire";
import { TURN_FAILURE } from "@repo/features/turn-run";
import { causeKind } from "@repo/runtime/effect";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { eq } from "drizzle-orm";
import { Clock, Duration, Effect, Exit, Layer, Option, Queue } from "effect";
import { TestClock } from "effect/testing";
import {
  DUE_CHECK_ACTED,
  DUE_CHECK_SETTLED,
  type DueCheckAnswer,
} from "../../due-checks/due-check-handler.js";
import { DUE_CHECK_HANDLERS } from "../../due-checks/due-check-handlers.js";
import {
  DueCheckRegistry,
  dueCheckListener,
  republishOverdueDueChecks,
} from "../../due-checks/due-checks.js";
import { MAINTENANCE_RECONCILE } from "../../maintenance/maintenance-bounds.js";
import { pushSettledTurn } from "../../push/inbox-pushes.js";
import { connectAgentApiKeys } from "../../testing/agent-credentials.js";
import { recordingApnsSender } from "../../testing/apns-fake.js";
import { recordingHarness, scriptedHarnessLayer } from "../../testing/native-harness-fake.js";
import {
  PLAN_REFUSAL,
  type PlanRefusal,
  SESSION_CANCEL_OUTCOME,
  SESSION_RESET_OUTCOME,
  SESSION_SEND_OUTCOME,
} from "../sessions/agent-sessions.js";
import { sendClaimed } from "./agent-queue.js";
import { NATIVE_SESSION_PREFIX } from "./native-runtime.js";
import { routedSessions } from "./runtime-sessions.js";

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

interface PlanRefused {
  readonly planRefusal: PlanRefusal;
  readonly planResetsAt?: number;
}

function harnessRefusing(refused: PlanRefused, until: number) {
  let tries = 0;

  const answered = <A>(accepted: A) =>
    Effect.gen(function* () {
      tries += 1;

      return (yield* Clock.currentTimeMillis) < until
        ? ({ outcome: SESSION_SEND_OUTCOME.FAILED, status: 409, ...refused } as const)
        : accepted;
    });

  const layer = scriptedHarnessLayer(() => ({
    open: () =>
      answered({
        outcome: SESSION_SEND_OUTCOME.ACCEPTED,
        sessionId: `${NATIVE_SESSION_PREFIX.claude_code}${randomUUID()}`,
      } as const),
    send: (sessionId) =>
      answered({
        outcome: SESSION_SEND_OUTCOME.ACCEPTED,
        sessionId,
        deliveryId: randomUUID(),
      } as const),
    cancel: () => Effect.succeed({ outcome: SESSION_CANCEL_OUTCOME.ACCEPTED }),
    reset: () => Effect.succeed({ outcome: SESSION_RESET_OUTCOME.RESET }),
  }));

  return { layer, tries: () => tries };
}

const minutesPass = (minutes: number) =>
  Effect.repeat(TestClock.adjust(Duration.minutes(1)), { times: minutes - 1 });

const wokenAgainst = (refused: PlanRefused, until: number, booting = false) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(T0);
    const agent = yield* openRunningAgent;

    if (booting) {
      yield* Database.use((db) =>
        db.insert(agentBootTable).values({
          agentId: agent.id,
          phase: BOOT_PHASE.HANDING_OFF,
          phaseAt: new Date(T0),
          deadlineAt: new Date(T0 + Duration.toMillis(Duration.hours(1))),
        }),
      );
    }

    const harness = harnessRefusing(refused, until);
    const apns = recordingApnsSender();
    const handled = yield* Queue.unbounded<DueCheckAnswer | string>();
    const wakeups = DUE_CHECK_HANDLERS[DUE_CHECK_KIND.AGENT_WAKEUP];

    yield* registerPushDevice(yield* memberDb(agent.userId), {
      token: randomUUID().replaceAll("-", "").repeat(2),
      environment: PUSH_ENVIRONMENT.SANDBOX,
      bundleId: "dev.vespin.ios",
    });

    const pushes = Layer.succeed(SettledTurnListener, {
      heard: (turn) =>
        readAgentOfConversation(turn.userId, turn.conversationId).pipe(
          Effect.flatMap((found) => pushSettledTurn(turn, found)),
          Effect.provide(apns.layer),
          Effect.orDie,
        ),
    });

    const registry = Layer.succeed(DueCheckRegistry, {
      [DUE_CHECK_KIND.AGENT_WAKEUP]: {
        ...wakeups,
        handle: (id, dueAt) =>
          wakeups
            .handle(id, dueAt)
            .pipe(
              Effect.onExit((exit) =>
                Queue.offer(handled, Exit.isSuccess(exit) ? exit.value : causeKind(exit.cause)),
              ),
            ),
      },
    });

    const woken = Layer.mergeAll(harness.layer, pushes, registry);

    const armed = yield* Layer.build(dueCheckListener.pipe(Layer.provide(woken)));

    const reached = Layer.merge(woken, Layer.succeedContext(armed));

    const wakeupId = yield* bookAgentWakeup(agent.id, {
      at: new Date(T0 + Duration.toMillis(Duration.minutes(1))),
      prompt: "Read the checks.",
    }).pipe(Effect.provide(reached));

    yield* TestClock.adjust(Duration.minutes(1));
    const first = yield* Queue.take(handled);

    const agentTurns = Database.use((db) =>
      db
        .select({ status: turns.status, failure: turns.failure })
        .from(turns)
        .where(eq(turns.conversationId, agent.conversationId)),
    );

    return { agent, wakeupId, first, handled, harness, apns, reached, agentTurns };
  });

it.layer(Layer.mergeAll(getTestDB(), noNetwork, memorySandbox().layer))(
  "an agent's wakeup refused by its plan",
  (it) => {
    it.effect(
      "moves to the limit's reset and reaches the agent then, tried only twice though its old message comes again, another account's wakeup left alone",
      () =>
        Effect.gen(function* () {
          const resetsAt = T0 + Duration.toMillis(Duration.hours(3));
          const othersDueAt = resetsAt + Duration.toMillis(Duration.hours(2));

          const othersId = yield* bookAgentWakeup((yield* openRunningAgent).id, {
            at: new Date(othersDueAt),
            prompt: "Read the other checks.",
          });

          const { wakeupId, first, handled, harness, apns, reached, agentTurns } =
            yield* wokenAgainst(
              { planRefusal: PLAN_REFUSAL.LIMIT_REACHED, planResetsAt: resetsAt },
              resetsAt,
            );

          expect(first).toEqual(DUE_CHECK_SETTLED);
          expect(yield* agentTurns).toEqual([]);

          const dueAtReset = yield* overdueAgentWakeups(
            new Date(resetsAt),
            new Date(othersDueAt + 1),
            10,
          );

          expect(dueAtReset).toEqual([
            { id: expect.not.stringMatching(wakeupId), dueAt: new Date(resetsAt) },
            { id: othersId, dueAt: new Date(othersDueAt) },
          ]);

          const again = yield* DUE_CHECK_HANDLERS[DUE_CHECK_KIND.AGENT_WAKEUP]
            .handle(wakeupId, T0)
            .pipe(Effect.provide(reached));

          expect(again).toEqual(DUE_CHECK_SETTLED);

          yield* minutesPass(30);
          expect(yield* reconciled.pipe(Effect.provide(reached))).toBe(0);
          expect(harness.tries()).toBe(1);

          yield* TestClock.setTime(resetsAt);
          expect(yield* Queue.take(handled)).toEqual(DUE_CHECK_ACTED);
          expect(harness.tries()).toBe(2);
          expect(yield* standingAgentWakeup(dueAtReset[0]?.id ?? "")).toEqual(Option.none());
          expect(Option.isSome(yield* standingAgentWakeup(othersId))).toBe(true);
          expect(apns.sent).toEqual([]);
        }),
    );

    it.effect("fails its turn and pushes its member once where the limit names no reset", () =>
      Effect.gen(function* () {
        const { wakeupId, first, harness, apns, reached, agentTurns } = yield* wokenAgainst(
          { planRefusal: PLAN_REFUSAL.LIMIT_REACHED },
          Number.POSITIVE_INFINITY,
        );

        expect(first).toEqual(DUE_CHECK_SETTLED);
        yield* minutesPass(10);
        expect(yield* reconciled.pipe(Effect.provide(reached))).toBe(0);

        expect(harness.tries()).toBe(1);
        expect(apns.sent).toHaveLength(1);
        expect(yield* agentTurns).toEqual([
          { status: TURN_STATUS.FAILED, failure: TURN_FAILURE.PLAN_LIMIT },
        ]);
        expect(yield* standingAgentWakeup(wakeupId)).toEqual(Option.none());
      }),
    );

    it.effect("pushes its member once where a wakeup held while booting meets such a limit", () =>
      Effect.gen(function* () {
        const { agent, first, apns, reached, agentTurns } = yield* wokenAgainst(
          { planRefusal: PLAN_REFUSAL.LIMIT_REACHED },
          Number.POSITIVE_INFINITY,
          true,
        );

        expect(first).toEqual(DUE_CHECK_ACTED);
        expect(apns.sent).toEqual([]);

        const held = Option.getOrThrow(yield* claimQueueHead(agent.id));
        const sent = yield* sendClaimed(routedSessions, agent, held).pipe(Effect.provide(reached));

        expect(sent).toBe(false);
        expect(apns.sent).toHaveLength(1);
        expect(yield* agentTurns).toEqual([
          { status: TURN_STATUS.FAILED, failure: TURN_FAILURE.PLAN_LIMIT },
        ]);
      }),
    );

    it.effect("names any other refusal it is delivered again on", () =>
      Effect.gen(function* () {
        const { wakeupId, first } = yield* wokenAgainst(
          { planRefusal: PLAN_REFUSAL.UNREACHABLE },
          Number.POSITIVE_INFINITY,
        );

        expect(first).toBe("AgentWakeupRefused: agent_plan_unreachable");
        expect(Option.isSome(yield* standingAgentWakeup(wakeupId))).toBe(true);
      }),
    );
  },
);
