import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { createAgent, readAgentOfConversation } from "@repo/database/models/agent-store";
import { registerPushDevice, setPushDeviceNotify } from "@repo/database/models/push-device-store";
import {
  type SettledAgentTurn,
  SettledTurnListener,
  storeWriter,
  TURN_PAUSE,
} from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { createTask, getTestDB, openWorkspace } from "@repo/database/testing";
import {
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  type AgentFailure,
} from "@repo/features/agent-wire";
import { PUSH_ENVIRONMENT, PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { noNetwork } from "@repo/wire/testing";
import { DateTime, Effect, Layer, Option } from "effect";
import { SqlError, UnknownError } from "effect/sql/SqlError";
import { RUN_EVENT, RUN_STATUS, sessionKey, TURN_FAILURE } from "../../core.js";
import { dueCheckListener } from "../../due-checks/due-checks.js";
import { HostedEnvironment } from "../../environment.js";
import {
  recordingProductAnalytics,
  SERVER_EVENT,
  SERVER_TURN_DURATION,
  SERVER_TURN_OUTCOME,
} from "../../events/server-events.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { connectAgentApiKeys } from "../../testing/agent-credentials.js";
import { recordingApnsSender } from "../../testing/apns-fake.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import { RIG_ENVIRONMENT } from "../../testing/runner-rig.js";
import { PLAN_REFUSAL } from "../sessions/agent-sessions.js";
import { CODER_REFUSAL, HANDOVER_REFUSAL } from "./bounds.js";
import {
  type SettledTurnAgentRead,
  settledTurnListener,
  settledTurnListenerReading,
} from "./settled-turns.js";
import { hostAwayDetail } from "./status.js";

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

const heardWith = (read: SettledTurnAgentRead | undefined, turn: SettledAgentTurn) => {
  const sender = recordingApnsSender();
  const analytics = recordingProductAnalytics();

  return Effect.gen(function* () {
    yield* (yield* SettledTurnListener).heard(turn);

    return {
      pushed: sender.sent.length,
      turnEnds: analytics.recorded.filter((event) => event.name === SERVER_EVENT.TURN_END).length,
    };
  }).pipe(
    Effect.provide(
      (read === undefined ? settledTurnListener : settledTurnListenerReading(read)).pipe(
        Layer.provide(
          Layer.mergeAll(
            NO_GITHUB,
            Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT),
            Layer.succeed(SlackBot, slackBotOver(undefined)),
            memorySandbox().layer,
            sender.layer,
          ),
        ),
      ),
    ),
    Effect.provide(dueCheckListener),
    Effect.provide(Layer.mergeAll(sender.layer, memorySandbox().layer, analytics.layer, noNetwork)),
  );
};

it.layer(getTestDB())("a turn held before it starts", (it) => {
  it.effect("is counted as paused once, for the reason that first held it", () =>
    Effect.gen(function* () {
      const analytics = recordingProductAnalytics();
      const { userId, conversationId } = yield* failedTurnOfAwayMember;
      const target = { userId, conversationId };

      yield* Effect.gen(function* () {
        const writer = yield* storeWriter({ tools: {} });
        const until = DateTime.toDateUtc(DateTime.add(yield* DateTime.now, { hours: 1 }));
        yield* writer.enqueueTurn(target, {
          turnId: randomUUID(),
          origin: TURN_ORIGIN.TYPED,
          runtimeTurnId: "t0",
        });
        yield* writer.holdQueuedTurns(target, until, 60_000, true);
        yield* writer.holdQueuedTurns(target, until, 60_000, true);
        yield* writer.holdQueuedTurnsForDevice(target);
      }).pipe(
        Effect.provide(dueCheckListener),
        Effect.provide(Layer.mergeAll(analytics.layer, memorySandbox().layer, noNetwork)),
      );

      expect(analytics.recorded.map(({ name, properties }) => ({ name, properties }))).toEqual([
        {
          name: SERVER_EVENT.TURN_PAUSE,
          properties: {
            reason: TURN_PAUSE.USAGE_CAP,
            agent_kind: AGENT_KIND.CODER,
            machine: AGENT_MACHINE.VERCEL,
          },
        },
      ]);
    }),
  );
});

it.layer(getTestDB())("a settled turn's listeners", (it) => {
  it.effect("read the turn's agent once and still alert its member", () =>
    Effect.gen(function* () {
      const turn = yield* failedTurnOfAwayMember;
      let reads = 0;

      const counted: SettledTurnAgentRead = (settled) =>
        Effect.andThen(
          Effect.sync(() => void reads++),
          readAgentOfConversation(settled.userId, settled.conversationId),
        );

      const heard = yield* heardWith(counted, turn);

      expect({ reads, ...heard }).toEqual({ reads: 1, pushed: 1, turnEnds: 1 });
    }),
  );

  it.effect("alert the member through the default agent read", () =>
    Effect.gen(function* () {
      const turn = yield* failedTurnOfAwayMember;

      expect(yield* heardWith(undefined, turn)).toEqual({ pushed: 1, turnEnds: 1 });
    }),
  );

  it.effect("skip what needs the agent when its read fails, and still count the turn's end", () =>
    Effect.gen(function* () {
      const turn = yield* failedTurnOfAwayMember;

      const failing: SettledTurnAgentRead = () =>
        Effect.fail(
          new SqlError({ reason: new UnknownError({ cause: new Error("down"), message: "down" }) }),
        );

      expect(yield* heardWith(failing, turn)).toEqual({ pushed: 0, turnEnds: 1 });
    }),
  );
});

const COUNTED_FAILURES: readonly (readonly [
  string,
  Pick<SettledAgentTurn, "failure" | "failureDetail">,
  AgentFailure,
])[] = [
  [
    "a missing plan",
    {
      failure: TURN_FAILURE.MODEL,
      failureDetail: HANDOVER_REFUSAL.PLAN[PLAN_REFUSAL.NONE],
    },
    AGENT_FAILURE.PLAN_MISSING,
  ],
  [
    "a signed out plan",
    {
      failure: TURN_FAILURE.MODEL,
      failureDetail: HANDOVER_REFUSAL.PLAN[PLAN_REFUSAL.SIGNED_OUT],
    },
    AGENT_FAILURE.PLAN_SIGNED_OUT,
  ],
  [
    "a signed out machine",
    { failure: TURN_FAILURE.MODEL, failureDetail: CODER_REFUSAL.MACHINE_SIGNED_OUT },
    AGENT_FAILURE.MACHINE_SIGN_IN,
  ],
  [
    "a refused key, without the provider's words after it",
    {
      failure: TURN_FAILURE.MODEL,
      failureDetail: `${CODER_REFUSAL.ACCOUNT_KEY_REFUSED} 401: invalid key fixture-key`,
    },
    AGENT_FAILURE.PROVIDER_KEY,
  ],
  [
    "a host that went away, without its name",
    { failure: TURN_FAILURE.MACHINE_AWAY, failureDetail: hostAwayDetail("Fixture-MacBook.local") },
    AGENT_FAILURE.MACHINE_AWAY,
  ],
  [
    "a model failure nothing names, without its detail",
    { failure: TURN_FAILURE.MODEL, failureDetail: "500: words no refusal holds" },
    AGENT_FAILURE.MODEL,
  ],
  [
    "a stored failure outside the closed set, without its words",
    { failure: "words no failure holds", failureDetail: null },
    AGENT_FAILURE.OTHER,
  ],
];

it.layer(getTestDB())("a failed turn's counted end", (it) => {
  it.effect.each(COUNTED_FAILURES)("names %s", ([, failed, expected]) =>
    Effect.gen(function* () {
      const analytics = recordingProductAnalytics();
      const turn = yield* failedTurnOfAwayMember;

      yield* Effect.flatMap(SettledTurnListener, (listener) =>
        listener.heard({ ...turn, ...failed }),
      ).pipe(Effect.provide(analytics.layer));

      expect(analytics.recorded.map(({ name, properties }) => ({ name, properties }))).toEqual([
        {
          name: SERVER_EVENT.TURN_END,
          properties: {
            outcome: SERVER_TURN_OUTCOME.FAILED,
            failure: expected,
            duration: SERVER_TURN_DURATION.UNDER_1M,
            duration_ms: 0,
            agent_kind: AGENT_KIND.CODER,
          },
        },
      ]);
    }),
  );

  it.effect.each([
    [90_000.6, 90_001, SERVER_TURN_DURATION.UNDER_5M],
    [-1_500, 0, SERVER_TURN_DURATION.UNDER_1M],
  ] as const)("counts %d ms run as %d whole ms beside its bucket", ([ranMs, ms, bucket]) =>
    Effect.gen(function* () {
      const analytics = recordingProductAnalytics();
      const turn = yield* failedTurnOfAwayMember;

      yield* Effect.flatMap(SettledTurnListener, (listener) =>
        listener.heard({ ...turn, ranMs }),
      ).pipe(Effect.provide(analytics.layer));

      expect(analytics.recorded.map(({ properties }) => properties)).toEqual([
        expect.objectContaining({ duration: bucket, duration_ms: ms }),
      ]);
    }),
  );

  it.effect("counts no run time for a turn that ended in the queue", () =>
    Effect.gen(function* () {
      const analytics = recordingProductAnalytics();
      const { userId, conversationId } = yield* failedTurnOfAwayMember;
      const target = { userId, conversationId };
      const turnId = randomUUID();

      yield* Effect.gen(function* () {
        const writer = yield* storeWriter({ tools: {} });
        yield* writer.enqueueTurn(target, {
          turnId,
          origin: TURN_ORIGIN.TYPED,
          runtimeTurnId: "t0",
        });
        const ended = DateTime.add(yield* DateTime.now, { minutes: 10 });
        yield* writer.consume(target, {
          kind: RUN_EVENT.TURN_ENDED,
          conversationId: sessionKey(conversationId),
          turnId,
          sequence: 1,
          status: RUN_STATUS.FAILED,
          responseIds: [],
          at: DateTime.toEpochMillis(ended),
        });
      }).pipe(
        Effect.provide(dueCheckListener),
        Effect.provide(Layer.mergeAll(analytics.layer, memorySandbox().layer, noNetwork)),
      );

      expect(analytics.recorded.map(({ properties }) => properties)).toEqual([
        expect.objectContaining({ duration: SERVER_TURN_DURATION.UNDER_15M, duration_ms: 0 }),
      ]);
    }),
  );
});
