import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import {
  GEMINI_EVENT,
  INPUT_LINE,
  RUNNER_END,
  RUNNER_ENV,
  RUNNER_EVENT,
} from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import {
  type Agent,
  createAgent,
  latestTurnsOfReached,
  readAgent,
  readAgentRouting,
} from "@repo/database/models/agent-store";
import { conversationUsageOf } from "@repo/database/models/conversation-usage";
import { deviceAgentLinesWaiting } from "@repo/database/models/device-agent-store";
import { beatDevice, registerDevice } from "@repo/database/models/device-store";
import { recordHostVersion } from "@repo/database/models/host-store";
import { sealProviderKey, sealWorkspaceProviderKey } from "@repo/database/models/provider-key-seal";
import {
  listAccountProviderKeyRows,
  listProviderKeyRows,
  reorderSubscriptions,
  saveProviderKey,
  saveWorkspaceProviderKey,
  setPlanOfferedModels,
  setPlanStatus,
  setPlanUsage,
  setSubscriptionStopAt,
} from "@repo/database/models/provider-key-store";
import { turnOpeningLine } from "@repo/database/models/writer";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  deviceDb,
  getTestDB,
  openAccount,
  openWorkspace,
  startTask,
  WORKSPACE_ROLE,
  workspaceDb,
} from "@repo/database/testing";
import { HOSTED_API_ERROR } from "@repo/features";
import {
  AGENT_FAILURE,
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_PAYER,
  type AgentKind,
  type AgentPayer,
} from "@repo/features/agent-wire";
import {
  DEVICE_AGENT_LINE_KIND,
  DEVICE_CAPABILITY,
  deviceAgentLaunchSecretsSchema,
} from "@repo/features/device-agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
} from "@repo/features/provider-key-wire";
import { DESCRIPTION_ACTOR } from "@repo/features/task-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { SANDBOX_PROVIDER, TURN_STATUS, type WireRecord, type WireValue } from "@repo/wire";
import { HTTP_STATUS, jsonResponse, noNetwork, recordingHttpClient } from "@repo/wire/testing";
import { and, eq, ne, type SQL } from "drizzle-orm";
import {
  Clock,
  DateTime,
  Deferred,
  Duration,
  Effect,
  Layer,
  Logger,
  Option,
  Predicate,
  Redacted,
  Result,
  Schema,
} from "effect";
import { TestClock } from "effect/testing";
import { expect } from "vitest";
import { sealCodexDeviceCredentials } from "../../accounts/chatgpt-credentials.js";
import { spentResetCredit } from "../../accounts/chatgpt-reset-credits.js";
import { sealGeminiPlan } from "../../accounts/gemini-plan-credential.js";
import {
  API_KEY_LOOKUP,
  type ApiKeyLookup,
  agentApiKeyOf,
  KEY_REACH,
} from "../../accounts/own-api-key.js";
import { USER_ROLE } from "../../admin/admin-access.js";
import { TURN_FAILURE } from "../../core.js";
import { dueCheckListener } from "../../due-checks/due-checks.js";
import { HostedEnvironment } from "../../environment.js";
import { keptAfterResponse } from "../../http/after-response.js";
import { credentialMissing, HOSTED_REFUSAL, planLimitReached } from "../../http/http-effect.js";
import { appendSessionEntries } from "../../storage/session-segments.js";
import { saveNotes } from "../../tasks/description-notes.js";
import { fixtureAgentImage } from "../../testing/agent-image-fake.js";
import { memoryBlobStore } from "../../testing/blob-store-fake.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import {
  aheadOf,
  blocksOf,
  eventsRoute,
  instructionsHolding,
  type Launched,
  launchNamed,
  numbered,
  RIG_ENVIRONMENT,
  RIG_ORIGIN,
  resentOf,
  resumedBy,
  rigKeyRing,
  sandboxLaunch,
  wholeOf,
  wordsOf,
  writtenLine,
} from "../../testing/runner-rig.js";
import {
  launchRead,
  readGeminiConfig,
  readInputLine,
  readRunnerConfig,
  runnerSandboxApi,
} from "../../testing/runner-sandbox-fake.js";
import { added } from "../../testing/task-contents.js";
import { claimedDeviceAgentLine } from "../device-agent.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import { KEY_REFUSAL, PLAN_REFUSAL, SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import { AgentImage } from "./agent-image.js";
import { MESSAGE_AGENT_REFUSAL, messageRefusalWords } from "./agent-message.js";
import {
  AgentCredentialMissing,
  agentRuntimeChoice,
  launchPayerOf,
  markedRunnable,
  nextTurnPayerOf,
  planStandsAhead,
  roomAfterLimit,
  subscriptionStanding,
  unconnectedProviders,
} from "./agent-runtime-choice.js";
import { claudeCodeAdapter } from "./claude-code-sessions.js";
import { codexAdapter } from "./codex-sessions.js";
import { geminiAdapter } from "./gemini-sessions.js";
import { type RunnerSessionsOptions, runnerSessions } from "./runner-sessions.js";
import { failedCallRefusal, NativeAgentSessions } from "./runtime-sessions.js";
import { agentFailureOf } from "./status.js";
import { WAITED_TURN_DUE_CHECK } from "./waited-turn-due-check.js";

const SUITE = Layer.mergeAll(getTestDB(), memorySandbox().layer, memoryBlobStore().layer);

const SESSION = "00000000-0000-4000-8000-000000000001";
const THREAD = "00000000-0000-4000-8000-000000000002";
const CODEX_EXECUTABLE = "/Users/fixture/Library/Application Support/Vespin/codex/bin/codex";

const LIMIT_FOR = Duration.hours(1);

const FALLBACK = {
  NEXT_PLAN: "next_plan",
  API_KEY: "api_key",
  NEXT_KEY: "next_key",
  NONE: "none",
} as const;

type Fallback = (typeof FALLBACK)[keyof typeof FALLBACK];

const CLAUDE_TOP = { parent_tool_use_id: null, session_id: SESSION };

const geminiRefused = (lineId: string, detail: string): readonly unknown[] => [
  { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
  { type: GEMINI_EVENT.SESSION, sessionId: SESSION, made: true, modelId: "gemini-4-neon-high" },
  {
    type: RUNNER_EVENT.END,
    reason: RUNNER_END.FAILED,
    detail,
  },
];

const geminiOutOfQuota = (lineId: string) =>
  geminiRefused(
    lineId,
    "Error 429, Message: You exceeded your current quota, please check your plan and billing details., Status: RESOURCE_EXHAUSTED, Details: []",
  );

const codexNotification = (method: string, params: WireRecord) => ({
  method,
  params: { threadId: THREAD, turnId: "turn-1", ...params },
});

const HARNESS = {
  [CONVERSATION_RUNTIME.CLAUDE_CODE]: {
    model: "anthropic/claude-opus-5.5",
    planPayer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
    savePlan: (userId: string, workspaceId: string, add: boolean) => {
      const owner = {
        userId,
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      };

      return saveProviderKey({
        userId,
        workspaceId,
        provider: owner.provider,
        kind: owner.kind,
        sealed: sealProviderKey(rigKeyRing(), owner, Redacted.make(`sk-ant-oat01-${randomUUID()}`)),
        hint: "sk-ant-oat…",
        fastAccess: null,
        now: new Date(0),
        ...(add && { placement: { add: true } }),
      });
    },
    keyProvider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    limited: (lineId: string, resetsAt: number): readonly unknown[] => [
      { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
      { type: "system", subtype: "init", ...CLAUDE_TOP },
      {
        type: "rate_limit_event",
        rate_limit_info: {
          status: "rejected",
          rateLimitType: "five_hour",
          resetsAt: resetsAt / 1000,
        },
        uuid: randomUUID(),
        ...CLAUDE_TOP,
      },
      {
        type: "assistant",
        message: {
          id: "msg_limit",
          content: [{ type: "text", text: "You've hit your session limit · resets 5pm" }],
        },
        error: "rate_limit",
        uuid: randomUUID(),
        ...CLAUDE_TOP,
      },
      { type: "result", subtype: "success", is_error: true, ...CLAUDE_TOP },
      { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
    ],
    outOfQuota: (lineId: string): readonly unknown[] => [
      { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
      { type: "system", subtype: "init", ...CLAUDE_TOP },
      {
        type: "assistant",
        message: {
          id: "msg_credit",
          content: [{ type: "text", text: "Credit balance is too low" }],
        },
        error: "billing_error",
        uuid: randomUUID(),
        ...CLAUDE_TOP,
      },
      { type: "result", subtype: "success", is_error: true, ...CLAUDE_TOP },
      { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
    ],
    rateLimited: (lineId: string): readonly unknown[] => [
      { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
      { type: "system", subtype: "init", ...CLAUDE_TOP },
      {
        type: "assistant",
        message: {
          id: "msg_rate",
          content: [{ type: "text", text: "API Error: Request rejected (429)" }],
        },
        error: "rate_limit",
        uuid: randomUUID(),
        ...CLAUDE_TOP,
      },
      {
        type: "result",
        subtype: "success",
        is_error: true,
        api_error_status: 429,
        ...CLAUDE_TOP,
      },
      { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
    ],
    finished: (lineId: string): readonly unknown[] => [
      { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
      { type: "system", subtype: "init", ...CLAUDE_TOP },
      {
        type: "assistant",
        message: { id: "msg_done", content: [{ type: "text", text: "Done." }] },
        uuid: randomUUID(),
        ...CLAUDE_TOP,
      },
      { type: "result", subtype: "success", is_error: false, ...CLAUDE_TOP },
      { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
    ],
  },
  [CONVERSATION_RUNTIME.CODEX]: {
    model: "openai/gpt-6.1-sol",
    planPayer: AGENT_PAYER.CHATGPT_SUBSCRIPTION,
    savePlan: (userId: string, workspaceId: string, add: boolean) =>
      Effect.gen(function* () {
        const now = yield* DateTime.nowAsDate;
        const accessExpiresAt = new Date(now.getTime() + Duration.toMillis(Duration.hours(3)));

        const { sealed, hint } = sealCodexDeviceCredentials(rigKeyRing(), userId, {
          accessToken: `access-${randomUUID()}`,
          refreshToken: "refresh-0",
          idToken: "id-token-0",
          accountId: "chatgpt-subject",
          chatgptAccountId: "chatgpt-workspace",
          accessExpiresAt,
        });

        return yield* saveProviderKey({
          userId,
          workspaceId,
          provider: PROVIDER_KEY_PROVIDER.OPENAI,
          kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
          sealed,
          hint,
          fastAccess: null,
          now,
          accessExpiresAt,
          ...(add && { placement: { add: true } }),
        });
      }),
    keyProvider: PROVIDER_KEY_PROVIDER.OPENAI,
    limited: (lineId: string, resetsAt: number): readonly unknown[] => [
      { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
      codexNotification("turn/started", { turn: { id: "turn-1" } }),
      {
        method: "account/rateLimits/updated",
        params: {
          rateLimits: {
            limitId: null,
            limitName: null,
            primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: resetsAt / 1000 },
            secondary: null,
            rateLimitReachedType: "rate_limit_reached",
          },
        },
      },
      codexNotification("turn/completed", {
        turn: {
          id: "turn-1",
          status: "failed",
          error: {
            message: 'unexpected status 429: {"error":{"code":"usage_limit_reached"}}',
            codexErrorInfo: "usageLimitExceeded",
            additionalDetails: null,
          },
        },
      }),
      { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED },
    ],
    outOfQuota: (lineId: string): readonly unknown[] => [
      { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
      codexNotification("turn/started", { turn: { id: "turn-1" } }),
      codexNotification("turn/completed", {
        turn: {
          id: "turn-1",
          status: "failed",
          error: {
            message: 'unexpected status 429: {"error":{"code":"insufficient_quota"}}',
            codexErrorInfo: "usageLimitExceeded",
            additionalDetails: null,
          },
        },
      }),
      { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED },
    ],
    finished: (lineId: string): readonly unknown[] => [
      { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
      codexNotification("turn/started", { turn: { id: "turn-2" } }),
      codexNotification("turn/completed", { turn: { id: "turn-2", status: "completed" } }),
      { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
    ],
  },
  [CONVERSATION_RUNTIME.GEMINI]: {
    model: "google/gemini-4-neon",
    planPayer: AGENT_PAYER.GEMINI_SUBSCRIPTION,
    savePlan: (userId: string, workspaceId: string, _add: boolean) =>
      saveProviderKey({
        userId,
        workspaceId,
        provider: PROVIDER_KEY_PROVIDER.GOOGLE,
        kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
        sealed: sealGeminiPlan(
          rigKeyRing(),
          userId,
          { token: `{"refresh_token":"fixture-${randomUUID()}"}`, authState: undefined },
          "1.5.21",
        ),
        hint: "Google AI",
        fastAccess: null,
        now: new Date(0),
      }),
    keyProvider: PROVIDER_KEY_PROVIDER.GOOGLE,
    limited: (lineId: string, _resetsAt: number) =>
      geminiRefused(
        lineId,
        `⚠ Individual quota reached. Please upgrade your subscription to increase your limits. Resets in ${Duration.toHours(LIMIT_FOR)}h0m0s.`,
      ),
    outOfQuota: (lineId: string) => geminiOutOfQuota(lineId),
    finished: (lineId: string): readonly unknown[] => [
      { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
      {
        type: GEMINI_EVENT.SESSION,
        sessionId: SESSION,
        made: false,
        modelId: "gemini-4-neon-high",
      },
      { type: GEMINI_EVENT.PROMPT_ENDED, sessionId: SESSION, stopReason: "end_turn" },
      { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
    ],
  },
} as const;

type Harness = keyof typeof HARNESS;

const macLaunch = (userId: string, deviceId: string, lineId: string) =>
  Effect.gen(function* () {
    const claimed = Option.getOrThrow(
      yield* claimedDeviceAgentLine(yield* deviceDb(userId, deviceId), lineId).pipe(
        Effect.provide(Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT)),
      ),
    );

    assert.ok("secrets" in claimed);
    const secrets = Schema.decodeUnknownSync(deviceAgentLaunchSecretsSchema)(claimed.secrets);

    const [first, ...rest] = secrets.stdin
      .trimEnd()
      .split("\n")
      .map((line): WireValue => JSON.parse(line));

    const config = readRunnerConfig(first);
    const lines = rest.map(readInputLine);

    const launched: Launched = {
      bearer: secrets.env[RUNNER_ENV.BEARER] ?? "",
      launch: launchNamed(config),
      firstSequence: config.firstSequence,
      resume: resumedBy(config),
      ahead: lines.flatMap(aheadOf),
      texts: lines.flatMap(wordsOf),
      whole: lines.flatMap(wholeOf),
      blocks: lines.flatMap(blocksOf),
      resent: lines.flatMap(resentOf),
    };

    return launched;
  });

const accountWith = (
  harness: Harness,
  onMac: boolean,
  fallback: Fallback,
  kind: AgentKind = AGENT_KIND.CODER,
) =>
  Effect.gen(function* () {
    const spec = HARNESS[harness];
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
    );
    const workspaceId = yield* openWorkspace(userId);

    const saveKey = () => {
      const owner = { userId, provider: spec.keyProvider, kind: PROVIDER_KEY_KIND.API_KEY };

      return saveProviderKey({
        userId,
        workspaceId,
        provider: owner.provider,
        kind: owner.kind,
        sealed: sealProviderKey(rigKeyRing(), owner, Redacted.make(`sk-fixture-${randomUUID()}`)),
        hint: "sk-…",
        fastAccess: null,
        now: new Date(0),
      });
    };

    if (fallback !== FALLBACK.NEXT_KEY) yield* spec.savePlan(userId, workspaceId, false);

    if (fallback === FALLBACK.NEXT_PLAN) yield* spec.savePlan(userId, workspaceId, true);

    if (fallback === FALLBACK.API_KEY) yield* saveKey();

    if (fallback === FALLBACK.NEXT_KEY) {
      yield* saveKey();

      if (harness === CONVERSATION_RUNTIME.GEMINI) {
        yield* HARNESS[CONVERSATION_RUNTIME.CODEX].savePlan(userId, workspaceId, false);
      }

      yield* saveKey();
    }

    const deviceId = randomUUID();

    if (onMac) {
      yield* registerDevice(userId, {
        id: deviceId,
        name: "Studio",
        ...DEVICE_LAYOUT,
        codexExecutable: CODEX_EXECUTABLE,
        capabilities: fallback === FALLBACK.NONE ? [] : [DEVICE_CAPABILITY.ACCOUNT_CREDENTIALS],
      });
    }

    const task = yield* startTask(userId, { name: "Teammate invitations" });

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: spec.model,
      effort: "high",
      descriptionSnapshot: "# Teammate invitations\n",
      prompt: null,
      repository: null,
      runtime: harness,
      kind,
      ...(onMac ? { machine: AGENT_MACHINE.DEVICE, deviceId } : undefined),
    });

    const agent = Option.getOrThrow(started).agent;

    const api = runnerSandboxApi();
    const sequence = { next: 1 };

    const options: RunnerSessionsOptions = {
      userId,
      eventsUrl: `${RIG_ORIGIN}/api/agents/runner/events`,
      linesUrl: `${RIG_ORIGIN}/api/agents/runner-lines`,
      mcpUrl: `${RIG_ORIGIN}/api/agents/mcp`,
      mcpToolTimeoutSeconds: 800,
      transcriptsUrl: `${RIG_ORIGIN}/api/agents/runner-transcripts`,
      picturesUrl: `${RIG_ORIGIN}/api/agents/runner-pictures`,
      tokenUrl: `${RIG_ORIGIN}/api/agents/runner-token`,
      integrations: () => Effect.succeed([]),
      agyToolLists: () => Effect.succeed({}),
      instructions: () => Effect.succeed(instructionsHolding("You are a Vespin coding agent.")),
      nextSequence: () => Effect.sync(() => sequence.next),
    };

    const built =
      harness === CONVERSATION_RUNTIME.CODEX
        ? runnerSessions(codexAdapter(options), options)
        : harness === CONVERSATION_RUNTIME.GEMINI
          ? runnerSessions(geminiAdapter(options), options)
          : runnerSessions(claudeCodeAdapter(options), options);

    const environment = Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT);

    const sessions = yield* built.pipe(
      Effect.provide(
        Layer.mergeAll(
          api.layer,
          agentMachinesLayer({ run: (effect) => Effect.runPromise(effect) }).pipe(
            Layer.provide(Layer.merge(api.layer, environment)),
          ),
          environment,
          NO_GITHUB,
          Layer.succeed(AgentImage, {
            ...fixtureAgentImage(),
          }),
        ),
      ),
    );

    const claimed: Launched[] = [];
    const readLaunches = new Map<string, Launched>();
    const writtenTo = new Map<string, number>();

    const launches = onMac
      ? Effect.gen(function* () {
          const waiting = yield* deviceAgentLinesWaiting(yield* deviceDb(userId, deviceId));
          const after: string[][] = claimed.map(() => []);

          for (const line of waiting) {
            if (line.kind === DEVICE_AGENT_LINE_KIND.LAUNCH) {
              claimed.push(yield* macLaunch(userId, deviceId, line.id));
              after.push([]);
            }

            if (line.kind !== DEVICE_AGENT_LINE_KIND.MESSAGE) continue;
            const into = writtenTo.get(line.id) ?? claimed.length - 1;
            writtenTo.set(line.id, into);
            const lines = String(line.payload.text).trimEnd().split("\n");
            after[into]?.push(...lines.flatMap((each) => wordsOf(readInputLine(JSON.parse(each)))));
          }

          return claimed.map((launch, index) => ({
            ...launch,
            texts: [...launch.texts, ...(after[index] ?? [])],
          }));
        })
      : Effect.forEach(api.commands, (command) => {
          const read = readLaunches.get(command.id);

          return read === undefined
            ? Effect.tap(sandboxLaunch(userId, command), (launched) =>
                Effect.sync(() => readLaunches.set(command.id, launched)),
              )
            : Effect.succeed(read);
        });

    const beat = onMac ? Effect.asVoid(beatDevice(yield* deviceDb(userId, deviceId))) : Effect.void;

    return { userId, workspaceId, agent, api, sessions, sequence, launches, beat };
  });

type Sessions = Effect.Success<ReturnType<typeof accountWith>>["sessions"];

const reaching = (userId: string, sessions: Sessions) =>
  Layer.succeed(NativeAgentSessions, {
    sessions: (_runtime, account) =>
      account === userId ? Option.some(Effect.succeed(sessions)) : Option.none(),
  });

interface FallbackCase {
  readonly name: string;
  readonly harness: keyof typeof HARNESS;
  readonly onMac: boolean;
  readonly fallback: Fallback;
  readonly payer: AgentPayer;
  readonly kind?: AgentKind;
}

const CASES = [CONVERSATION_RUNTIME.CLAUDE_CODE, CONVERSATION_RUNTIME.CODEX].flatMap(
  (harness): FallbackCase[] => [
    ...Object.values(FALLBACK).map((fallback) => ({
      name: `${harness} in the cloud, ${fallback}`,
      harness,
      onMac: false,
      fallback,
      payer:
        fallback === FALLBACK.API_KEY || fallback === FALLBACK.NEXT_KEY
          ? AGENT_PAYER.API_KEY
          : HARNESS[harness].planPayer,
    })),
    {
      name: `${harness} on a Mac, ${FALLBACK.NONE}`,
      harness,
      onMac: true,
      fallback: FALLBACK.NONE,
      payer: AGENT_PAYER.MAC_SIGN_IN,
    },
    {
      name: `${harness} on a Mac, ${FALLBACK.API_KEY}`,
      harness,
      onMac: true,
      fallback: FALLBACK.API_KEY,
      payer:
        harness === CONVERSATION_RUNTIME.CLAUDE_CODE
          ? AGENT_PAYER.CLAUDE_SUBSCRIPTION
          : AGENT_PAYER.API_KEY,
    },
  ],
);

const GEMINI_CASES: readonly FallbackCase[] = [
  FALLBACK.API_KEY,
  FALLBACK.NEXT_KEY,
  FALLBACK.NONE,
].map((fallback) => ({
  name: `${CONVERSATION_RUNTIME.GEMINI} in the cloud, ${fallback}`,
  harness: CONVERSATION_RUNTIME.GEMINI,
  onMac: false,
  fallback,
  payer: fallback === FALLBACK.NONE ? AGENT_PAYER.GEMINI_SUBSCRIPTION : AGENT_PAYER.API_KEY,
}));

const MANAGER_CASES: readonly FallbackCase[] = [
  CONVERSATION_RUNTIME.CLAUDE_CODE,
  CONVERSATION_RUNTIME.CODEX,
  CONVERSATION_RUNTIME.GEMINI,
].map((harness) => ({
  name: `a Manager on ${harness} in the cloud, ${FALLBACK.NONE}`,
  harness,
  onMac: false,
  fallback: FALLBACK.NONE,
  payer: HARNESS[harness].planPayer,
  kind: AGENT_KIND.MANAGER,
}));

it.layer(SUITE)("a turn its plan's limit cuts short", (it) => {
  it.effect.each([...CASES, ...GEMINI_CASES, ...MANAGER_CASES])(
    "goes on with the next payer, or at the reset, its relaunch handed the turn's line, and finishes: $name",
    ({ harness, onMac, fallback, payer, kind }) =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.now());
        const spec = HARNESS[harness];

        const { userId, agent, sessions, sequence, launches, beat } = yield* accountWith(
          harness,
          onMac,
          fallback,
          kind,
        );

        const retried = yield* Deferred.make<void>();

        const reached = reaching(userId, {
          ...sessions,
          retry: (sessionId, message, replayed) =>
            Effect.ensuring(
              sessions.retry(sessionId, message, replayed),
              Deferred.succeed(retried, undefined),
            ),
        });

        const timers = Layer.succeedContext(
          yield* Layer.build(dueCheckListener.pipe(Layer.provide(Layer.merge(reached, noNetwork)))),
        );

        const post = yield* eventsRoute(Layer.merge(reached, timers));

        const sent = yield* writtenLine(agent, "Fix the invitations.");
        const opened = yield* sessions.open(sent);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(opened));
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const [first] = yield* launches;
        assert.ok(first !== undefined);
        const limitedOn = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

        const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(LIMIT_FOR);

        const limited = numbered(
          first.firstSequence,
          fallback === FALLBACK.NEXT_KEY
            ? spec.outOfQuota(sent.lineId)
            : spec.limited(sent.lineId, resetsAt),
        );

        sequence.next = first.firstSequence + limited.length;
        assert.equal(yield* post(first, limited), 200);

        if (fallback === FALLBACK.NONE) {
          yield* TestClock.adjust(Duration.subtract(LIMIT_FOR, Duration.seconds(1)));
          assert.equal((yield* launches).length, 1);
          yield* beat;
          yield* TestClock.adjust(Duration.seconds(1));
          yield* Deferred.await(retried);
        }

        const all = yield* launches;
        assert.equal(all.length, 2);
        const [, second] = all;
        assert.ok(second !== undefined);
        assert.deepEqual(second.texts, ["Fix the invitations."]);
        assert.deepEqual(second.resent, [true]);
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        assert.deepEqual(
          [routing.payer, routing.subscriptionId === limitedOn.subscriptionId],
          [payer, fallback === FALLBACK.NONE],
        );

        const finished = numbered(second.firstSequence, spec.finished(sent.lineId));
        assert.equal(yield* post(second, finished), 200);

        const turn = (yield* latestTurnsOfReached([agent.conversationId])).get(
          agent.conversationId,
        );

        assert.deepEqual([turn?.status, agentFailureOf(turn)], [TURN_STATUS.SETTLED, undefined]);
      }),
  );

  it.effect(
    "replays the conversation in a session of its own where the next plan's organization cannot continue the one it had, and leaves that plan standing",
    () =>
      Effect.gen(function* () {
        const spec = HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE];
        const run = yield* accountWith(CONVERSATION_RUNTIME.CLAUDE_CODE, false, FALLBACK.NEXT_PLAN);
        const { userId, workspaceId, agent, sessions, sequence, launches } = run;
        const target = { userId, conversationId: agent.conversationId };
        const post = yield* eventsRoute(reaching(userId, sessions));
        const sent = yield* writtenLine(agent, "Fix the invitations.");
        const opened = yield* sessions.open(sent);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(opened));
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);

        const said = (launch: Launched | undefined, events: readonly unknown[]) =>
          Effect.gen(function* () {
            assert.ok(launch !== undefined);
            const posted = numbered(sequence.next, events);
            sequence.next += posted.length;
            assert.equal(yield* post(launch, posted), 200);
            yield* TestClock.adjust(Duration.seconds(1));
          });

        const [first] = yield* launches;
        yield* said(first, [
          ...spec.finished(sent.lineId).slice(0, -1),
          { type: RUNNER_EVENT.IDLE },
        ]);
        yield* appendSessionEntries(
          target,
          { projectKey: "-workspace-repository", sessionId: SESSION },
          [{ type: "user", uuid: randomUUID(), parentUuid: null }],
        );

        const next = yield* writtenLine(agent, "Now the reminders.");
        const taken = yield* sessions.send(opened.sessionId, next);
        assert.equal(taken.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
        const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(LIMIT_FOR);
        yield* said(first, spec.limited(next.lineId, resetsAt));

        const refusal =
          "API Error: 403 This conversation can't be continued in this organization. Sign in to the other organization where it was used, use that organization's API key, or start a new conversation.";

        const [, second] = yield* launches;
        yield* said(second, [
          { type: RUNNER_EVENT.ACCEPTED, uuid: next.lineId },
          { type: "system", subtype: "init", ...CLAUDE_TOP },
          {
            type: "assistant",
            message: { id: "msg_refused", content: [{ type: "text", text: refusal }] },
            error: "authentication_failed",
            api_error_status: 403,
            api_error_type: "permission_error",
            ...CLAUDE_TOP,
          },
          {
            type: "result",
            subtype: "success",
            is_error: true,
            api_error_status: 403,
            result: refusal,
            ...CLAUDE_TOP,
          },
          { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
        ]);

        const [, , third, ...more] = yield* launches;
        assert.ok(third !== undefined, "the turn was not launched again");

        assert.deepEqual([second?.resume, third.resume, more.length], [SESSION, undefined, 0]);
        assert.match(third.whole.join("\n"), /Said: Done\.[\s\S]*Now the reminders\./);

        const plans = yield* listProviderKeyRows(
          userId,
          workspaceId,
          PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        );

        assert.deepEqual(
          plans.map((plan) => plan.status),
          [PROVIDER_KEY_STATUS.LIMIT_REACHED, PROVIDER_KEY_STATUS.UNVERIFIED],
        );

        yield* said(third, spec.finished(next.lineId));

        const turn = (yield* latestTurnsOfReached([agent.conversationId])).get(
          agent.conversationId,
        );

        assert.deepEqual([turn?.status, agentFailureOf(turn)], [TURN_STATUS.SETTLED, undefined]);
      }),
  );

  it.effect("keeps the tokens its plan paid for apart from those of the key it goes on with", () =>
    Effect.gen(function* () {
      const harness = CONVERSATION_RUNTIME.CLAUDE_CODE;
      const spec = HARNESS[harness];
      const run = yield* accountWith(harness, false, FALLBACK.API_KEY);
      const post = yield* eventsRoute(reaching(run.userId, run.sessions));
      const sent = yield* writtenLine(run.agent, "Fix the invitations.");
      const opened = yield* run.sessions.open(sent);
      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
      yield* run.sessions.deliverTurn(opened.sessionId, run.agent.conversationId);
      const [first] = yield* run.launches;
      assert.ok(first !== undefined);
      const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(LIMIT_FOR);

      const spending = (events: readonly unknown[], inputTokens: number) =>
        events.map((event) =>
          Predicate.hasProperty(event, "type") && event.type === "result"
            ? { ...event, usage: { input_tokens: inputTokens, output_tokens: 1 } }
            : event,
        );

      const limited = numbered(
        first.firstSequence,
        spending(spec.limited(sent.lineId, resetsAt), 1_000),
      );

      run.sequence.next = first.firstSequence + limited.length;
      assert.equal(yield* post(first, limited), 200);
      const [, second] = yield* run.launches;
      assert.ok(second !== undefined);
      const finished = numbered(second.firstSequence, spending(spec.finished(sent.lineId), 20));
      assert.equal(yield* post(second, finished), 200);

      const { whole, shares } = yield* conversationUsageOf(run.userId, run.agent.conversationId);

      assert.deepEqual(
        [whole.turns, whole.inputTokens, shares.map((share) => [share.payer, share.inputTokens])],
        [
          1,
          1_020,
          [
            [spec.planPayer, 1_000],
            [AGENT_PAYER.API_KEY, 20],
          ],
        ],
      );
    }),
  );

  it.effect("fails at once where the reset it names has passed", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(REFUSED_AT);
      const harness = CONVERSATION_RUNTIME.CLAUDE_CODE;
      const run = yield* accountWith(harness, false, FALLBACK.NONE);
      const post = yield* eventsRoute(reaching(run.userId, run.sessions));
      const sent = yield* writtenLine(run.agent, "Fix the invitations.");
      const opened = yield* run.sessions.open(sent);
      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
      yield* run.sessions.deliverTurn(opened.sessionId, run.agent.conversationId);
      const [first] = yield* run.launches;
      assert.ok(first !== undefined);
      const past = REFUSED_AT - Duration.toMillis(LIMIT_FOR);
      const limited = numbered(first.firstSequence, HARNESS[harness].limited(sent.lineId, past));
      run.sequence.next = first.firstSequence + limited.length;
      assert.equal(yield* post(first, limited), 200);

      const turn = (yield* latestTurnsOfReached([run.agent.conversationId])).get(
        run.agent.conversationId,
      );

      assert.deepEqual(
        [turn?.status, agentFailureOf(turn), (yield* run.launches).length],
        [TURN_STATUS.FAILED, AGENT_FAILURE.PLAN_LIMIT, 1],
      );
    }),
  );

  it.effect(
    "waits on a plan's reset beside a refused API key, and goes on with the key once a later turn finished on it",
    () =>
      Effect.gen(function* () {
        const spec = HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE];

        const launchesAfterLimit = (finishedSince: boolean) =>
          Effect.gen(function* () {
            const run = yield* accountWith(
              CONVERSATION_RUNTIME.CLAUDE_CODE,
              false,
              FALLBACK.API_KEY,
            );

            const [key] = yield* listProviderKeyRows(
              run.userId,
              run.workspaceId,
              PROVIDER_KEY_KIND.API_KEY,
            );

            assert.ok(key !== undefined);

            const keyFound = (
              status: typeof PROVIDER_KEY_STATUS.INVALID | typeof PROVIDER_KEY_STATUS.VERIFIED,
            ) =>
              Effect.gen(function* () {
                yield* TestClock.adjust(Duration.minutes(1));
                const now = yield* DateTime.nowAsDate;

                yield* setPlanStatus({
                  userId: run.userId,
                  provider: spec.keyProvider,
                  kind: PROVIDER_KEY_KIND.API_KEY,
                  status,
                  limitResetsAt: undefined,
                  savedBy: now,
                  now,
                  subscriptionId: key.id,
                });
              });

            yield* keyFound(PROVIDER_KEY_STATUS.INVALID);

            if (finishedSince) yield* keyFound(PROVIDER_KEY_STATUS.VERIFIED);

            const post = yield* eventsRoute(reaching(run.userId, run.sessions));
            const sent = yield* writtenLine(run.agent, "Fix the invitations.");
            const opened = yield* run.sessions.open(sent);
            assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
            yield* run.sessions.deliverTurn(opened.sessionId, run.agent.conversationId);
            const [first] = yield* run.launches;
            assert.ok(first !== undefined);
            const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(LIMIT_FOR);
            const limited = numbered(first.firstSequence, spec.limited(sent.lineId, resetsAt));
            run.sequence.next = first.firstSequence + limited.length;
            assert.equal(yield* post(first, limited), 200);
            const routing = Option.getOrThrow(yield* readAgentRouting(run.userId, run.agent.id));

            return [(yield* run.launches).length, routing.payer];
          });

        assert.deepEqual(yield* launchesAfterLimit(false), [1, spec.planPayer]);
        assert.deepEqual(yield* launchesAfterLimit(true), [2, AGENT_PAYER.API_KEY]);
      }),
  );

  it.effect(
    "a Google AI plan's limit Google named no reset for is passed over for 10 minutes, as a key's is",
    () =>
      Effect.gen(function* () {
        const spec = HARNESS[CONVERSATION_RUNTIME.GEMINI];

        const limitedTurn = (sentBy: (agent: Agent) => ReturnType<typeof writtenLine>) =>
          Effect.gen(function* () {
            const run = yield* accountWith(CONVERSATION_RUNTIME.GEMINI, false, FALLBACK.API_KEY);
            const post = yield* eventsRoute(reaching(run.userId, run.sessions));
            const sent = yield* sentBy(run.agent);
            const opened = yield* run.sessions.open(sent);
            assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
            yield* run.sessions.deliverTurn(opened.sessionId, run.agent.conversationId);
            const [first] = yield* run.launches;
            assert.ok(first !== undefined);
            const limited = numbered(first.firstSequence, spec.outOfQuota(sent.lineId));
            run.sequence.next = first.firstSequence + limited.length;
            assert.equal(yield* post(first, limited), 200);

            return { ...run, relaunched: (yield* run.launches).length === 2 };
          });

        const own = yield* limitedTurn((agent) => writtenLine(agent, "Fix the invitations."));
        assert.equal(own.relaunched, true);

        const next = nextTurnPayerOf(
          own.userId,
          own.workspaceId,
          MODEL_PROVIDER.GOOGLE,
          KEY_REACH.CLOUD,
        ).pipe(
          Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
          Effect.provide(
            recordingHttpClient(() => jsonResponse({}, HTTP_STATUS.SERVER_ERROR)).layer,
          ),
        );

        const onKey = yield* next;
        yield* TestClock.adjust(Duration.minutes(10));
        const onPlan = yield* next;

        assert.deepEqual(
          [onKey.payer, onPlan.payer],
          [AGENT_PAYER.API_KEY, AGENT_PAYER.GEMINI_SUBSCRIPTION],
        );
      }),
  );

  it.effect(
    "a model a Google AI plan doesn't offer is paid by the next key, and one it offers by the plan",
    () =>
      Effect.gen(function* () {
        const run = yield* accountWith(CONVERSATION_RUNTIME.GEMINI, false, FALLBACK.API_KEY);
        const { userId, workspaceId } = run;

        const [plan] = yield* listProviderKeyRows(
          userId,
          workspaceId,
          PROVIDER_KEY_KIND.GEMINI_PLAN,
        );

        assert.ok(plan !== undefined);

        const payerOf = (model: string) =>
          nextTurnPayerOf(
            userId,
            workspaceId,
            MODEL_PROVIDER.GOOGLE,
            KEY_REACH.CLOUD,
            API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE,
            model,
          ).pipe(
            Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
            Effect.provide(recordingHttpClient(() => jsonResponse({})).layer),
            Effect.map((turn) => turn.payer),
          );

        const unread = yield* payerOf("google/gemini-4-neon");
        yield* setPlanOfferedModels({
          userId,
          provider: PROVIDER_KEY_PROVIDER.GOOGLE,
          kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
          models: ["gemini-helium", "gemini-4-hydrogen"],
          savedBy: plan.createdAt,
          subscriptionId: plan.id,
        });

        assert.deepEqual(
          [
            unread,
            yield* payerOf("google/gemini-4-neon"),
            yield* payerOf("google/gemini-4-hydrogen"),
          ],
          [AGENT_PAYER.GEMINI_SUBSCRIPTION, AGENT_PAYER.API_KEY, AGENT_PAYER.GEMINI_SUBSCRIPTION],
        );
      }),
  );

  it.effect(
    "a model no Google AI plan offers, with no key to pay, is tried on the plan by its id, so the launch refreshes its models",
    () =>
      Effect.gen(function* () {
        const userId = yield* openAccount;
        const workspaceId = yield* openWorkspace(userId);
        yield* HARNESS[CONVERSATION_RUNTIME.GEMINI].savePlan(userId, workspaceId, false);
        const kind = PROVIDER_KEY_KIND.GEMINI_PLAN;
        const [plan] = yield* listProviderKeyRows(userId, workspaceId, kind);
        assert.ok(plan !== undefined);

        yield* setPlanOfferedModels({
          userId,
          provider: PROVIDER_KEY_PROVIDER.GOOGLE,
          kind,
          models: ["gemini-4-hydrogen"],
          savedBy: plan.createdAt,
          subscriptionId: plan.id,
        });

        const turn = yield* nextTurnPayerOf(
          userId,
          workspaceId,
          MODEL_PROVIDER.GOOGLE,
          KEY_REACH.CLOUD,
          API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE,
          "google/gemini-4-neon",
        ).pipe(
          Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
          Effect.provide(recordingHttpClient(() => jsonResponse({})).layer),
        );

        assert.deepEqual(turn, {
          payer: AGENT_PAYER.GEMINI_SUBSCRIPTION,
          subscriptionId: plan.id,
        });
      }),
  );
});

it.layer(SUITE)("a manager whose plan leaves its model out", (it) => {
  const NEON = "google/gemini-4-neon";
  const HYDROGEN = "google/gemini-4-hydrogen";
  const spec = HARNESS[CONVERSATION_RUNTIME.GEMINI];

  const managerOn = (fallback: Fallback) =>
    Effect.gen(function* () {
      const run = yield* accountWith(
        CONVERSATION_RUNTIME.GEMINI,
        false,
        fallback,
        AGENT_KIND.MANAGER,
      );

      const { userId, workspaceId, agent, api, sessions, sequence, launches } = run;

      const offering = (models: readonly string[]) =>
        Effect.gen(function* () {
          const [plan] = yield* listProviderKeyRows(
            userId,
            workspaceId,
            PROVIDER_KEY_KIND.GEMINI_PLAN,
          );

          assert.ok(plan !== undefined);
          yield* setPlanOfferedModels({
            userId,
            provider: PROVIDER_KEY_PROVIDER.GOOGLE,
            kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
            models,
            savedBy: plan.createdAt,
            subscriptionId: plan.id,
          });
        });

      const handed = Effect.gen(function* () {
        const { config, lines } = yield* launchRead(api.commands.at(-1), readGeminiConfig);

        const switched = lines.flatMap((line) =>
          line.type === INPUT_LINE.MODEL ? [line.model] : [],
        );

        return { launches: api.commands.length, model: switched.at(-1) ?? config.model };
      });

      const standing = Effect.gen(function* () {
        const held = Option.getOrThrow(yield* readAgent(userId, agent.id));

        const turn = (yield* latestTurnsOfReached([agent.conversationId])).get(
          agent.conversationId,
        );

        return {
          chosen: held.model,
          fallback: held.fallbackModel,
          status: turn?.status,
          failure: agentFailureOf(turn),
        };
      });

      const post = yield* eventsRoute(reaching(userId, sessions));

      const said = (events: readonly unknown[]) =>
        Effect.gen(function* () {
          const launch = (yield* launches).at(-1);
          assert.ok(launch !== undefined);
          const posted = numbered(sequence.next, events);
          sequence.next += posted.length;
          assert.equal(yield* post(launch, posted), 200);
        });

      const opened = Effect.gen(function* () {
        const sent = yield* writtenLine(agent, "Plan the release.");
        const answer = yield* sessions.open(sent);
        assert.ok(answer.outcome === SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(answer));
        yield* sessions.deliverTurn(answer.sessionId, agent.conversationId);

        return { sent, sessionId: answer.sessionId };
      });

      return { ...run, offering, handed, standing, said, opened };
    });

  const excluded = (model: string): readonly unknown[] => [
    { type: GEMINI_EVENT.MODELS, models: ["gemini-4-hydrogen", "gemini-4-carbon"] },
    {
      type: RUNNER_EVENT.END,
      reason: RUNNER_END.FAILED,
      detail: `agy offers no model ${model}, only gemini-4-hydrogen, gemini-4-carbon`,
    },
  ];

  it.effect(
    "runs the refused turn once more on the plan's first model and keeps the model it was given",
    () =>
      Effect.gen(function* () {
        const { handed, standing, said, opened, launches, agent } = yield* managerOn(FALLBACK.NONE);

        const { sent } = yield* opened;
        yield* said(excluded("gemini-4-neon"));

        assert.deepEqual(yield* handed, { launches: 2, model: "gemini-4-hydrogen" });
        assert.deepEqual((yield* launches)[1]?.texts, ["Plan the release."]);
        assert.deepEqual(yield* standing, {
          chosen: NEON,
          fallback: HYDROGEN,
          status: TURN_STATUS.RUNNING,
          failure: undefined,
        });

        yield* said(spec.finished(sent.lineId));
        assert.deepEqual(yield* standing, {
          chosen: NEON,
          fallback: HYDROGEN,
          status: TURN_STATUS.SETTLED,
          failure: undefined,
        });

        const db = yield* Database;
        assert.deepEqual(
          yield* db
            .select({ model: turns.model })
            .from(turns)
            .where(eq(turns.conversationId, agent.conversationId)),
          [{ model: HYDROGEN }],
        );
      }),
  );

  it.effect("fails the turn as left out of the plan once the fallback is refused too", () =>
    Effect.gen(function* () {
      const { handed, standing, said, opened } = yield* managerOn(FALLBACK.NONE);
      yield* opened;
      yield* said(excluded("gemini-4-neon"));
      yield* said(excluded("gemini-4-hydrogen"));

      assert.deepEqual(yield* handed, { launches: 2, model: "gemini-4-hydrogen" });
      assert.deepEqual(yield* standing, {
        chosen: NEON,
        fallback: HYDROGEN,
        status: TURN_STATUS.FAILED,
        failure: AGENT_FAILURE.MODEL_NOT_IN_PLAN,
      });
    }),
  );

  it.effect(
    "starts on the plan's first model where its list already leaves the given one out, and goes back once the list holds it",
    () =>
      Effect.gen(function* () {
        const { offering, handed, standing, said, opened, sessions, agent } = yield* managerOn(
          FALLBACK.NONE,
        );

        yield* offering(["gemini-4-carbon", "gemini-4-hydrogen"]);
        const { sent, sessionId } = yield* opened;
        assert.deepEqual(yield* handed, { launches: 1, model: "gemini-4-hydrogen" });
        assert.equal((yield* standing).fallback, HYDROGEN);
        yield* said(spec.finished(sent.lineId));

        yield* offering(["gemini-4-neon", "gemini-4-hydrogen"]);
        yield* sessions.send(sessionId, yield* writtenLine(agent, "Now the notes."));
        yield* sessions.deliverTurn(sessionId, agent.conversationId);

        assert.equal((yield* handed).model, "gemini-4-neon");
        const { chosen, fallback } = yield* standing;
        assert.deepEqual({ chosen, fallback }, { chosen: NEON, fallback: null });
      }),
  );

  it.effect("stays on the model it was given where an API key pays for it", () =>
    Effect.gen(function* () {
      const { offering, handed, standing, opened } = yield* managerOn(FALLBACK.API_KEY);
      yield* offering(["gemini-4-hydrogen"]);
      yield* opened;

      assert.deepEqual(yield* handed, { launches: 1, model: "gemini-4-neon" });
      assert.equal((yield* standing).fallback, null);
    }),
  );
});

const REFUSED_AT = Date.UTC(2026, 11, 3, 15, 40);

const GOOGLE_REFUSALS = [
  {
    code: "quota_exceeded",
    detail: '{"error":{"code":"quota_exceeded","message":"You have exceeded your daily quota."}}',
    stored: [PROVIDER_KEY_STATUS.LIMIT_REACHED, Date.UTC(2026, 11, 4, 8)],
  },
  {
    code: "rate_limit_exceeded",
    detail:
      '{"error":{"code":"rate_limit_exceeded","message":"You have exceeded the per-minute or per-second request or token limit."}}',
    stored: [PROVIDER_KEY_STATUS.LIMIT_REACHED, Date.UTC(2026, 11, 3, 15, 50)],
  },
  {
    code: "RESOURCE_EXHAUSTED naming its retry delay",
    detail:
      'Error 429, Message: Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_paid_tier_requests, Status: RESOURCE_EXHAUSTED, Details: [{"@type":"type.googleapis.com/google.rpc.RetryInfo","retryDelay":"56s"}]',
    stored: [PROVIDER_KEY_STATUS.LIMIT_REACHED, Date.UTC(2026, 11, 3, 15, 40, 56)],
  },
  {
    code: "RESOURCE_EXHAUSTED with a limit of 0",
    detail:
      "Error 429, Message: Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-4-neon, Status: RESOURCE_EXHAUSTED",
    stored: [PROVIDER_KEY_STATUS.INELIGIBLE, undefined],
  },
  {
    code: "agy's 5-hour usage limit",
    detail: "5-hour usage limit reached",
    stored: [PROVIDER_KEY_STATUS.LIMIT_REACHED, Date.UTC(2026, 11, 3, 15, 50)],
  },
  {
    code: "payment_required",
    detail:
      '{"error":{"code":"payment_required","message":"Your Prepay credit balance is depleted."}}',
    stored: [PROVIDER_KEY_STATUS.QUOTA_EXCEEDED, undefined],
  },
  {
    code: "permission_denied",
    detail:
      '{"error":{"code":"permission_denied","message":"Your API key lacks permission for this resource, or your project is restricted or requires verification or billing changes."}}',
    stored: [PROVIDER_KEY_STATUS.UNVERIFIED, undefined],
  },
] as const;

it.layer(SUITE)("a Claude plan's room", (it) => {
  it.effect(
    "is its usage as read: a limit that named no reset holds nothing, and a stale reading is read afresh before the choice",
    () =>
      Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Fixture", email: `${userId}@app.test` }),
        );
        const workspaceId = yield* openWorkspace(userId);
        const spec = HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE];
        yield* spec.savePlan(userId, workspaceId, false);

        const keyOwner = {
          userId,
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.API_KEY,
        };

        yield* saveProviderKey({
          userId,
          workspaceId,
          provider: keyOwner.provider,
          kind: keyOwner.kind,
          sealed: sealProviderKey(
            rigKeyRing(),
            keyOwner,
            Redacted.make(`sk-ant-api03-${randomUUID()}`),
          ),
          hint: "sk-ant-…",
          fastAccess: null,
          now: new Date(0),
        });
        yield* TestClock.adjust(Duration.hours(1));
        const now = yield* Clock.currentTimeMillis;
        const resetsAt = now + Duration.toMillis(Duration.hours(2));

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(accountProviderKey)
            .set({
              status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
              statusAt: new Date(now - Duration.toMillis(Duration.minutes(10))),
              limitResetsAt: null,
              usageWindows: [
                { usedPercent: 23, windowMins: 300, resetsAt },
                { usedPercent: 1, windowMins: 10080, resetsAt },
              ],
              usageHeardAt: new Date(now - 1000),
            })
            .where(
              and(
                eq(accountProviderKey.userId, userId),
                eq(accountProviderKey.kind, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
              ),
            ),
        );

        const anthropic = recordingHttpClient(
          () =>
            new Response("{}", {
              status: HTTP_STATUS.OK,
              headers: {
                "anthropic-ratelimit-unified-5h-utilization": "1.0",
                "anthropic-ratelimit-unified-5h-reset": String(resetsAt / 1000),
              },
            }),
        );

        const next = nextTurnPayerOf(
          userId,
          workspaceId,
          MODEL_PROVIDER.ANTHROPIC,
          KEY_REACH.CLOUD,
        ).pipe(
          Effect.map((turn) => turn.payer),
          Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
          Effect.provide(anthropic.layer),
        );

        const onFreshReading = yield* next;
        yield* TestClock.adjust(Duration.minutes(2));
        const onReadAfresh = yield* next;

        assert.deepEqual(
          [onFreshReading, onReadAfresh],
          [AGENT_PAYER.CLAUDE_SUBSCRIPTION, AGENT_PAYER.API_KEY],
        );
      }),
  );

  it.effect(
    "stays spent until the reset its limit named, whatever a usage probe answers or a later reading says at 99%",
    () =>
      Effect.gen(function* () {
        const { userId, workspaceId } = yield* accountWith(
          CONVERSATION_RUNTIME.CLAUDE_CODE,
          false,
          FALLBACK.API_KEY,
        );

        const [plan] = yield* listProviderKeyRows(
          userId,
          workspaceId,
          PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        );

        assert.ok(plan !== undefined);
        yield* TestClock.adjust(Duration.hours(1));
        const limitedAt = yield* Clock.currentTimeMillis;
        const resetsAt = limitedAt + Duration.toMillis(Duration.days(3));
        const almostSpent = { usedPercent: 99, windowMins: 10080, resetsAt };

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(accountProviderKey)
            .set({
              status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
              statusAt: new Date(limitedAt),
              limitResetsAt: new Date(resetsAt),
              usageWindows: [almostSpent],
              usageHeardAt: new Date(limitedAt),
            })
            .where(eq(accountProviderKey.id, plan.id)),
        );

        const anthropic = recordingHttpClient(
          () =>
            new Response("{}", {
              status: HTTP_STATUS.OK,
              headers: {
                "anthropic-ratelimit-unified-7d-utilization": "0.99",
                "anthropic-ratelimit-unified-7d-reset": String(resetsAt / 1000),
              },
            }),
        );

        const next = nextTurnPayerOf(
          userId,
          workspaceId,
          MODEL_PROVIDER.ANTHROPIC,
          KEY_REACH.CLOUD,
        ).pipe(
          Effect.map((turn) => turn.payer),
          Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
          Effect.provide(anthropic.layer),
        );

        yield* TestClock.adjust(Duration.minutes(2));
        const onProbe = yield* next;

        const readAt = new Date(yield* Clock.currentTimeMillis);
        yield* setPlanUsage({
          userId,
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
          window: almostSpent,
          heardAt: readAt,
          savedBy: readAt,
          subscriptionId: plan.id,
        });
        const onLaterReading = yield* next;

        yield* TestClock.adjust(Duration.days(3));
        const onceReset = yield* next;

        expect({ onProbe, onLaterReading, onceReset }).toEqual({
          onProbe: AGENT_PAYER.API_KEY,
          onLaterReading: AGENT_PAYER.API_KEY,
          onceReset: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
        });
      }),
  );

  it.effect.each([CONVERSATION_RUNTIME.CLAUDE_CODE, CONVERSATION_RUNTIME.CODEX])(
    "of %s comes back before the reset its limit named, once waking its agent reads windows that all opened after the limit",
    (runtime) =>
      Effect.gen(function* () {
        const { userId, workspaceId, agent } = yield* accountWith(runtime, false, FALLBACK.NONE);
        const spec = HARNESS[runtime];
        yield* TestClock.adjust(Duration.minutes(5));
        const limitedAt = yield* Clock.currentTimeMillis;
        const after = (span: Duration.Duration) => limitedAt + Duration.toMillis(span);
        const resetsAt = after(Duration.days(5));

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(accountProviderKey)
            .set({
              status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
              statusAt: new Date(limitedAt),
              limitResetsAt: new Date(resetsAt),
              usageWindows: [{ usedPercent: 100, windowMins: 10080, resetsAt }],
              usageHeardAt: new Date(limitedAt),
            })
            .where(eq(accountProviderKey.userId, userId)),
        );

        const reading = { weeklyEnds: resetsAt, used: 99 };
        const fiveHourEnds = after(Duration.hours(6));

        const provider = recordingHttpClient(() =>
          runtime === CONVERSATION_RUNTIME.CODEX
            ? jsonResponse({
                rate_limit: {
                  primary_window: {
                    used_percent: 0,
                    limit_window_seconds: 18_000,
                    reset_at: fiveHourEnds / 1000,
                  },
                  secondary_window: {
                    used_percent: reading.used,
                    limit_window_seconds: 604_800,
                    reset_at: reading.weeklyEnds / 1000,
                  },
                },
              })
            : new Response("{}", {
                status: HTTP_STATUS.OK,
                headers: {
                  "anthropic-ratelimit-unified-5h-utilization": "0",
                  "anthropic-ratelimit-unified-5h-reset": String(fiveHourEnds / 1000),
                  "anthropic-ratelimit-unified-7d-utilization": String(reading.used / 100),
                  "anthropic-ratelimit-unified-7d-reset": String(reading.weeklyEnds / 1000),
                },
              }),
        );

        const woken = planStandsAhead(userId, agent, spec.keyProvider, (subscriptionId) =>
          subscriptionStanding(userId, workspaceId, runtime, subscriptionId),
        ).pipe(
          Effect.result,
          Effect.map(Result.isSuccess),
          Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
          Effect.provide(provider.layer),
        );

        yield* TestClock.adjust(Duration.minutes(70));
        const sameWeek = yield* woken;

        reading.weeklyEnds = after(Duration.days(8));
        reading.used = 0;
        yield* TestClock.adjust(Duration.minutes(2));
        const newWeek = yield* woken;

        expect({ sameWeek, newWeek }).toEqual({ sameWeek: false, newWeek: true });
      }),
  );
});

it.layer(SUITE)("a plan's stop-at cap", (it) => {
  it.effect.each([CONVERSATION_RUNTIME.CLAUDE_CODE, CONVERSATION_RUNTIME.CODEX])(
    "passes over a %s plan whose 5-hour or weekly usage reached its cap, with or without a named reset, and waits for the soonest reset once every plan is capped",
    (runtime) =>
      Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Fixture", email: `${userId}@app.test` }),
        );
        const workspaceId = yield* openWorkspace(userId);
        const spec = HARNESS[runtime];
        const shared = yield* spec.savePlan(userId, workspaceId, false);
        const own = yield* spec.savePlan(userId, workspaceId, true);
        yield* TestClock.adjust(Duration.hours(1));
        const now = yield* Clock.currentTimeMillis;
        const inHours = (hours: number) => now + Duration.toMillis(Duration.hours(hours));

        const used = (
          id: string,
          fiveHour: number,
          weekly: number,
          fiveHourResets: number,
          weeklyResets?: number,
        ) =>
          Effect.flatMap(Database, (db) =>
            db
              .update(accountProviderKey)
              .set({
                status: PROVIDER_KEY_STATUS.VERIFIED,
                usageWindows: [
                  { usedPercent: fiveHour, windowMins: 300, resetsAt: fiveHourResets },
                  {
                    usedPercent: weekly,
                    windowMins: 10080,
                    ...(weeklyResets === undefined ? undefined : { resetsAt: weeklyResets }),
                  },
                ],
                usageHeardAt: new Date(now - 1000),
              })
              .where(eq(accountProviderKey.id, id)),
          );

        yield* used(shared, 20, 75, inHours(2));
        yield* used(own, 55, 10, inHours(1), inHours(72));
        yield* setSubscriptionStopAt(yield* memberDb(userId), workspaceId, shared, 70);

        const next = nextTurnPayerOf(userId, workspaceId, spec.keyProvider, KEY_REACH.CLOUD).pipe(
          Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
          Effect.provide(noNetwork),
        );

        const passedOver = yield* next;
        yield* setSubscriptionStopAt(yield* memberDb(userId), workspaceId, own, 50);
        const everyCapped = yield* next;

        const standing = yield* Effect.result(
          subscriptionStanding(userId, workspaceId, runtime, everyCapped.subscriptionId),
        );

        expect({
          passedOver: passedOver.subscriptionId,
          waitsOn: everyCapped.subscriptionId,
          refused:
            Result.isFailure(standing) && Predicate.isTagged(standing.failure, "LaunchRefused")
              ? { refusal: standing.failure.planRefusal, resetsAt: standing.failure.planResetsAt }
              : undefined,
        }).toEqual({
          passedOver: own,
          waitsOn: own,
          refused: { refusal: PLAN_REFUSAL.LIMIT_REACHED, resetsAt: inHours(1) },
        });
      }),
  );

  it.effect(
    "refuses a first launch whose every plan is capped until the soonest reset, named as the member's caps rather than a usage limit",
    () =>
      Effect.gen(function* () {
        const run = yield* accountWith(CONVERSATION_RUNTIME.CLAUDE_CODE, false, FALLBACK.NONE);
        const now = yield* Clock.currentTimeMillis;
        const resetsAt = now + Duration.toMillis(Duration.hours(2));

        const [plan] = yield* listProviderKeyRows(
          run.userId,
          run.workspaceId,
          PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        );

        assert.ok(plan !== undefined);

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(accountProviderKey)
            .set({
              status: PROVIDER_KEY_STATUS.VERIFIED,
              usageWindows: [{ usedPercent: 72, windowMins: 300, resetsAt }],
              usageHeardAt: new Date(now - 1000),
            })
            .where(eq(accountProviderKey.id, plan.id)),
        );
        yield* setSubscriptionStopAt(yield* memberDb(run.userId), run.workspaceId, plan.id, 70);

        const sent = yield* writtenLine(run.agent, "Fix the invitations.");
        const opened = yield* run.sessions.open(sent);

        expect({
          launches: (yield* run.launches).length,
          refused:
            opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED
              ? undefined
              : failedCallRefusal(opened),
        }).toEqual({
          launches: 0,
          refused: { error: HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED, resetsAt, capped: true },
        });
      }),
  );
});

const OUT_OF_ROOM = {
  LAN_GATEWAY: "a gateway key the cloud cannot reach",
  REJECTED_KEY: "an API key its provider rejected",
  SIGNED_OUT_PLAN: "a signed-out plan ahead of one capped with no named reset",
  NO_PLAN: "a gateway key the cloud cannot reach and no plan",
} as const;

it("tells an agent whose message was refused that the payer's saved API key cannot be read", () => {
  expect(messageRefusalWords(HOSTED_REFUSAL.AGENT_API_KEY_UNREADABLE)).toBe(
    MESSAGE_AGENT_REFUSAL.API_KEY_UNREADABLE,
  );
});

it.layer(SUITE)("a first message no payer has room for", (it) => {
  it.effect.each(Object.values(OUT_OF_ROOM))(
    "is refused for the plan at its limit, and for a missing credential only where no plan is, naming its provider: %s",
    (beside) =>
      Effect.gen(function* () {
        const harness = CONVERSATION_RUNTIME.CLAUDE_CODE;
        const spec = HARNESS[harness];

        const { userId, workspaceId, agent, sessions, launches } = yield* accountWith(
          harness,
          false,
          FALLBACK.NONE,
        );

        const [plan] = yield* listProviderKeyRows(
          userId,
          workspaceId,
          PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        );

        assert.ok(plan !== undefined);
        const now = yield* Clock.currentTimeMillis;
        const resetsAt = now + Duration.toMillis(Duration.hours(2));

        const written = (id: string, values: Partial<typeof accountProviderKey.$inferInsert>) =>
          Effect.flatMap(Database, (db) =>
            db.update(accountProviderKey).set(values).where(eq(accountProviderKey.id, id)),
          );

        if (beside === OUT_OF_ROOM.NO_PLAN) {
          yield* Effect.flatMap(Database, (db) =>
            db.delete(accountProviderKey).where(eq(accountProviderKey.id, plan.id)),
          );
        } else {
          yield* written(plan.id, {
            status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
            limitResetsAt: new Date(resetsAt),
          });
        }

        if (beside === OUT_OF_ROOM.SIGNED_OUT_PLAN) {
          const capped = yield* spec.savePlan(userId, workspaceId, true);
          yield* written(plan.id, { status: PROVIDER_KEY_STATUS.INVALID, limitResetsAt: null });
          yield* written(capped, {
            usageWindows: [{ usedPercent: 72, windowMins: 300 }],
            usageHeardAt: new Date(now),
          });
          yield* setSubscriptionStopAt(yield* memberDb(userId), workspaceId, capped, 70);
        } else {
          const owner = { userId, provider: spec.keyProvider, kind: PROVIDER_KEY_KIND.API_KEY };

          const key = yield* saveProviderKey({
            userId,
            workspaceId,
            provider: owner.provider,
            kind: owner.kind,
            sealed: sealProviderKey(rigKeyRing(), owner, Redacted.make(`fixture-${randomUUID()}`)),
            hint: "…ture",
            fastAccess: null,
            now: new Date(0),
            ...(beside === OUT_OF_ROOM.REJECTED_KEY
              ? undefined
              : { placement: { baseUrl: "http://192.168.1.20:8317", add: true } }),
          });

          if (beside === OUT_OF_ROOM.REJECTED_KEY) {
            yield* written(key, { status: PROVIDER_KEY_STATUS.INVALID });
          }
        }

        const opened = yield* sessions.open(yield* writtenLine(agent, "Fix the invitations."));

        expect({
          launches: (yield* launches).length,
          refused:
            opened.outcome === SESSION_SEND_OUTCOME.FAILED ? failedCallRefusal(opened) : undefined,
        }).toEqual({
          launches: 0,
          refused:
            beside === OUT_OF_ROOM.NO_PLAN
              ? credentialMissing(MODEL_PROVIDER.ANTHROPIC)
              : beside === OUT_OF_ROOM.SIGNED_OUT_PLAN
                ? planLimitReached(undefined, true)
                : planLimitReached(resetsAt),
        });
      }),
  );
});

it.layer(SUITE)("a message into a running turn whose every plan is at its limit", (it) => {
  it.effect.each([CONVERSATION_RUNTIME.CLAUDE_CODE, CONVERSATION_RUNTIME.CODEX])(
    "is refused until the soonest reset of them, not the reset of the %s plan it last ran on",
    (harness) =>
      Effect.gen(function* () {
        const { userId, agent, sessions, launches } = yield* accountWith(
          harness,
          false,
          FALLBACK.NEXT_PLAN,
        );

        const post = yield* eventsRoute(reaching(userId, sessions));
        const first = yield* writtenLine(agent, "Fix the invitations.");
        const opened = yield* sessions.open(first);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(opened));
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const [launched] = yield* launches;
        assert.ok(launched !== undefined);
        const started = HARNESS[harness].finished(first.lineId).slice(0, 2);
        assert.equal(yield* post(launched, numbered(launched.firstSequence, started)), 200);
        const { subscriptionId } = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        assert.ok(subscriptionId !== null);

        const now = yield* Clock.currentTimeMillis;
        const soonest = now + Duration.toMillis(Duration.hours(1));
        const later = now + Duration.toMillis(Duration.days(5));

        const limitedUntil = (resetsAt: number, plan: SQL) =>
          Effect.flatMap(Database, (db) =>
            db
              .update(accountProviderKey)
              .set({
                status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
                limitResetsAt: new Date(resetsAt),
              })
              .where(and(eq(accountProviderKey.userId, userId), plan)),
          );

        yield* limitedUntil(later, eq(accountProviderKey.id, subscriptionId));
        yield* limitedUntil(soonest, ne(accountProviderKey.id, subscriptionId));

        const sent = yield* sessions.send(
          opened.sessionId,
          yield* writtenLine(agent, "And the reminders."),
        );

        expect(
          sent.outcome === SESSION_SEND_OUTCOME.FAILED ? failedCallRefusal(sent) : sent.outcome,
        ).toEqual(planLimitReached(soonest));
      }),
  );
});

const clockMoving = TestClock.adjust(Duration.seconds(1)).pipe(
  Effect.andThen(TestClock.withLive(Effect.sleep(Duration.millis(10)))),
  Effect.forever,
);

it.layer(SUITE)("a turn let go at its limit's reset while its plan is still at a limit", (it) => {
  it.effect.each(
    [CONVERSATION_RUNTIME.CLAUDE_CODE, CONVERSATION_RUNTIME.CODEX].flatMap((harness) =>
      [AGENT_KIND.CODER, AGENT_KIND.MANAGER].map((kind) => ({ harness, kind })),
    ),
  )(
    "waits again, until the limit's next reset, and goes on then: a $kind on $harness",
    ({ harness, kind }) =>
      Effect.gen(function* () {
        const { userId, agent, sessions, sequence, launches } = yield* accountWith(
          harness,
          false,
          FALLBACK.NONE,
          kind,
        );

        const reached = reaching(userId, sessions);
        const post = yield* eventsRoute(reached);
        const sent = yield* writtenLine(agent, "Fix the invitations.");
        const opened = yield* sessions.open(sent);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(opened));
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const [first] = yield* launches;
        assert.ok(first !== undefined);
        const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(LIMIT_FOR);

        const limited = numbered(
          first.firstSequence,
          HARNESS[harness].limited(sent.lineId, resetsAt),
        );

        sequence.next = first.firstSequence + limited.length;
        assert.equal(yield* post(first, limited), 200);

        const nextReset = resetsAt + Duration.toMillis(LIMIT_FOR);

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(accountProviderKey)
            .set({ limitResetsAt: new Date(nextReset) })
            .where(eq(accountProviderKey.userId, userId)),
        );

        const latest = Effect.map(latestTurnsOfReached([agent.conversationId]), (read) =>
          read.get(agent.conversationId),
        );

        const waiting = yield* latest;
        assert.ok(waiting !== undefined);
        assert.equal(waiting.status, TURN_STATUS.PAUSED);
        yield* TestClock.adjust(LIMIT_FOR);

        const dueAt = (at: number) =>
          Effect.gen(function* () {
            const kept = keptAfterResponse();
            yield* WAITED_TURN_DUE_CHECK.handle(waiting.id, at).pipe(
              Effect.provide(Layer.mergeAll(reached, noNetwork, kept.layer)),
            );
            yield* Effect.raceFirst(kept.run, clockMoving);
            const turn = yield* latest;

            return [turn?.id, turn?.status, turn?.waitsUntil?.getTime(), (yield* launches).length];
          });

        assert.deepEqual(yield* dueAt(resetsAt), [waiting.id, TURN_STATUS.PAUSED, nextReset, 1]);
        yield* TestClock.adjust(LIMIT_FOR);
        assert.deepEqual(yield* dueAt(nextReset), [waiting.id, TURN_STATUS.RUNNING, undefined, 2]);
        assert.deepEqual(yield* dueAt(nextReset), [waiting.id, TURN_STATUS.RUNNING, undefined, 2]);
      }),
  );
});

const KEY_REFUSALS = [
  {
    said: "a Claude key's transient 429",
    harness: CONVERSATION_RUNTIME.CLAUDE_CODE,
    refused: HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE].rateLimited,
    failure: TURN_FAILURE.MODEL,
    key: PROVIDER_KEY_STATUS.UNVERIFIED,
  },
  {
    said: "a Claude key out of credit",
    harness: CONVERSATION_RUNTIME.CLAUDE_CODE,
    refused: HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE].outOfQuota,
    failure: TURN_FAILURE.PLAN_LIMIT,
    key: PROVIDER_KEY_STATUS.QUOTA_EXCEEDED,
  },
  {
    said: "an OpenAI key out of quota",
    harness: CONVERSATION_RUNTIME.CODEX,
    refused: HARNESS[CONVERSATION_RUNTIME.CODEX].outOfQuota,
    failure: TURN_FAILURE.PLAN_LIMIT,
    key: PROVIDER_KEY_STATUS.QUOTA_EXCEEDED,
  },
] as const;

it.layer(SUITE)("a turn an API key pays for beside a plan at its limit", (it) => {
  it.effect.each(KEY_REFUSALS)(
    "ends on $said rather than waiting for the plan's reset",
    ({ harness, refused, failure, key }) =>
      Effect.gen(function* () {
        const { userId, agent, sessions, sequence, launches } = yield* accountWith(
          harness,
          false,
          FALLBACK.API_KEY,
        );

        const now = yield* Clock.currentTimeMillis;

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(accountProviderKey)
            .set({
              status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
              statusAt: new Date(now),
              limitResetsAt: new Date(now + Duration.toMillis(Duration.days(3))),
            })
            .where(
              and(
                eq(accountProviderKey.userId, userId),
                ne(accountProviderKey.kind, PROVIDER_KEY_KIND.API_KEY),
              ),
            ),
        );

        const post = yield* eventsRoute(reaching(userId, sessions));
        const sent = yield* writtenLine(agent, "Fix the invitations.");
        const opened = yield* sessions.open(sent);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(opened));
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const [first] = yield* launches;
        assert.ok(first !== undefined);
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

        const events = numbered(first.firstSequence, refused(sent.lineId));
        sequence.next = first.firstSequence + events.length;
        assert.equal(yield* post(first, events), 200);

        const [turn] = yield* Effect.flatMap(Database, (db) =>
          db.select().from(turns).where(eq(turns.conversationId, agent.conversationId)),
        );

        const [paidOn] = yield* listProviderKeyRows(
          userId,
          agent.organizationId,
          PROVIDER_KEY_KIND.API_KEY,
        );

        expect({
          payer: routing.payer,
          status: turn?.status,
          failure: turn?.failure,
          waitsUntil: turn?.waitsUntil,
          key: paidOn?.status,
        }).toEqual({
          payer: AGENT_PAYER.API_KEY,
          status: TURN_STATUS.FAILED,
          failure,
          waitsUntil: null,
          key,
        });
      }),
  );
});

it.layer(SUITE)("a plan's limit reached while the next launch has chosen a key", (it) => {
  it.effect("is the plan's, so the turn goes on with the key and the key keeps its status", () =>
    Effect.gen(function* () {
      const spec = HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE];

      const { userId, agent, sessions, sequence, launches } = yield* accountWith(
        CONVERSATION_RUNTIME.CLAUDE_CODE,
        false,
        FALLBACK.API_KEY,
      );

      const post = yield* eventsRoute(reaching(userId, sessions));
      const sent = yield* writtenLine(agent, "Fix the invitations.");
      const opened = yield* sessions.open(sent);
      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(opened));
      yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
      const [first] = yield* launches;
      assert.ok(first !== undefined);

      const now = yield* Clock.currentTimeMillis;
      const resetsAt = now + Duration.toMillis(Duration.days(3));

      yield* Effect.flatMap(Database, (db) =>
        db
          .update(accountProviderKey)
          .set({
            status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
            statusAt: new Date(now),
            limitResetsAt: new Date(resetsAt),
          })
          .where(
            and(
              eq(accountProviderKey.userId, userId),
              eq(accountProviderKey.kind, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
            ),
          ),
      );

      const chosen = yield* launchPayerOf(userId, agent, MODEL_PROVIDER.ANTHROPIC).pipe(
        Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
        Effect.provide(noNetwork),
      );

      const limited = numbered(first.firstSequence, spec.limited(sent.lineId, resetsAt));
      sequence.next = first.firstSequence + limited.length;
      assert.equal(yield* post(first, limited), 200);

      const [turn] = yield* Effect.flatMap(Database, (db) =>
        db.select().from(turns).where(eq(turns.conversationId, agent.conversationId)),
      );

      const [key] = yield* listProviderKeyRows(
        userId,
        agent.organizationId,
        PROVIDER_KEY_KIND.API_KEY,
      );

      const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

      expect({
        chosen: chosen.payer,
        waitsUntil: turn?.waitsUntil,
        key: key?.status,
        launches: (yield* launches).length,
        payer: routing.payer,
      }).toEqual({
        chosen: AGENT_PAYER.API_KEY,
        waitsUntil: null,
        key: PROVIDER_KEY_STATUS.UNVERIFIED,
        launches: 2,
        payer: AGENT_PAYER.API_KEY,
      });
    }),
  );
});

const saveAnthropicGateway = (userId: string, workspaceId: string, baseUrl: string) => {
  const owner = {
    userId,
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    kind: PROVIDER_KEY_KIND.API_KEY,
  };

  return saveProviderKey({
    userId,
    workspaceId,
    provider: owner.provider,
    kind: owner.kind,
    sealed: sealProviderKey(rigKeyRing(), owner, Redacted.make(`fixture-${randomUUID()}`)),
    hint: "…ture",
    fastAccess: null,
    now: new Date(0),
    placement: { baseUrl, add: true },
  });
};

it.layer(SUITE)("a limit on an Anthropic account with a gateway key", (it) => {
  it.effect(
    "moves a cloud turn onto no gateway only the member's machine reaches, and off no gateway whose limit is never recorded",
    () =>
      Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Fixture", email: `${userId}@app.test` }),
        );
        const workspaceId = yield* openWorkspace(userId);

        const plan = yield* HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE].savePlan(
          userId,
          workspaceId,
          false,
        );

        const roomAfter = (limited: string) =>
          roomAfterLimit(
            userId,
            workspaceId,
            MODEL_PROVIDER.ANTHROPIC,
            KEY_REACH.CLOUD,
            limited,
            API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE,
            HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE].model,
          ).pipe(Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT));

        yield* saveAnthropicGateway(userId, workspaceId, "http://192.168.1.20:8317");
        const offPlan = yield* roomAfter(plan);

        const gateway = yield* saveAnthropicGateway(
          userId,
          workspaceId,
          "https://gateway.example.test",
        );

        const offGateway = yield* roomAfter(gateway);

        assert.deepEqual([offPlan, offGateway], [undefined, undefined]);
      }),
  );

  it.effect(
    "lets a host VM agent go on past its spent plan with the gateway on its host's loopback, which a cloud agent cannot reach",
    () =>
      Effect.gen(function* () {
        const { userId, workspaceId } = yield* accountWith(
          CONVERSATION_RUNTIME.CLAUDE_CODE,
          false,
          FALLBACK.NONE,
        );

        const deviceId = randomUUID();
        yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });
        yield* recordHostVersion(deviceId, "0.24.0");
        yield* saveAnthropicGateway(userId, workspaceId, "http://127.0.0.1:8317");
        const now = yield* Clock.currentTimeMillis;

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(accountProviderKey)
            .set({
              status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
              statusAt: new Date(now),
              limitResetsAt: new Date(now + Duration.toMillis(LIMIT_FOR)),
            })
            .where(
              and(
                eq(accountProviderKey.userId, userId),
                eq(accountProviderKey.kind, PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN),
              ),
            ),
        );

        const goesOn = (
          place: Pick<Agent, "deviceId"> &
            Pick<Parameters<typeof planStandsAhead>[1], "machine" | "sandboxProvider">,
        ) =>
          planStandsAhead(
            userId,
            {
              id: randomUUID(),
              organizationId: workspaceId,
              model: HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE].model,
              ...place,
            },
            MODEL_PROVIDER.ANTHROPIC,
            (subscriptionId) =>
              subscriptionStanding(
                userId,
                workspaceId,
                CONVERSATION_RUNTIME.CLAUDE_CODE,
                subscriptionId,
              ),
          ).pipe(
            Effect.result,
            Effect.map(Result.isSuccess),
            Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
            Effect.provide(noNetwork),
          );

        const inCloud = yield* goesOn({ machine: AGENT_MACHINE.VERCEL, deviceId: null });

        const onHostVm = yield* goesOn({
          machine: AGENT_MACHINE.DEVICE,
          sandboxProvider: SANDBOX_PROVIDER.HOST,
          deviceId,
        });

        expect({ inCloud, onHostVm }).toEqual({ inCloud: false, onHostVm: true });
      }),
  );
});

it.layer(SUITE)("the models offered beside a plan and a key", (it) => {
  it.effect(
    "are those of whichever the member placed first, as a cloud launch pays, passing over a spent key and a gateway the cloud cannot reach",
    () =>
      Effect.gen(function* () {
        const { userId, workspaceId, agent } = yield* accountWith(
          CONVERSATION_RUNTIME.CLAUDE_CODE,
          false,
          FALLBACK.API_KEY,
        );

        const rows = yield* listAccountProviderKeyRows(userId, workspaceId);
        const plan = rows.find((row) => row.kind === PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN);
        const key = rows.find((row) => row.kind === PROVIDER_KEY_KIND.API_KEY);
        assert.ok(plan !== undefined && key !== undefined);
        const onLan = yield* saveAnthropicGateway(userId, workspaceId, "http://192.168.1.20:8317");

        const models = [
          {
            id: "plan-only",
            provider: MODEL_PROVIDER.ANTHROPIC,
            credentials: [PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN],
          },
          {
            id: "key-only",
            provider: MODEL_PROVIDER.ANTHROPIC,
            credentials: [PROVIDER_KEY_KIND.API_KEY],
          },
        ];

        const placed = (ids: readonly string[]) =>
          Effect.gen(function* () {
            yield* reorderSubscriptions(
              yield* memberDb(userId),
              workspaceId,
              PROVIDER_KEY_PROVIDER.ANTHROPIC,
              ids,
            );
            const offered = yield* markedRunnable(userId, workspaceId, models);
            const turn = yield* launchPayerOf(userId, agent, MODEL_PROVIDER.ANTHROPIC);

            return { offered: offered.map((model) => model.id), payer: turn.payer };
          }).pipe(
            Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
            Effect.provide(
              recordingHttpClient(() => jsonResponse({}, HTTP_STATUS.SERVER_ERROR)).layer,
            ),
          );

        const onPlan = { offered: ["plan-only"], payer: AGENT_PAYER.CLAUDE_SUBSCRIPTION };
        const onKey = { offered: ["key-only"], payer: AGENT_PAYER.API_KEY };

        expect(yield* placed([plan.id, key.id, onLan])).toEqual(onPlan);
        expect(yield* placed([key.id, plan.id, onLan])).toEqual(onKey);
        expect(yield* placed([onLan, plan.id, key.id])).toEqual(onPlan);

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(accountProviderKey)
            .set({ status: PROVIDER_KEY_STATUS.QUOTA_EXCEEDED })
            .where(eq(accountProviderKey.id, key.id)),
        );

        expect(yield* placed([key.id, plan.id, onLan])).toEqual(onPlan);
      }),
  );
});

it.layer(SUITE)("a Gemini key's model call Google refused", (it) => {
  it.effect.each(GOOGLE_REFUSALS)(
    "stores the key as Google's docs read the error: $code",
    ({ detail, stored }) =>
      Effect.gen(function* () {
        yield* TestClock.setTime(REFUSED_AT);

        const { userId, workspaceId, agent, sessions, sequence, launches } = yield* accountWith(
          CONVERSATION_RUNTIME.GEMINI,
          false,
          FALLBACK.NEXT_KEY,
        );

        const post = yield* eventsRoute(reaching(userId, sessions));
        const sent = yield* writtenLine(agent, "Fix the invitations.");
        const opened = yield* sessions.open(sent);
        assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(opened));
        yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
        const [first] = yield* launches;
        assert.ok(first !== undefined);
        const refusedOn = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

        const refused = numbered(first.firstSequence, [
          { type: RUNNER_EVENT.ACCEPTED, uuid: sent.lineId },
          {
            type: GEMINI_EVENT.SESSION,
            sessionId: SESSION,
            made: true,
            modelId: "gemini-4-neon-high",
          },
          { type: RUNNER_EVENT.END, reason: RUNNER_END.FAILED, detail },
        ]);

        sequence.next = first.firstSequence + refused.length;
        assert.equal(yield* post(first, refused), 200);

        const key = (yield* listProviderKeyRows(
          userId,
          workspaceId,
          PROVIDER_KEY_KIND.API_KEY,
        )).find((row) => row.id === refusedOn.subscriptionId);

        assert.deepEqual([key?.status, key?.limitResetsAt?.getTime()], stored);
      }),
  );
});

it.layer(SUITE)("a reset credit spent on a ChatGPT plan at its limit", (it) => {
  it.effect(
    "carries on the plan's waiting Codex agent before its reset, a retry ChatGPT did not answer sending the same key, and leaves another account's waiting agent waiting",
    () =>
      Effect.gen(function* () {
        const spec = HARNESS[CONVERSATION_RUNTIME.CODEX];

        const limitedAgent = Effect.gen(function* () {
          const { userId, workspaceId, agent, sessions, sequence, launches } = yield* accountWith(
            CONVERSATION_RUNTIME.CODEX,
            false,
            FALLBACK.NONE,
          );

          const reached = reaching(userId, sessions);
          const post = yield* eventsRoute(reached);
          const sent = yield* writtenLine(agent, "Fix the invitations.");
          const opened = yield* sessions.open(sent);
          assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED);
          yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
          const [first] = yield* launches;
          assert.ok(first !== undefined);
          const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(LIMIT_FOR);
          const limited = numbered(first.firstSequence, spec.limited(sent.lineId, resetsAt));
          sequence.next = first.firstSequence + limited.length;
          assert.equal(yield* post(first, limited), 200);

          const [plan] = yield* listProviderKeyRows(
            userId,
            workspaceId,
            PROVIDER_KEY_KIND.CHATGPT_OAUTH,
          );

          assert.ok(plan !== undefined);

          return { userId, workspaceId, agent, reached, launches, plan };
        });

        const mine = yield* limitedAgent;
        const theirs = yield* limitedAgent;

        const spends = [
          jsonResponse({}, HTTP_STATUS.SERVER_ERROR),
          jsonResponse({ code: "reset" }),
        ];

        const soonest = Date.UTC(2026, 10, 30);
        const later = Date.UTC(2026, 11, 14);

        const chatgpt = recordingHttpClient((request) =>
          request.method === "POST"
            ? (spends.shift() ?? jsonResponse({ code: "already_redeemed" }))
            : request.pathname.endsWith("/rate-limit-reset-credits")
              ? jsonResponse({
                  credits: [
                    { id: "later", status: "available", expires_at: new Date(later).toISOString() },
                    { id: "spent", status: "redeemed", expires_at: null },
                    {
                      id: "soonest",
                      status: "available",
                      expires_at: new Date(soonest).toISOString(),
                    },
                  ],
                })
              : jsonResponse({
                  rate_limit: {
                    primary_window: { used_percent: 0, limit_window_seconds: 18_000, reset_at: 1 },
                  },
                  rate_limit_reset_credits: { available_count: 2 },
                }),
        );

        const key = randomUUID();
        const next = randomUUID();

        const spendUnder = (under: string) =>
          spentResetCredit(mine.userId, mine.workspaceId, rigKeyRing(), mine.plan.id, under).pipe(
            Effect.provide(Layer.merge(chatgpt.layer, mine.reached)),
          );

        const unanswered = yield* spendUnder(key);
        const retried = yield* spendUnder(key);
        yield* spendUnder(next);

        const SpendSchema = Schema.fromJsonString(
          Schema.Struct({
            redeem_request_id: Schema.String,
            credit_id: Schema.optionalKey(Schema.String),
          }),
        );

        const keys = yield* Effect.forEach(
          chatgpt.requests.filter((request) => request.method === "POST"),
          (request) =>
            Effect.promise(() => new Response(request.init.body ?? null).text()).pipe(
              Effect.flatMap(Schema.decodeUnknownEffect(SpendSchema)),
              Effect.map((sent) => [sent.redeem_request_id, sent.credit_id]),
            ),
        );

        const [plan] = yield* listProviderKeyRows(
          mine.userId,
          mine.workspaceId,
          PROVIDER_KEY_KIND.CHATGPT_OAUTH,
        );

        const waits = yield* Effect.flatMap(Database, (db) =>
          db
            .select({ waitsUntil: turns.waitsUntil })
            .from(turns)
            .where(eq(turns.conversationId, theirs.agent.conversationId)),
        );

        assert.deepEqual(
          [Option.getOrUndefined(unanswered), Option.getOrUndefined(retried)],
          [undefined, "reset"],
        );
        assert.deepEqual(keys, [
          [key, undefined],
          [key, undefined],
          [next, "soonest"],
        ]);
        assert.deepEqual(
          [plan?.status, plan?.resetCredits],
          [
            PROVIDER_KEY_STATUS.VERIFIED,
            {
              count: 2,
              credits: [
                { id: "soonest", expiresAt: soonest },
                { id: "later", expiresAt: later },
              ],
            },
          ],
        );
        assert.equal((yield* mine.launches).length, 2, "the plan's agent went on before its reset");
        assert.ok(
          waits.some((turn) => turn.waitsUntil !== null),
          "another account's agent still waits",
        );
      }),
  );
});

it.layer(SUITE)("an account whose only credential is a ChatGPT plan", (it) => {
  it.effect(
    "is refused a Cursor agent by name and has Cursor's models marked unconnected, since only a Cursor key pays for Cursor, while its GPT agents run on the plan",
    () =>
      Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
        );
        const workspaceId = yield* openWorkspace(userId);
        yield* HARNESS[CONVERSATION_RUNTIME.CODEX].savePlan(userId, workspaceId, false);

        const onRing = Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT);

        const cursor = yield* onRing(
          Effect.result(agentRuntimeChoice(userId, workspaceId, "cursor/auto")),
        );

        const gpt = yield* onRing(agentRuntimeChoice(userId, workspaceId, "openai/gpt-6.1-sol"));
        const unconnected = yield* onRing(unconnectedProviders(userId, workspaceId));

        assert.deepEqual(
          cursor,
          Result.fail(new AgentCredentialMissing({ provider: MODEL_PROVIDER.CURSOR })),
        );
        assert.equal(gpt.payer, AGENT_PAYER.CHATGPT_SUBSCRIPTION);
        assert.deepEqual(
          [unconnected.has(MODEL_PROVIDER.CURSOR), unconnected.has(MODEL_PROVIDER.OPENAI)],
          [true, false],
        );
      }),
  );
});

it.layer(SUITE)("an admin's agent on a Preview", (it) => {
  it.effect(
    "pays in the cloud with the deployment's stand-in key ahead of a Claude plan saved first and sealed under production's ring, while a deployment with no stand-in keeps the plan first",
    () =>
      Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({
            id: userId,
            name: "Test User",
            email: `${userId}@app.test`,
            role: USER_ROLE.ADMIN,
          }),
        );
        const workspaceId = yield* openWorkspace(userId);
        yield* HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE].savePlan(userId, workspaceId, false);
        const standIn = "sk-ant-preview-stand-in-1111";

        const preview = {
          ...RIG_ENVIRONMENT,
          providerKeyEncryptionKeys: Redacted.make(`1:${Buffer.alloc(32, 9).toString("base64")}`),
          previewApiKeys: { [PROVIDER_KEY_PROVIDER.ANTHROPIC]: Redacted.make(standIn) },
          onPreview: true,
        };

        const cloudAgent = {
          id: randomUUID(),
          organizationId: workspaceId,
          deviceId: null,
          machine: AGENT_MACHINE.VERCEL,
          model: HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE].model,
        };

        const paidOn = (environment: typeof RIG_ENVIRONMENT) =>
          Effect.gen(function* () {
            const choice = yield* agentRuntimeChoice(
              userId,
              workspaceId,
              HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE].model,
            );

            const turn = yield* launchPayerOf(userId, cloudAgent, MODEL_PROVIDER.ANTHROPIC);

            const key = yield* agentApiKeyOf(
              userId,
              workspaceId,
              PROVIDER_KEY_PROVIDER.ANTHROPIC,
              environment,
              KEY_REACH.CLOUD,
              undefined,
              API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE,
            );

            return {
              choice: choice.payer,
              turn: turn.payer,
              key: Predicate.hasProperty(key, "key") ? Redacted.value(key.key) : key,
            };
          }).pipe(
            Effect.provideService(HostedEnvironment, environment),
            Effect.provide(
              recordingHttpClient(() => jsonResponse({}, HTTP_STATUS.SERVER_ERROR)).layer,
            ),
          );

        expect(yield* paidOn(preview)).toEqual({
          choice: AGENT_PAYER.API_KEY,
          turn: AGENT_PAYER.API_KEY,
          key: standIn,
        });
        expect(yield* paidOn(RIG_ENVIRONMENT)).toEqual({
          choice: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
          turn: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
          key: undefined,
        });
      }),
  );
});

const PREVIEW_HARNESS = {
  [CONVERSATION_RUNTIME.CLAUDE_CODE]: {
    provider: MODEL_PROVIDER.ANTHROPIC,
    standIn: "sk-ant-preview-stand-in-2222",
    variable: "PREVIEW_ANTHROPIC_API_KEY",
  },
  [CONVERSATION_RUNTIME.CODEX]: {
    provider: MODEL_PROVIDER.OPENAI,
    standIn: "sk-proj-preview-stand-in-2222",
    variable: "PREVIEW_OPENAI_API_KEY",
  },
  [CONVERSATION_RUNTIME.GEMINI]: {
    provider: MODEL_PROVIDER.GOOGLE,
    standIn: "AIza-preview-stand-in-2222",
    variable: "PREVIEW_GOOGLE_API_KEY",
  },
} as const;

const PREVIEW_HARNESSES = [
  CONVERSATION_RUNTIME.CLAUDE_CODE,
  CONVERSATION_RUNTIME.CODEX,
  CONVERSATION_RUNTIME.GEMINI,
] as const;

const SAVED_PAYER = { PLAN: "plan", API_KEY: "api-key" } as const;

type SavedPayer = (typeof SAVED_PAYER)[keyof typeof SAVED_PAYER];

const SAVED_PAYERS = [SAVED_PAYER.PLAN, SAVED_PAYER.API_KEY] as const;

const ALL_STAND_INS = {
  [PROVIDER_KEY_PROVIDER.ANTHROPIC]: Redacted.make(
    PREVIEW_HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE].standIn,
  ),
  [PROVIDER_KEY_PROVIDER.OPENAI]: Redacted.make(
    PREVIEW_HARNESS[CONVERSATION_RUNTIME.CODEX].standIn,
  ),
  [PROVIDER_KEY_PROVIDER.GOOGLE]: Redacted.make(
    PREVIEW_HARNESS[CONVERSATION_RUNTIME.GEMINI].standIn,
  ),
};

const PREVIEW_DEPLOYMENT = {
  WITH_KEYS: { ...RIG_ENVIRONMENT, previewApiKeys: ALL_STAND_INS, onPreview: true },
  WITHOUT_KEYS: { ...RIG_ENVIRONMENT, previewApiKeys: {}, onPreview: true },
} as const;

const accountPaying = (harness: Harness, saved: SavedPayer, admin: boolean) =>
  Effect.gen(function* () {
    const spec = HARNESS[harness];
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({
        id: userId,
        name: "Test User",
        email: `${userId}@app.test`,
        ...(admin ? { role: USER_ROLE.ADMIN } : undefined),
      }),
    );
    const workspaceId = yield* openWorkspace(userId);

    if (saved === SAVED_PAYER.PLAN) {
      yield* spec.savePlan(userId, workspaceId, false);

      return { userId, workspaceId, savedKey: undefined };
    }

    const savedKey = `sk-saved-${randomUUID()}`;
    const owner = { userId, provider: spec.keyProvider, kind: PROVIDER_KEY_KIND.API_KEY };
    yield* saveProviderKey({
      userId,
      workspaceId,
      provider: owner.provider,
      kind: owner.kind,
      sealed: sealProviderKey(rigKeyRing(), owner, Redacted.make(savedKey)),
      hint: "sk-…",
      fastAccess: null,
      now: new Date(0),
    });

    return { userId, workspaceId, savedKey };
  });

const paidOnDeployment = (
  userId: string,
  workspaceId: string,
  harness: (typeof PREVIEW_HARNESSES)[number],
  environment: typeof RIG_ENVIRONMENT,
) =>
  Effect.gen(function* () {
    const { provider } = PREVIEW_HARNESS[harness];

    const cloudAgent = {
      id: randomUUID(),
      organizationId: workspaceId,
      deviceId: null,
      machine: AGENT_MACHINE.VERCEL,
      model: HARNESS[harness].model,
    };

    const choice = yield* Effect.result(
      agentRuntimeChoice(userId, workspaceId, HARNESS[harness].model),
    );

    const turn = yield* Effect.result(launchPayerOf(userId, cloudAgent, provider));

    const key = yield* agentApiKeyOf(
      userId,
      workspaceId,
      HARNESS[harness].keyProvider,
      environment,
      KEY_REACH.CLOUD,
      undefined,
      API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE,
    );

    return {
      choice: Result.isSuccess(choice) ? choice.success.payer : choice.failure._tag,
      turn: Result.isSuccess(turn)
        ? turn.success.payer
        : Predicate.isTagged(turn.failure, "LaunchRefused")
          ? { keyRefusal: turn.failure.keyRefusal, reason: turn.failure.reason }
          : turn.failure._tag,
      key: Predicate.hasProperty(key, "key") ? Redacted.value(key.key) : key,
    };
  }).pipe(
    Effect.provideService(HostedEnvironment, environment),
    Effect.provide(recordingHttpClient(() => jsonResponse({}, HTTP_STATUS.SERVER_ERROR)).layer),
  );

const previewRefusal = (harness: (typeof PREVIEW_HARNESSES)[number], standing: string) => ({
  keyRefusal: KEY_REFUSAL.MISSING,
  reason: `Preview API key ${PREVIEW_HARNESS[harness].variable} ${standing}; a Preview never falls back to an account's plan or saved key`,
});

it.layer(SUITE)("a cloud agent's payer on Anthropic, OpenAI, and Gemini", (it) => {
  it.effect(
    "on a Preview holding the provider's key is always that key, ahead of a personal plan and of a saved API key that opens, while production keeps the plan or the saved key",
    () =>
      Effect.gen(function* () {
        for (const harness of PREVIEW_HARNESSES) {
          for (const saved of SAVED_PAYERS) {
            const { userId, workspaceId, savedKey } = yield* accountPaying(harness, saved, true);
            const label = `${harness} ${saved}`;

            expect(
              yield* paidOnDeployment(userId, workspaceId, harness, PREVIEW_DEPLOYMENT.WITH_KEYS),
              label,
            ).toEqual({
              choice: AGENT_PAYER.API_KEY,
              turn: AGENT_PAYER.API_KEY,
              key: PREVIEW_HARNESS[harness].standIn,
            });

            const production = yield* paidOnDeployment(
              userId,
              workspaceId,
              harness,
              RIG_ENVIRONMENT,
            );

            expect(production, label).toEqual(
              saved === SAVED_PAYER.PLAN
                ? {
                    choice: HARNESS[harness].planPayer,
                    turn: HARNESS[harness].planPayer,
                    key: undefined,
                  }
                : { choice: AGENT_PAYER.API_KEY, turn: AGENT_PAYER.API_KEY, key: savedKey },
            );
          }
        }
      }),
  );

  it.effect(
    "on a Preview without the provider's key, or for an account that is no admin, is refused rather than falling back to a personal plan or a saved API key",
    () =>
      Effect.gen(function* () {
        for (const harness of PREVIEW_HARNESSES) {
          for (const saved of SAVED_PAYERS) {
            const label = `${harness} ${saved}`;
            const admin = yield* accountPaying(harness, saved, true);
            const member = yield* accountPaying(harness, saved, false);

            const notConfigured = yield* paidOnDeployment(
              admin.userId,
              admin.workspaceId,
              harness,
              PREVIEW_DEPLOYMENT.WITHOUT_KEYS,
            );

            const adminOnly = yield* paidOnDeployment(
              member.userId,
              member.workspaceId,
              harness,
              PREVIEW_DEPLOYMENT.WITH_KEYS,
            );

            expect({ choice: notConfigured.choice, turn: notConfigured.turn }, label).toEqual({
              choice: "AgentCredentialMissing",
              turn: previewRefusal(harness, "is not configured for this agent's machine"),
            });
            expect({ choice: adminOnly.choice, turn: adminOnly.turn }, label).toEqual({
              choice: "AgentCredentialMissing",
              turn: previewRefusal(harness, "is spent only by an admin's account"),
            });
          }
        }
      }),
  );

  it.effect(
    "is the workspace's API key where the personal key it saved no longer opens, for a coding agent and never for a Manager on its owner's keys",
    () =>
      Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
        );
        const workspaceId = yield* openWorkspace(userId);
        const provider = PROVIDER_KEY_PROVIDER.ANTHROPIC;
        const kind = PROVIDER_KEY_KIND.API_KEY;
        const key = Redacted.make("sk-ant-fixture-key-0001");
        const placed = { provider, hint: "…0001", fastAccess: null, now: new Date(0) };

        const personal = yield* saveProviderKey({
          ...placed,
          userId,
          workspaceId,
          kind,
          sealed: sealProviderKey(rigKeyRing(), { userId: "user-gone", provider, kind }, key),
        });

        const admin = yield* workspaceDb(userId, workspaceId, WORKSPACE_ROLE.ADMIN);

        const shared = yield* saveWorkspaceProviderKey(admin, {
          ...placed,
          sealed: sealWorkspaceProviderKey(
            rigKeyRing(),
            { organizationId: workspaceId, provider },
            key,
          ),
        });

        const payerWith = (lookup: ApiKeyLookup) =>
          nextTurnPayerOf(userId, workspaceId, provider, KEY_REACH.CLOUD, lookup).pipe(
            Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
            Effect.provide(recordingHttpClient(() => jsonResponse({})).layer),
          );

        expect((yield* payerWith(API_KEY_LOOKUP.ACCOUNT_THEN_WORKSPACE)).subscriptionId).toBe(
          shared,
        );
        expect((yield* payerWith(API_KEY_LOOKUP.ACCOUNT_ONLY)).subscriptionId).toBe(personal);
      }),
  );
});

it.layer(SUITE)("a turn let go at its limit's reset that no message opened", (it) => {
  const released = (reachable: boolean) =>
    Effect.gen(function* () {
      const spec = HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE];

      const run = yield* accountWith(CONVERSATION_RUNTIME.CLAUDE_CODE, false, FALLBACK.NONE);

      const reached = reaching(run.userId, run.sessions);
      const post = yield* eventsRoute(reached);
      const sent = yield* writtenLine(run.agent, "Fix the invitations.");
      const opened = yield* run.sessions.open(sent);
      assert.ok(opened.outcome === SESSION_SEND_OUTCOME.ACCEPTED, JSON.stringify(opened));
      yield* run.sessions.deliverTurn(opened.sessionId, run.agent.conversationId);
      const [first] = yield* run.launches;
      assert.ok(first !== undefined);

      const answered = (lineId: string) => [
        { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
        { type: "system", subtype: "init", ...CLAUDE_TOP },
        { type: "result", subtype: "success", is_error: false, ...CLAUDE_TOP },
        { type: RUNNER_EVENT.IDLE },
      ];

      const posted = (said: readonly unknown[]) =>
        Effect.gen(function* () {
          const events = numbered(run.sequence.next, said);
          run.sequence.next += events.length;
          assert.equal(yield* post(first, events), 200);
          yield* TestClock.adjust(Duration.seconds(1));
        });

      run.sequence.next = first.firstSequence;
      yield* posted(answered(sent.lineId));
      yield* appendSessionEntries(
        { userId: run.userId, conversationId: run.agent.conversationId },
        { projectKey: "-workspace-repository", sessionId: SESSION },
        [{ type: "user", uuid: randomUUID(), parentUuid: null }],
      );
      const next = yield* writtenLine(run.agent, "Now the reminders.");
      const taken = yield* run.sessions.send(opened.sessionId, next);
      assert.equal(taken.outcome, SESSION_SEND_OUTCOME.ACCEPTED);
      yield* posted(answered(next.lineId));
      const { taskId } = run.agent;
      assert.ok(taskId !== null);
      yield* saveNotes(
        { userId: run.userId, taskId },
        [added("Expiry", "Invites expire after a week.")],
        { actor: DESCRIPTION_ACTOR.DEVELOPER },
      );
      yield* TestClock.adjust(Duration.seconds(1));
      const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(LIMIT_FOR);
      const [, ...unopened] = spec.limited(sent.lineId, resetsAt);
      yield* posted(unopened);

      const latest = Effect.map(latestTurnsOfReached([run.agent.conversationId]), (read) =>
        read.get(run.agent.conversationId),
      );

      const waiting = yield* latest;
      assert.ok(waiting !== undefined);
      assert.equal(waiting.status, TURN_STATUS.PAUSED);
      const target = { userId: run.userId, conversationId: run.agent.conversationId };
      assert.ok(Option.isNone(yield* turnOpeningLine(target, waiting.id)));
      yield* TestClock.adjust(LIMIT_FOR);
      const kept = keptAfterResponse();
      const logged: string[] = [];

      const logger = Logger.layer([
        Logger.make((options) => {
          logged.push([options.message].flat().map(String).join(" "));
        }),
      ]);

      yield* WAITED_TURN_DUE_CHECK.handle(waiting.id, resetsAt).pipe(
        Effect.andThen(Effect.raceFirst(kept.run, clockMoving)),
        Effect.provide(
          Layer.mergeAll(
            reachable ? reached : reaching("someone-else", run.sessions),
            noNetwork,
            kept.layer,
            logger,
          ),
        ),
      );

      return { ...run, post, spec, waiting, latest, logged };
    });

  it.effect(
    "is relaunched, told to pick its work up and what its task became since the turn before, and finishes as the same turn",
    () =>
      Effect.gen(function* () {
        const { launches, post, spec, waiting, latest, logged } = yield* released(true);
        const [, second, ...more] = yield* launches;
        assert.ok(second !== undefined, logged.join("\n"));
        assert.deepEqual([more.length, second.texts.length, second.resent], [0, 1, [true]]);
        assert.match(
          second.texts[0] ?? "",
          /your turn was cut short.*carry on from where it stopped/,
        );
        assert.match(second.ahead.join("\n"), /Invites expire after a week/);

        const finished = numbered(second.firstSequence, spec.finished(randomUUID()));
        assert.equal(yield* post(second, finished), 200);
        const turn = yield* latest;
        assert.deepEqual([turn?.id, turn?.status], [waiting.id, TURN_STATUS.SETTLED]);
      }),
  );

  it.effect("says why where it cannot be relaunched", () =>
    Effect.gen(function* () {
      const { launches, logged } = yield* released(false);
      assert.equal((yield* launches).length, 1);
      assert.ok(
        logged.includes("a released waiting turn was not retried: runtime_not_here"),
        logged.join("\n"),
      );
    }),
  );
});
