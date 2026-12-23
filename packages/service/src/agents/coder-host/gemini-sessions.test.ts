import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  INPUT_LINE,
  PERMISSION_MODE,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_HARNESS,
} from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import {
  type Agent,
  createAgent,
  readAgentRouting,
  recordAgentNativeSession,
  runnerLaunchOf,
  updateAgentPermissionModeCommitted,
} from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import {
  type KeyRing,
  parseKeyRing,
  sealProviderKey,
} from "@repo/database/models/provider-key-seal";
import {
  listProviderKeyRows,
  saveProviderKey,
  setProviderKeyStatus,
} from "@repo/database/models/provider-key-store";
import { runnerLinesPast } from "@repo/database/models/runner-line-store";
import { storeWriter } from "@repo/database/models/writer";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, startTask } from "@repo/database/testing";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import { AGENT_MACHINE, AGENT_PAYER } from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER, TURN_STATUS } from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { fakeHttpClientLayer } from "@repo/wire/testing";
import { and, eq, isNull } from "drizzle-orm";
import { Effect, Layer, Option, Redacted, Result } from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { sealGeminiPlan } from "../../accounts/gemini-plan-credential.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { AfterResponse } from "../../http/after-response.js";
import { fixtureAgentImage } from "../../testing/agent-image-fake.js";
import { GITHUB_APP_WITH_TOKENS } from "../../testing/github-app-fake.js";
import { instructionsHolding } from "../../testing/runner-rig.js";
import {
  launchRead,
  pulledInputLines,
  readGeminiConfig,
  runnerSandboxApi,
  runnerTook,
} from "../../testing/runner-sandbox-fake.js";
import { sandboxMachineLayer } from "../machine/sandbox-machine.js";
import { PLAN_REFUSAL, SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import { AgentImage } from "./agent-image.js";
import { geminiSessions } from "./gemini-sessions.js";
import { RUNNER_ENDED, runnerEnded } from "./runner-sessions.js";
import { TURN_HANDOVER } from "./runtime-sessions.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { TURN_DELIVERY } from "./turn-delivery-bounds.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);
const KEK = `1:${Buffer.alloc(32, 3).toString("base64")}`;
const INSTRUCTIONS = "You are a Vespin coding agent.";
const API_KEY = "gemini_fixture_account_key";

const PLAN_TOKEN =
  '{"access_token":"ya29.fixture-plan-access","refresh_token":"1//fixture-plan-refresh"}';

const PLAN_AUTH_STATE = '{"authType":"oauth-personal"}';

const turnsSettled = (conversationId: string) =>
  Effect.flatMap(Database, (db) =>
    db
      .update(turns)
      .set({ status: TURN_STATUS.SETTLED, settledAt: new Date(0) })
      .where(and(eq(turns.conversationId, conversationId), isNull(turns.settledAt))),
  );

interface Credentials {
  readonly plan?: "standing" | "refused";
  readonly key?: boolean;
}

const AGY_SESSION = "7a8dc184-3080-4a7d-adda-3b6851dc7b50";

const NO_KEYS: HostedEnvironmentValues = {
  posthogPersonalApiKey: undefined,
  posthogProjectId: undefined,
  posthogApiHost: undefined,
  posthogProjectApiKey: undefined,
  posthogIngestHost: undefined,
  cronSecret: undefined,
  githubWebhookSecret: undefined,
  providerKeyEncryptionKeys: Redacted.make(KEK),
  titleAnthropicApiKey: undefined,
  voiceOpenAiApiKey: undefined,
  suggestionsOpenAiApiKey: undefined,
  previewApiKeys: {},
  onPreview: false,
};

function ring(): KeyRing {
  const parsed = parseKeyRing(Redacted.make(KEK));

  if (Result.isFailure(parsed)) return assert.fail("not a ring");

  return parsed.success;
}

function services(api: ReturnType<typeof runnerSandboxApi>) {
  const http = Layer.merge(api.sandboxLayer, fakeHttpClientLayer(api.respond));

  return Layer.mergeAll(
    http,
    sandboxMachineLayer({ run: (effect) => Effect.runPromise(effect) }).pipe(Layer.provide(http)),
    GITHUB_APP_WITH_TOKENS.pipe(Layer.provide(http)),
    Layer.succeed(HostedEnvironment, NO_KEYS),
    Layer.succeed(AgentImage, {
      ...fixtureAgentImage(),
    }),
  );
}

const openAgent = (credentials: Credentials = { key: true }, onHostVm = false) =>
  Effect.gen(function* () {
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
    );
    const task = yield* startTask(userId, { name: "Teammate invitations" });
    const deviceId = randomUUID();

    if (onHostVm) {
      yield* registerDevice(userId, {
        id: deviceId,
        name: "Studio",
        ...DEVICE_LAYOUT,
        capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
      });
    }

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: "start-key",
      model: "google/gemini-4-neon",
      effort: "xhigh",
      descriptionSnapshot: "# Teammate invitations\n",
      prompt: null,
      repository: null,
      runtime: CONVERSATION_RUNTIME.GEMINI,
      payer: AGENT_PAYER.API_KEY,
      permissionMode: AGENT_PERMISSION_MODE.AUTO,
      ...(onHostVm
        ? { machine: AGENT_MACHINE.DEVICE, deviceId, sandboxProvider: SANDBOX_PROVIDER.HOST }
        : undefined),
    });

    assert.ok(Option.isSome(started));

    if (credentials.plan !== undefined) {
      const sealed = sealGeminiPlan(
        ring(),
        userId,
        { token: PLAN_TOKEN, authState: PLAN_AUTH_STATE },
        "1.5.21",
      );

      yield* saveProviderKey(
        userId,
        started.value.agent.organizationId,
        PROVIDER_KEY_PROVIDER.GOOGLE,
        PROVIDER_KEY_KIND.GEMINI_PLAN,
        sealed,
        "Google AI",
        null,
        new Date(0),
      );

      if (credentials.plan === "refused") {
        yield* setProviderKeyStatus(
          userId,
          started.value.agent.organizationId,
          PROVIDER_KEY_PROVIDER.GOOGLE,
          sealed.sealedKey,
          PROVIDER_KEY_STATUS.INVALID,
          new Date(0),
        );
      }
    }

    const owner = {
      userId,
      provider: PROVIDER_KEY_PROVIDER.GOOGLE,
      kind: PROVIDER_KEY_KIND.API_KEY,
    };

    if (credentials.key === true) {
      yield* saveProviderKey(
        userId,
        started.value.agent.organizationId,
        owner.provider,
        owner.kind,
        sealProviderKey(ring(), owner, Redacted.make(API_KEY)),
        "gemi…-key",
        null,
        new Date(0),
      );
    }

    return { userId, agent: started.value.agent };
  });

function sessionsFor(userId: string, sequence: { next: number }) {
  return geminiSessions({
    userId,
    eventsUrl: "https://app.test/api/agents/runner-events",
    linesUrl: "https://app.test/api/agents/runner-lines",
    mcpUrl: "https://app.test/api/agents/mcp",
    mcpToolTimeoutSeconds: 800,
    transcriptsUrl: "https://app.test/api/agents/runner-transcripts",
    picturesUrl: "https://app.test/api/agents/runner-pictures",
    tokenUrl: "https://app.test/api/agents/runner-token",
    integrations: () => Effect.succeed([]),
    agyToolLists: () => Effect.succeed({}),
    instructions: () => Effect.succeed(instructionsHolding(INSTRUCTIONS)),
    nextSequence: () => Effect.sync(() => sequence.next),
  });
}

const writtenLine = (agent: Agent, text: string) =>
  Effect.gen(function* () {
    const clientKey = randomUUID();
    const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
    yield* writer.writeAwaitingLine(
      { userId: agent.userId, conversationId: agent.conversationId },
      { text, clientKey, sender: { kind: MESSAGE_SENDER.APP } },
      Effect.succeed(true),
    );

    return {
      conversationId: agent.conversationId,
      turn: "typed" as const,
      message: text,
      lineId: sentLineId(clientKey),
    };
  });

it.layer(SUITE)("a coding agent's sessions on Gemini", (it) => {
  it.effect.each([
    { caseName: "reoffers the original line if the first runner missed it", took: false },
    { caseName: "does not reoffer a line the first runner took", took: true },
  ])("Gemini checks pickup after a cold cloud launch and $caseName", ({ took }) =>
    Effect.gen(function* () {
      const { userId, agent } = yield* openAgent();
      const api = runnerSandboxApi();
      const sequence = { next: 1 };
      const sessions = yield* sessionsFor(userId, sequence).pipe(Effect.provide(services(api)));
      const line = yield* writtenLine(agent, "Fix the invitations.");
      const opened = yield* sessions.open(line);

      if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) {
        return yield* Effect.die("the agent did not accept the message");
      }

      expect(yield* sessions.deliverTurn(opened.sessionId, agent.conversationId)).toBe(
        TURN_HANDOVER.AWAITED,
      );

      if (took) yield* runnerTook(agent.id);
      yield* TestClock.adjust(TURN_DELIVERY.TAKE_GRACE);
      sequence.next = 2;

      expect(yield* sessions.deliverTurn(opened.sessionId, agent.conversationId)).toBe(
        TURN_HANDOVER.HANDED,
      );

      const launched = (yield* launchRead(api.commands.at(-1), readGeminiConfig)).config;

      const offered = yield* runnerLinesPast(userId, agent.id, {
        after: 0,
        launch: launched.firstSequence,
        limit: 20,
      });

      expect(launched.firstSequence).toBe(took ? 1 : 2);

      const messages = pulledInputLines(offered.map(({ text }) => text)).flatMap((input) =>
        input.type === INPUT_LINE.MESSAGE ? [input.uuid] : [],
      );

      expect(messages).toEqual(took ? [] : [line.lineId]);
    }),
  );

  it.effect(
    "an agent on its starter's Gemini key launches with the key as GEMINI_API_KEY and nowhere else, resumes agy's session from the sandbox's own drive, after a stop too",
    () =>
      Effect.gen(function* () {
        const { userId, agent } = yield* openAgent();
        const api = runnerSandboxApi();
        const sequence = { next: 0 };
        const sessions = yield* sessionsFor(userId, sequence).pipe(Effect.provide(services(api)));
        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        const nextLaunch = Effect.gen(function* () {
          yield* runnerTook(agent.id);
          const launches = api.commands.length;
          const sent = yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "Go on."));
          yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
          assert.equal(sent.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
          assert.equal(api.commands.length, launches + 1);

          return (yield* launchRead(api.commands.at(-1), readGeminiConfig)).config;
        });

        const [first] = api.commands;
        assert.ok(first !== undefined);
        assert.equal(first.env[RUNNER_ENV.GEMINI_API_KEY], API_KEY);

        const launched = (yield* launchRead(first, readGeminiConfig)).config;
        assert.equal(launched.harness, RUNNER_HARNESS.GEMINI);
        assert.deepEqual([launched.model, launched.effort], ["gemini-4-neon", "xhigh"]);
        assert.equal(launched.session, undefined);
        assert.equal(launched.permissionMode, PERMISSION_MODE.AUTO);
        assert.equal(launched.instructions, INSTRUCTIONS);
        assert.equal(JSON.stringify([first.args, api.sandboxes]).includes(API_KEY), false);

        assert.equal(yield* recordAgentNativeSession(userId, agent.id, AGY_SESSION), true);
        yield* updateAgentPermissionModeCommitted(userId, agent.id, AGENT_PERMISSION_MODE.ASK);
        const resumed = yield* nextLaunch;
        assert.deepEqual(
          [resumed.session, resumed.permissionMode],
          [AGY_SESSION, PERMISSION_MODE.ASK],
        );

        sequence.next = 12;
        yield* runnerTook(agent.id);
        yield* turnsSettled(agent.conversationId);

        const ended = yield* runnerEnded({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 11,
          launch: yield* runnerLaunchOf(agent.id),
        }).pipe(Effect.provide(services(api)));

        assert.equal(ended, RUNNER_ENDED.LEFT);
        const kept = yield* nextLaunch;
        assert.deepEqual([kept.session, kept.firstSequence], [AGY_SESSION, 12]);

        sequence.next = 22;
        yield* runnerTook(agent.id);
        yield* turnsSettled(agent.conversationId);
        yield* runnerEnded({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 21,
          launch: yield* runnerLaunchOf(agent.id),
        }).pipe(Effect.provide(services(api)));
        api.failCreate.remaining = 1;
        yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "And the emails."));

        const refused = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const remade = (yield* launchRead(api.commands.at(-1), readGeminiConfig)).config;
        assert.ok(Result.isFailure(refused));
        assert.equal(remade.session, AGY_SESSION);
      }),
  );

  it.effect(
    "a turn's delivery whose sandbox stops before runner upload leaves its turn queued, and the delivery after it launches",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi({ pauses: true });
        const { userId, agent } = yield* openAgent();
        const sequence = { next: 0 };

        const sessions = yield* sessionsFor(userId, sequence).pipe(Effect.provide(services(api)));
        const opened = yield* sessions.open(yield* writtenLine(agent, "First turn."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        sequence.next = 12;
        yield* runnerTook(agent.id);
        yield* turnsSettled(agent.conversationId);
        yield* runnerEnded({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 11,
          launch: yield* runnerLaunchOf(agent.id),
        }).pipe(Effect.provide(services(api)));

        api.failWrite.remaining = 1;
        yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "Second turn."));

        const refused = yield* Effect.result(
          sessions.deliverTurn(opened.sessionId, agent.conversationId),
        );

        expect(Result.isFailure(refused)).toBe(true);

        const handed = yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        expect(handed).toBe(TURN_HANDOVER.AWAITED);
        expect(api.commands.length).toBe(2);
      }),
  );

  it.effect(
    "runnerEnded returns LINES_WAITING when a failed end still has an unaccepted line awaiting an open turn, and LEFT once no open turn awaits it",
    () =>
      Effect.gen(function* () {
        const api = runnerSandboxApi({ pauses: true });
        const { userId, agent } = yield* openAgent();
        const sequence = { next: 0 };

        const sessions = yield* sessionsFor(userId, sequence).pipe(Effect.provide(services(api)));
        const opened = yield* sessions.open(yield* writtenLine(agent, "First turn."));
        expect(opened.outcome).toBe(SESSION_SEND_OUTCOME.ACCEPTED);

        if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) return;
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        yield* runnerTook(agent.id);
        yield* turnsSettled(agent.conversationId);
        yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "Follow-up turn."));

        const launch = yield* runnerLaunchOf(agent.id);

        const withWaitingLine = yield* runnerEnded({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 11,
          reason: RUNNER_END.FAILED,
          launch,
        }).pipe(Effect.provide(services(api)));

        expect(withWaitingLine).toBe(RUNNER_ENDED.LINES_WAITING);

        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        yield* turnsSettled(agent.conversationId);

        const afterSettled = yield* runnerEnded({
          target: { userId, conversationId: agent.conversationId },
          sessionId: opened.sessionId,
          sequence: 21,
          reason: RUNNER_END.FAILED,
          launch: yield* runnerLaunchOf(agent.id),
        }).pipe(Effect.provide(services(api)));

        expect(afterSettled).toBe(RUNNER_ENDED.LEFT);
      }),
  );

  it.effect(
    "an agent on its starter's Google AI plan, ahead of the key, launches with agy's sign-in handed to its runner to write, with no key, no sandbox write of it, and its config on the plan",
    () =>
      Effect.gen(function* () {
        const { userId, agent } = yield* openAgent({ plan: "standing", key: true });
        const api = runnerSandboxApi();

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        const [first] = api.commands;
        assert.ok(first !== undefined);
        const read = yield* launchRead(first, readGeminiConfig);
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        const staged = api.uploads.flatMap((upload) => [...upload.values()]);

        expect({
          key: first.env[RUNNER_ENV.GEMINI_API_KEY],
          token: first.env[RUNNER_ENV.AGY_TOKEN],
          authState: first.env[RUNNER_ENV.AGY_AUTH_STATE],
          plan: read.config.plan,
          payer: routing.payer,
          staged: staged.some((each) => each.includes("fixture-plan")),
          config: JSON.stringify(read.config).includes("fixture-plan"),
          elsewhere: JSON.stringify([
            api.commands.map(({ args }) => args),
            api.runs,
            api.sandboxes,
          ]).includes("fixture-plan"),
        }).toEqual({
          key: undefined,
          token: PLAN_TOKEN,
          authState: PLAN_AUTH_STATE,
          plan: true,
          payer: AGENT_PAYER.GEMINI_SUBSCRIPTION,
          staged: false,
          config: false,
          elsewhere: false,
        });
      }),
  );

  it.effect(
    "a plan its sign-in was refused on is passed over for the key, and with no key the agent is refused as signed out, or as missing a plan where none is connected, and nothing is launched",
    () =>
      Effect.gen(function* () {
        const outcomeOf = (credentials: Credentials, onHostVm = false) =>
          Effect.gen(function* () {
            const { userId, agent } = yield* openAgent(credentials, onHostVm);
            const api = runnerSandboxApi();

            const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
              Effect.provide(services(api)),
            );

            const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));

            if (opened.outcome !== SESSION_SEND_OUTCOME.ACCEPTED) {
              return [opened.outcome, opened.planRefusal, api.commands.length];
            }

            yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

            return [opened.outcome, api.commands[0]?.env[RUNNER_ENV.GEMINI_API_KEY] !== undefined];
          });

        assert.deepEqual(yield* outcomeOf({ plan: "refused", key: true }), [
          SESSION_SEND_OUTCOME.ACCEPTED,
          true,
        ]);
        assert.deepEqual(yield* outcomeOf({ key: true }, true), [
          SESSION_SEND_OUTCOME.ACCEPTED,
          true,
        ]);
        assert.deepEqual(yield* outcomeOf({ plan: "refused" }), [
          SESSION_SEND_OUTCOME.FAILED,
          PLAN_REFUSAL.SIGNED_OUT,
          0,
        ]);
        assert.deepEqual(yield* outcomeOf({}), [SESSION_SEND_OUTCOME.FAILED, PLAN_REFUSAL.NONE, 0]);
      }),
  );

  it.effect(
    "a message to an agent running on its plan writes agy's sign-in back before the runner is handed it, not after the answer",
    () =>
      Effect.gen(function* () {
        const { userId, agent } = yield* openAgent({ plan: "standing" });
        const api = runnerSandboxApi();

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        yield* runnerTook(agent.id);

        const signIns = () =>
          api.uploads.filter((upload) => [...upload.values()].includes(PLAN_TOKEN));

        const before = signIns().length;
        const launches = api.commands.length;

        const sent = yield* sessions
          .send(opened.sessionId, yield* writtenLine(agent, "Go on."))
          .pipe(Effect.provideService(AfterResponse, { keep: () => Effect.void }));

        assert.deepEqual(
          [sent.outcome, api.commands.length, signIns().length],
          [SESSION_SEND_OUTCOME.ACCEPTED, launches, before + 1],
        );
      }),
  );

  it.effect(
    "a message to an agent running on its plan is refused as ineligible once a turn found the plan ineligible, as a launch on it would be",
    () =>
      Effect.gen(function* () {
        const { userId, agent } = yield* openAgent({ plan: "standing" });
        const api = runnerSandboxApi();

        const sessions = yield* sessionsFor(userId, { next: 0 }).pipe(
          Effect.provide(services(api)),
        );

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        yield* runnerTook(agent.id);

        const [plan] = yield* listProviderKeyRows(
          userId,
          agent.organizationId,
          PROVIDER_KEY_KIND.GEMINI_PLAN,
        );

        assert.ok(plan !== undefined);
        yield* setProviderKeyStatus(
          userId,
          agent.organizationId,
          PROVIDER_KEY_PROVIDER.GOOGLE,
          plan.sealedKey,
          PROVIDER_KEY_STATUS.INELIGIBLE,
          new Date(0),
        );

        const sent = yield* sessions.send(opened.sessionId, yield* writtenLine(agent, "Go on."));

        assert.deepEqual(
          [sent.outcome, sent.outcome === SESSION_SEND_OUTCOME.FAILED && sent.planRefusal],
          [SESSION_SEND_OUTCOME.FAILED, PLAN_REFUSAL.INELIGIBLE],
        );
      }),
  );
});
