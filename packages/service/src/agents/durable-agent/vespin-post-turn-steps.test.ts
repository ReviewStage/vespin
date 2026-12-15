import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent } from "@repo/database/models/agent-store";
import { registerPushDevice, setPushDeviceNotify } from "@repo/database/models/push-device-store";
import type { SettledAgentTurn } from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { createTask, getTestDB, openWorkspace } from "@repo/database/testing";
import { POST_TURN_OUTCOME, RetryableError, runPostTurnSteps } from "@repo/durable-agent";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { PUSH_ENVIRONMENT, PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { DateTime, Effect, Layer, Option } from "effect";
import { SqlError, UnknownError } from "effect/sql/SqlError";
import { dueCheckListener } from "../../due-checks/due-checks.js";
import { HostedEnvironment } from "../../environment.js";
import { recordingProductAnalytics, SERVER_EVENT } from "../../events/server-events.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { connectAgentApiKeys } from "../../testing/agent-credentials.js";
import { recordingApnsSender } from "../../testing/apns-fake.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import { RIG_ENVIRONMENT } from "../../testing/runner-rig.js";
import {
  type SettledTurnAgentRead,
  VESPIN_POST_TURN_STEP,
  vespinPostTurnSteps,
} from "./vespin-post-turn-steps.js";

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

  return {
    userId: member,
    conversationId,
    turnId: turn?.id ?? "",
    status: TURN_STATUS.FAILED,
    failure: null,
    failureDetail: null,
    ranMs: 0,
  } satisfies SettledAgentTurn;
});

const serviceLayers = Layer.mergeAll(
  NO_GITHUB,
  Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT),
  Layer.succeed(SlackBot, slackBotOver(undefined)),
);

const ranWith = (read: SettledTurnAgentRead | undefined, turn: SettledAgentTurn) => {
  const sender = recordingApnsSender();
  const analytics = recordingProductAnalytics();

  return Effect.gen(function* () {
    const steps = yield* vespinPostTurnSteps(read);

    const reports = yield* Effect.promise(() =>
      runPostTurnSteps(steps, turn, { maxAttempts: 2, sleep: async () => {} }),
    );

    return {
      outcomes: Object.fromEntries(reports.map((report) => [report.name, report.outcome])),
      readFailures: reports.filter((report) => report.error instanceof RetryableError).length,
      pushed: sender.sent.length,
      turnEnds: analytics.recorded.filter((event) => event.name === SERVER_EVENT.TURN_END).length,
    };
  }).pipe(
    Effect.provide(serviceLayers),
    Effect.provide(dueCheckListener),
    Effect.provide(Layer.mergeAll(sender.layer, analytics.layer, memorySandbox().layer, noNetwork)),
  );
};

it.layer(getTestDB())("a settled turn's durable steps", (it) => {
  it.effect("run every after-turn chain through runPostTurnSteps and alert the member", () =>
    Effect.gen(function* () {
      const turn = yield* failedTurnOfAwayMember;

      expect(yield* ranWith(undefined, turn)).toEqual({
        outcomes: {
          [VESPIN_POST_TURN_STEP.COUNT]: POST_TURN_OUTCOME.DONE,
          [VESPIN_POST_TURN_STEP.LIVE_ACTIVITY]: POST_TURN_OUTCOME.DONE,
          [VESPIN_POST_TURN_STEP.STARTER_REPORT]: POST_TURN_OUTCOME.DONE,
          [VESPIN_POST_TURN_STEP.SLACK_POST]: POST_TURN_OUTCOME.DONE,
          [VESPIN_POST_TURN_STEP.GITHUB_POST]: POST_TURN_OUTCOME.DONE,
          [VESPIN_POST_TURN_STEP.PUSH]: POST_TURN_OUTCOME.DONE,
          [VESPIN_POST_TURN_STEP.ARCHIVE_RECONSIDER]: POST_TURN_OUTCOME.DONE,
          [VESPIN_POST_TURN_STEP.TASK_ARCHIVE]: POST_TURN_OUTCOME.DONE,
          [VESPIN_POST_TURN_STEP.RUN_OUTCOME]: POST_TURN_OUTCOME.DONE,
          [VESPIN_POST_TURN_STEP.CHIEF_OF_STAFF_ROUNDS]: POST_TURN_OUTCOME.DONE,
          [VESPIN_POST_TURN_STEP.QUEUE_AFTER_SETTLE]: POST_TURN_OUTCOME.DONE,
        },
        readFailures: 0,
        pushed: 1,
        turnEnds: 1,
      });
    }),
  );

  it.effect("retry what needs the agent when its read fails, and still count the turn", () =>
    Effect.gen(function* () {
      const turn = yield* failedTurnOfAwayMember;

      const failing: SettledTurnAgentRead = () =>
        Effect.fail(
          new SqlError({ reason: new UnknownError({ cause: new Error("down"), message: "down" }) }),
        );

      expect(yield* ranWith(failing, turn)).toEqual({
        outcomes: {
          [VESPIN_POST_TURN_STEP.COUNT]: POST_TURN_OUTCOME.DONE,
          [VESPIN_POST_TURN_STEP.LIVE_ACTIVITY]: POST_TURN_OUTCOME.DONE,
          [VESPIN_POST_TURN_STEP.STARTER_REPORT]: POST_TURN_OUTCOME.EXHAUSTED,
          [VESPIN_POST_TURN_STEP.SLACK_POST]: POST_TURN_OUTCOME.EXHAUSTED,
          [VESPIN_POST_TURN_STEP.GITHUB_POST]: POST_TURN_OUTCOME.EXHAUSTED,
          [VESPIN_POST_TURN_STEP.PUSH]: POST_TURN_OUTCOME.EXHAUSTED,
          [VESPIN_POST_TURN_STEP.ARCHIVE_RECONSIDER]: POST_TURN_OUTCOME.EXHAUSTED,
          [VESPIN_POST_TURN_STEP.TASK_ARCHIVE]: POST_TURN_OUTCOME.EXHAUSTED,
          [VESPIN_POST_TURN_STEP.RUN_OUTCOME]: POST_TURN_OUTCOME.EXHAUSTED,
          [VESPIN_POST_TURN_STEP.CHIEF_OF_STAFF_ROUNDS]: POST_TURN_OUTCOME.EXHAUSTED,
          [VESPIN_POST_TURN_STEP.QUEUE_AFTER_SETTLE]: POST_TURN_OUTCOME.DONE,
        },
        readFailures: 8,
        pushed: 0,
        turnEnds: 1,
      });
    }),
  );

  it.effect("hand on the queue as the one inline fast path", () =>
    Effect.gen(function* () {
      const turn = yield* failedTurnOfAwayMember;

      const steps = yield* vespinPostTurnSteps().pipe(
        Effect.provide(serviceLayers),
        Effect.provide(Layer.mergeAll(memorySandbox().layer, noNetwork)),
      );

      const inline = steps.filter((step) => step.inlineFastPath === true);

      expect(inline.map((step) => step.name)).toEqual([VESPIN_POST_TURN_STEP.QUEUE_AFTER_SETTLE]);

      const reports = yield* Effect.promise(() => runPostTurnSteps(inline, turn));

      expect(reports.map((report) => report.outcome)).toEqual([POST_TURN_OUTCOME.DONE]);
    }),
  );
});
