import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent } from "@repo/database/models/agent-store";
import { DUE_CHECK_KIND, type DueCheck, DueCheckListener } from "@repo/database/models/due-checks";
import { registerPushDevice, setPushDeviceNotify } from "@repo/database/models/push-device-store";
import { type SettledAgentTurn, SettledTurnListener } from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { createTask, getTestDB, openWorkspace } from "@repo/database/testing";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { PUSH_ENVIRONMENT, PUSH_NOTIFY } from "@repo/features/push-device-wire";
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
import { posthogConfigured, posthogServing } from "../../testing/posthog-flags.js";
import { RIG_ENVIRONMENT } from "../../testing/runner-rig.js";
import { settledTurnListener } from "../coder-host/settled-turns.js";
import { WORKFLOW_START, WORKFLOW_START_DUE_CHECK } from "./due-check-outbox.js";
import { inProcessTurnSettledStarts, TurnSettledWorkflowStarts } from "./turn-settled-starts.js";
import { VESPIN_POST_TURN_STEP } from "./vespin-post-turn-steps.js";

const failedTurnOfAwayMember = Effect.gen(function* () {
  const db = yield* Database;
  const member = `user-${randomUUID()}`;
  yield* db.insert(user).values({ id: member, name: "Test User", email: `${member}@app.test` });

  const phone = {
    token: randomUUID().replaceAll("-", "").repeat(2),
    environment: PUSH_ENVIRONMENT.SANDBOX,
  };

  yield* registerPushDevice(yield* memberDb(member), { ...phone, bundleId: "dev.vespin.ios" });
  yield* setPushDeviceNotify(yield* memberDb(member), phone, PUSH_NOTIFY.AWAY);
  const organizationId = yield* openWorkspace(member);
  yield* connectAgentApiKeys(member);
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

const turnDurable = posthogServing(FEATURE_FLAG.DURABLE_AFTER_TURN_CLOUD);

const durableTurn = Effect.tap(failedTurnOfAwayMember, ({ organizationId }) =>
  Effect.sync(() => turnDurable(organizationId, true)),
);

const settledTurnRig = () => {
  const sender = recordingApnsSender();
  const analytics = recordingProductAnalytics();
  const after = keptAfterResponse();
  const armed: DueCheck[] = [];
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
      Effect.provideService(DueCheckListener, {
        heard: (check) =>
          Effect.sync(
            () => void (check.kind === DUE_CHECK_KIND.WORKFLOW_START && armed.push(check)),
          ),
      }),
      Effect.provide(posthogConfigured),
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

  return { seen, provided, onVercel, settledBy, armed, workflowStarts, afterResponse: after.run };
};

const heard = (turn: SettledAgentTurn) =>
  Effect.flatMap(SettledTurnListener, (listener) => listener.heard(turn));

const handled = (turnId: string) =>
  Effect.map(
    WORKFLOW_START_DUE_CHECK.handle(turnId, WORKFLOW_START.RECOVERS_AFTER_MS),
    (answer) => answer.outcome,
  );

it.layer(getTestDB())("a settled turn's workflow start", (it) => {
  it.effect("keeps the after-response chains, arming nothing, while its flag is off", () =>
    Effect.gen(function* () {
      const { turn } = yield* failedTurnOfAwayMember;
      const rig = settledTurnRig();

      yield* rig.onVercel(Effect.andThen(heard(turn), rig.settledBy({ pushed: 1, turnEnds: 1 })));

      expect({ started: rig.workflowStarts, armed: rig.armed }).toEqual({ started: [], armed: [] });
    }),
  );

  it.effect(
    "arms a start 30 s out and hands every step but the inline one to its workflow once its flag is on",
    () =>
      Effect.gen(function* () {
        const { turn } = yield* durableTurn;
        const rig = settledTurnRig();

        yield* rig.onVercel(Effect.andThen(heard(turn), rig.afterResponse));

        expect(rig.seen()).toEqual({ pushed: 0, turnEnds: 0 });
        expect(rig.armed).toEqual([
          {
            kind: DUE_CHECK_KIND.WORKFLOW_START,
            id: turn.turnId,
            dueAt: WORKFLOW_START.RECOVERS_AFTER_MS,
          },
        ]);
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
      const { turn } = yield* durableTurn;
      const rig = settledTurnRig();

      const outcome = yield* rig.onVercel(Effect.andThen(heard(turn), handled(turn.turnId)));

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
        const { turn } = yield* durableTurn;
        const rig = settledTurnRig();

        const outcome = yield* rig.provided(
          Effect.gen(function* () {
            yield* heard(turn);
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
      const { turn } = yield* durableTurn;
      const rig = settledTurnRig();

      const outcomes = yield* rig.provided(
        Effect.gen(function* () {
          yield* heard(turn);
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
