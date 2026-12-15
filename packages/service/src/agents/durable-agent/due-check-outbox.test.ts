import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { createAgent } from "@repo/database/models/agent-store";
import {
  DUE_CHECK_KIND,
  type DueCheck,
  DueCheckListener,
  transactionArmingDueChecks,
} from "@repo/database/models/due-checks";
import { registerPushDevice, setPushDeviceNotify } from "@repo/database/models/push-device-store";
import { createTask } from "@repo/database/models/task-store";
import {
  type SettledAgentTurn,
  SettledTurnListener,
  storeWriter,
} from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { getTestDB, openWorkspace } from "@repo/database/testing";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { PUSH_ENVIRONMENT, PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { TURN_FAILURE } from "@repo/features/turn-run";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { DateTime, Effect, Layer, Option } from "effect";
import { vi } from "vitest";
import { DUE_CHECK_OUTCOME } from "../../due-checks/due-check-handler.js";
import { HostedEnvironment } from "../../environment.js";
import { recordingProductAnalytics, SERVER_EVENT } from "../../events/server-events.js";
import { keptAfterResponse } from "../../http/after-response.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { connectAgentApiKeys } from "../../testing/agent-credentials.js";
import { recordingApnsSender } from "../../testing/apns-fake.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import { RIG_ENVIRONMENT } from "../../testing/runner-rig.js";
import { settledTurnListener } from "../coder-host/settled-turns.js";
import {
  settledTurnOutbox,
  WORKFLOW_START,
  WORKFLOW_START_DUE_CHECK,
  workflowStartArmed,
} from "./due-check-outbox.js";
import {
  DURABLE_TURNS_OFF,
  DURABLE_TURNS_PLACE,
  DURABLE_TURNS_WORK,
  DurableTurnsGate,
  type DurableTurnsGateValues,
} from "./rollout-gate.js";
import { inProcessTurnSettledStarts, TurnSettledWorkflowStarts } from "./turn-settled-starts.js";
import { VESPIN_POST_TURN_STEP } from "./vespin-post-turn-steps.js";

const failedTurnOfAwayMember = Effect.gen(function* () {
  const db = yield* Database;
  const member = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: member, name: "Test User", email: `${member}@app.test` });
  yield* connectAgentApiKeys(member);

  const phone = {
    token: randomUUID().replaceAll("-", "").repeat(2),
    environment: PUSH_ENVIRONMENT.SANDBOX,
  };

  yield* registerPushDevice(member, { ...phone, bundleId: "dev.vespin.ios" });
  yield* setPushDeviceNotify(member, phone, PUSH_NOTIFY.AWAY);
  const organizationId = yield* openWorkspace(member);
  const task = yield* createTask(member, { organizationId });

  const created = yield* createAgent(member, {
    taskId: task.id,
    descriptionSnapshot: null,
    repository: null,
    prompt: "Fix the flaky test.",
    idempotencyKey: randomUUID(),
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
    payer: AGENT_PAYER.API_KEY,
  });

  const { conversationId } = Option.getOrThrow(created).agent;
  const now = yield* DateTime.nowAsDate;

  const [turn] = yield* db
    .insert(turns)
    .values({
      userId: member,
      conversationId,
      origin: TURN_ORIGIN.TYPED,
      status: TURN_STATUS.FAILED,
      queuedAt: now,
      startedAt: now,
      settledAt: now,
    })
    .returning({ id: turns.id });

  const settled: SettledAgentTurn = {
    userId: member,
    conversationId,
    turnId: turn?.id ?? "",
    status: TURN_STATUS.FAILED,
    failure: null,
    failureDetail: null,
    ranMs: 0,
  };

  return { turn: settled, organizationId };
});

const gateOn = (workspaceId: string): DurableTurnsGateValues => ({
  ...DURABLE_TURNS_OFF,
  [DURABLE_TURNS_WORK.AFTER_TURN]: {
    ...DURABLE_TURNS_OFF[DURABLE_TURNS_WORK.AFTER_TURN],
    [DURABLE_TURNS_PLACE.CLOUD]: { workspaces: new Set([workspaceId]), agentPercent: 0 },
  },
});

const armedUnder = (gate: DurableTurnsGateValues, turn: SettledAgentTurn) => {
  const heard: DueCheck[] = [];

  return transactionArmingDueChecks(workflowStartArmed(turn)).pipe(
    Effect.map((armed) => ({ armed, heard })),
    Effect.provideService(DurableTurnsGate, gate),
    Effect.provideService(DueCheckListener, {
      heard: (check) => Effect.sync(() => void heard.push(check)),
    }),
  );
};

const settledTurnRig = () => {
  const sender = recordingApnsSender();
  const analytics = recordingProductAnalytics();
  const after = keptAfterResponse();
  const workflowStarts: { readonly turnId: string; readonly names: readonly string[] }[] = [];

  const reach = Layer.mergeAll(
    NO_GITHUB,
    Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT),
    Layer.succeed(SlackBot, slackBotOver(undefined)),
    memorySandbox().layer,
    sender.layer,
  );

  const seen = () => ({
    pushed: sender.sent.length,
    turnEnds: analytics.recorded.filter((event) => event.name === SERVER_EVENT.TURN_END).length,
  });

  const provided = <A, E, R>(work: Effect.Effect<A, E, R>) =>
    work.pipe(
      Effect.provide(Layer.mergeAll(settledTurnListener, inProcessTurnSettledStarts)),
      Effect.provide(reach),
      Effect.provide(after.layer),
      Effect.provideService(DueCheckListener, { heard: () => Effect.void }),
      Effect.provide(
        Layer.mergeAll(sender.layer, memorySandbox().layer, analytics.layer, noNetwork),
      ),
    );

  const onVercel = <A, E, R>(work: Effect.Effect<A, E, R>) =>
    provided(
      Effect.provideService(
        work,
        TurnSettledWorkflowStarts,
        Option.some({
          started: (turn: SettledAgentTurn, names: readonly string[]) =>
            Effect.sync(() => {
              workflowStarts.push({ turnId: turn.turnId, names });

              return true;
            }),
        }),
      ),
    );

  const settledBy = (expected: { readonly pushed: number; readonly turnEnds: number }) =>
    Effect.promise(() =>
      vi.waitFor(async () => {
        await Effect.runPromise(after.run);
        expect(seen()).toEqual(expected);
      }),
    );

  return { seen, provided, onVercel, settledBy, workflowStarts, afterResponse: after.run };
};

const heard = (turn: SettledAgentTurn) =>
  Effect.flatMap(SettledTurnListener, (listener) => listener.heard(turn));

const handled = (turnId: string) =>
  Effect.map(
    WORKFLOW_START_DUE_CHECK.handle(turnId, WORKFLOW_START.RECOVERS_AFTER_MS),
    (answer) => answer.outcome,
  );

it.layer(getTestDB())("a settled turn's transactional workflow start", (it) => {
  it.effect("arms no workflow start while the after-turn rollout is off", () =>
    Effect.gen(function* () {
      const { turn } = yield* failedTurnOfAwayMember;

      expect(yield* armedUnder(DURABLE_TURNS_OFF, turn)).toEqual({ armed: false, heard: [] });
    }),
  );

  it.effect("arms a workflow start 30 s out inside the settle's transaction once rolled out", () =>
    Effect.gen(function* () {
      const { turn, organizationId } = yield* failedTurnOfAwayMember;

      expect(yield* armedUnder(gateOn(organizationId), turn)).toEqual({
        armed: true,
        heard: [
          {
            kind: DUE_CHECK_KIND.WORKFLOW_START,
            id: turn.turnId,
            dueAt: WORKFLOW_START.RECOVERS_AFTER_MS,
          },
        ],
      });
    }),
  );

  it.effect("arms nothing for an agent outside the rollout", () =>
    Effect.gen(function* () {
      const { turn } = yield* failedTurnOfAwayMember;

      expect(yield* armedUnder(gateOn("another-workspace"), turn)).toEqual({
        armed: false,
        heard: [],
      });
    }),
  );

  it.effect(
    "marks a turn the writer settles as armed, with its start check, only once rolled out",
    () =>
      Effect.gen(function* () {
        const { turn, organizationId } = yield* failedTurnOfAwayMember;
        const writer = yield* storeWriter({ tools: {} });

        const settledUnder = (gate: DurableTurnsGateValues) => {
          const settled: SettledAgentTurn[] = [];
          const checks: DueCheck[] = [];

          return writer
            .writeAwaitingLine(
              { userId: turn.userId, conversationId: turn.conversationId },
              {
                text: "Ship it.",
                clientKey: randomUUID(),
                sender: { kind: MESSAGE_SENDER.MEMBER, userId: turn.userId },
              },
              Effect.succeed({
                refused: { failure: TURN_FAILURE.MODEL, failureDetail: "Not run." },
              }),
            )
            .pipe(
              Effect.provide(settledTurnOutbox),
              Effect.provideService(DurableTurnsGate, gate),
              Effect.provideService(SettledTurnListener, {
                heard: (each) => Effect.sync(() => void settled.push(each)),
              }),
              Effect.provideService(DueCheckListener, {
                heard: (check) => Effect.sync(() => void checks.push(check)),
              }),
              Effect.map(() => ({
                armed: settled.map((each) => each.startArmed === true),
                starts: checks.flatMap((check) =>
                  check.kind === DUE_CHECK_KIND.WORKFLOW_START ? [check.id] : [],
                ),
                settled: settled.map((each) => each.turnId),
              })),
            );
        };

        const off = yield* settledUnder(DURABLE_TURNS_OFF);
        const on = yield* settledUnder(gateOn(organizationId));

        expect({ off: off.armed, offStarts: off.starts }).toEqual({ off: [false], offStarts: [] });
        expect({ on: on.armed, onStarts: on.starts }).toEqual({ on: [true], onStarts: on.settled });
      }),
  );

  it.effect("keeps the legacy after-response chains for a turn armed for no workflow", () =>
    Effect.gen(function* () {
      const { turn } = yield* failedTurnOfAwayMember;
      const rig = settledTurnRig();

      yield* rig.onVercel(Effect.andThen(heard(turn), rig.settledBy({ pushed: 1, turnEnds: 1 })));
      expect(rig.workflowStarts).toEqual([]);
    }),
  );

  it.effect("hands an armed turn's steps to its workflow, all but the inline fast path", () =>
    Effect.gen(function* () {
      const { turn } = yield* failedTurnOfAwayMember;
      const rig = settledTurnRig();

      yield* rig.onVercel(Effect.andThen(heard({ ...turn, startArmed: true }), rig.afterResponse));

      expect(rig.seen()).toEqual({ pushed: 0, turnEnds: 0 });
      expect(rig.workflowStarts).toEqual([
        {
          turnId: turn.turnId,
          names: Object.values(VESPIN_POST_TURN_STEP).filter(
            (name) => name !== VESPIN_POST_TURN_STEP.QUEUE_AFTER_SETTLE,
          ),
        },
      ]);
    }),
  );

  it.effect("recovers every step, the inline one too, when the function died after commit", () =>
    Effect.gen(function* () {
      const { turn } = yield* failedTurnOfAwayMember;
      const rig = settledTurnRig();

      const outcome = yield* rig.onVercel(
        Effect.andThen(heard({ ...turn, startArmed: true }), handled(turn.turnId)),
      );

      expect(outcome).toBe(DUE_CHECK_OUTCOME.ACTED);
      expect(rig.workflowStarts).toEqual([
        { turnId: turn.turnId, names: Object.values(VESPIN_POST_TURN_STEP) },
      ]);
    }),
  );

  it.effect(
    "runs an armed turn's steps in process off Vercel, and the 30 s check finds it started",
    () =>
      Effect.gen(function* () {
        const { turn } = yield* failedTurnOfAwayMember;
        const rig = settledTurnRig();

        const outcome = yield* rig.provided(
          Effect.gen(function* () {
            yield* heard({ ...turn, startArmed: true });
            expect(rig.seen()).toEqual({ pushed: 0, turnEnds: 0 });
            yield* rig.settledBy({ pushed: 1, turnEnds: 1 });

            return yield* handled(turn.turnId);
          }),
        );

        expect(outcome).toBe(DUE_CHECK_OUTCOME.SETTLED);
        expect(rig.seen()).toEqual({ pushed: 1, turnEnds: 1 });
      }),
  );

  it.effect("starts the in-process workflow from the 30 s check, and only once", () =>
    Effect.gen(function* () {
      const { turn } = yield* failedTurnOfAwayMember;
      const rig = settledTurnRig();

      const outcomes = yield* rig.provided(
        Effect.gen(function* () {
          yield* heard({ ...turn, startArmed: true });
          const first = yield* handled(turn.turnId);
          yield* rig.settledBy({ pushed: 1, turnEnds: 1 });

          return [first, yield* handled(turn.turnId)];
        }),
      );

      expect(outcomes).toEqual([DUE_CHECK_OUTCOME.ACTED, DUE_CHECK_OUTCOME.SETTLED]);
      expect(rig.seen()).toEqual({ pushed: 1, turnEnds: 1 });
    }),
  );

  it.effect("settles a workflow start whose turn is gone", () =>
    Effect.gen(function* () {
      const rig = settledTurnRig();

      expect(yield* rig.provided(handled(randomUUID()))).toBe(DUE_CHECK_OUTCOME.SETTLED);
    }),
  );
});
