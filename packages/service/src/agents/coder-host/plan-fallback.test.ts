import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { GEMINI_EVENT, RUNNER_END, RUNNER_ENV, RUNNER_EVENT } from "@repo/agent-runner/protocol";
import { Database } from "@repo/database/core/query";
import {
  type Agent,
  createAgent,
  latestTurnsOfReached,
  readAgentRouting,
} from "@repo/database/models/agent-store";
import { deviceAgentLinesWaiting } from "@repo/database/models/device-agent-store";
import { beatDevice, registerDevice } from "@repo/database/models/device-store";
import { sealProviderKey } from "@repo/database/models/provider-key-seal";
import { listProviderKeyRows, saveProviderKey } from "@repo/database/models/provider-key-store";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import {
  DEVICE_LAYOUT,
  experimentInTestWorkspace,
  getTestDB,
  startTask,
} from "@repo/database/testing";
import { AGENT_MACHINE, AGENT_PAYER, type AgentPayer } from "@repo/features/agent-wire";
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
import { memorySandbox } from "@repo/sandbox/testing";
import { fixtureToken } from "@repo/sandbox/vercel/testing";
import { EXPERIMENT } from "@repo/settings";
import { TURN_STATUS, type WireRecord, type WireValue } from "@repo/wire";
import { HTTP_STATUS, jsonResponse, noNetwork, recordingHttpClient } from "@repo/wire/testing";
import { and, eq } from "drizzle-orm";
import { Clock, DateTime, Duration, Effect, Layer, Option, Redacted, Result, Schema } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";
import { sealCodexDeviceCredentials } from "../../accounts/chatgpt-credentials.js";
import { spentResetCredit } from "../../accounts/chatgpt-reset-credits.js";
import { sealGeminiPlan } from "../../accounts/gemini-plan-credential.js";
import { dueCheckListener } from "../../due-checks/due-checks.js";
import { HostedEnvironment } from "../../environment.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import {
  eventsRoute,
  type Launched,
  launchNamed,
  numbered,
  RIG_ENVIRONMENT,
  RIG_ORIGIN,
  resentOf,
  rigKeyRing,
  sandboxLaunch,
  wordsOf,
  writtenLine,
} from "../../testing/runner-rig.js";
import {
  readInputLine,
  readRunnerConfig,
  runnerSandboxApi,
} from "../../testing/runner-sandbox-fake.js";
import { claimedDeviceAgentLine } from "../device-agent.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import { SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import { AgentImage } from "./agent-image.js";
import {
  AgentCredentialMissing,
  agentRuntimeChoice,
  nextTurnPayerOf,
  unconnectedProviders,
} from "./agent-runtime-choice.js";
import { claudeCodeSessions } from "./claude-code-sessions.js";
import { codexSessions } from "./codex-sessions.js";
import { geminiSessions } from "./gemini-sessions.js";
import type { RunnerSessionsOptions } from "./runner-sessions.js";
import { NativeAgentSessions } from "./runtime-sessions.js";
import { agentFailureOf } from "./status.js";

/**
 * A plan's usage limit met mid-turn, end to end through the service, on
 * each harness and each machine: the runner's limited turn posted to the
 * events route, which reads the limit's moments and hands the turn on
 * (`turnRetried`), or holds it for the reset its timer releases it at
 * (`WAITED_TURN_DUE_CHECK`); the relaunch's payer chosen afresh
 * (`turnPayerOf`); the turn's line handed to the new launch, read from the
 * line store in the cloud and on its stdin on a Mac; and that launch's turn
 * posted back to the route, which finishes it. Only the runner, Vercel, and
 * the Mac are faked. Synthetic accounts, tokens, and ids throughout.
 */

/** What every case runs over: the store, and sandboxes kept in memory. */
const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const SESSION = "00000000-0000-4000-8000-000000000001";
const THREAD = "00000000-0000-4000-8000-000000000002";
const CODEX_EXECUTABLE = "/Users/fixture/Library/Application Support/Vespin/codex/bin/codex";

/** How long the limit a turn meets stands from the test's clock. */
const LIMIT_FOR = Duration.hours(1);

/** Who may pay once the first subscription meets its limit, or, with no subscription, once the first of two API keys runs out of quota. */
const FALLBACK = {
  NEXT_PLAN: "next_plan",
  API_KEY: "api_key",
  NEXT_KEY: "next_key",
  NONE: "none",
} as const;

type Fallback = (typeof FALLBACK)[keyof typeof FALLBACK];

const CLAUDE_TOP = { parent_tool_use_id: null, session_id: SESSION };

/** A Gemini turn its key's quota cut short: `agy`'s session opened, and the launch ended on Google's 429. */
const geminiOutOfQuota = (lineId: string): readonly unknown[] => [
  { type: RUNNER_EVENT.ACCEPTED, uuid: lineId },
  { type: GEMINI_EVENT.SESSION, sessionId: SESSION, made: true, modelId: "gemini-4-neon-high" },
  {
    type: RUNNER_EVENT.END,
    reason: RUNNER_END.FAILED,
    detail:
      "Error 429, Message: You exceeded your current quota, please check your plan and billing details., Status: RESOURCE_EXHAUSTED, Details: []",
  },
];

/** One notification app-server sends on the session's thread, as the runner posts it. */
const codexNotification = (method: string, params: WireRecord) => ({
  method,
  params: { threadId: THREAD, turnId: "turn-1", ...params },
});

/** What each harness's account keeps, and how its runner says a turn met the plan's limit or finished. */
const HARNESS = {
  [CONVERSATION_RUNTIME.CLAUDE_CODE]: {
    model: "anthropic/claude-opus-5.5",
    planPayer: AGENT_PAYER.CLAUDE_SUBSCRIPTION,
    /** A setup-token, sealed as Settings saves it, after the account's first where `add` asks. */
    savePlan: (userId: string, add: boolean) => {
      const owner = {
        userId,
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      };

      return saveProviderKey(
        userId,
        owner.provider,
        owner.kind,
        sealProviderKey(rigKeyRing(), owner, Redacted.make(`sk-ant-oat01-${randomUUID()}`)),
        "sk-ant-oat…",
        null,
        new Date(0),
        null,
        add ? { add: true } : undefined,
      );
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
    /** An API key's organization out of credit, as the CLI flags the answer Anthropic refused. */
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
    /** A ChatGPT sign-in, sealed as its device-code login saves it, whose token outlasts the case, after the account's first where `add` asks. */
    savePlan: (userId: string, add: boolean) =>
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

        return yield* saveProviderKey(
          userId,
          PROVIDER_KEY_PROVIDER.OPENAI,
          PROVIDER_KEY_KIND.CHATGPT_OAUTH,
          sealed,
          hint,
          null,
          now,
          accessExpiresAt,
          add ? { add: true } : undefined,
        );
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
    /** An API key OpenAI refused for its quota, which Codex files as a usage limit. */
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
    /** A Google AI plan's sign-in, sealed as its login saves it; an account holds one, so `add` adds none. */
    savePlan: (userId: string, _add: boolean) =>
      saveProviderKey(
        userId,
        PROVIDER_KEY_PROVIDER.GOOGLE,
        PROVIDER_KEY_KIND.GEMINI_PLAN,
        sealGeminiPlan(
          rigKeyRing(),
          userId,
          { token: `{"refresh_token":"fixture-${randomUUID()}"}`, authState: undefined },
          "1.5.21",
        ),
        "Google AI",
        null,
        new Date(0),
      ),
    keyProvider: PROVIDER_KEY_PROVIDER.GOOGLE,
    limited: (lineId: string, _resetsAt: number) => geminiOutOfQuota(lineId),
    /** Google's 429, on the plan or the key alike, which `agy` fails the prompt with and the runner ends on, as the Gemini API's Go SDK words it. */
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

/** A Mac's launch as it claims its line: the bearer it is handed, and the lines on its stdin. */
const macLaunch = (userId: string, deviceId: string, lineId: string) =>
  Effect.gen(function* () {
    const claimed = Option.getOrThrow(
      yield* claimedDeviceAgentLine(userId, deviceId, lineId).pipe(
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
      texts: lines.flatMap(wordsOf),
      resent: lines.flatMap(resentOf),
    };

    return launched;
  });

/** An account on the harness's plan, with the fallback the case names, and one agent on the machine given, in no repository: the agent, its sessions, and its launches so far. */
const accountWith = (harness: Harness, onMac: boolean, fallback: Fallback) =>
  Effect.gen(function* () {
    const spec = HARNESS[harness];
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
    );

    const saveKey = () => {
      const owner = { userId, provider: spec.keyProvider, kind: PROVIDER_KEY_KIND.API_KEY };

      return saveProviderKey(
        userId,
        owner.provider,
        owner.kind,
        sealProviderKey(rigKeyRing(), owner, Redacted.make(`sk-fixture-${randomUUID()}`)),
        "sk-…",
        null,
        new Date(0),
      );
    };

    if (fallback !== FALLBACK.NEXT_KEY) yield* spec.savePlan(userId, false);

    if (fallback === FALLBACK.NEXT_PLAN) yield* spec.savePlan(userId, true);

    if (fallback === FALLBACK.API_KEY) yield* saveKey();

    if (fallback === FALLBACK.NEXT_KEY) {
      yield* saveKey();

      // Note that a Gemini account keeping a ChatGPT plan between its keys still moves to its next key, since the plan is OpenAI's alone.
      if (harness === CONVERSATION_RUNTIME.GEMINI) {
        yield* HARNESS[CONVERSATION_RUNTIME.CODEX].savePlan(userId, false);
      }

      yield* saveKey();
    }

    const deviceId = randomUUID();

    // Note that a Mac past no fallback is one whose host takes no credential handed, as one from before the capability.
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

    if (harness === CONVERSATION_RUNTIME.GEMINI) {
      yield* experimentInTestWorkspace(userId, EXPERIMENT.GEMINI);
    }

    const started = yield* createAgent(userId, {
      taskId: task.id,
      idempotencyKey: randomUUID(),
      model: spec.model,
      effort: "high",
      descriptionSnapshot: "# Teammate invitations\n",
      prompt: null,
      repository: null,
      runtime: harness,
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
      instructions: () => Effect.succeed("You are a Vespin coding agent."),
      nextSequence: () => Effect.sync(() => sequence.next),
    };

    const built =
      harness === CONVERSATION_RUNTIME.CODEX
        ? codexSessions(options)
        : harness === CONVERSATION_RUNTIME.GEMINI
          ? geminiSessions(options)
          : claudeCodeSessions(options);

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
            reference: Effect.succeed("agent-image:fixture"),
            runner: Effect.succeed([]),
          }),
        ),
      ),
    );

    // Each launch so far, in order: a sandbox's commands, or the launch lines its Mac claimed, each
    // with the messages written to its runner after it, which its Mac's lines keep until they are taken.
    const claimed: Launched[] = [];
    const writtenTo = new Map<string, number>();

    const launches = onMac
      ? Effect.gen(function* () {
          const waiting = yield* deviceAgentLinesWaiting(userId, deviceId);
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
      : Effect.forEach(api.commands, (command) => sandboxLaunch(api, userId, command));

    // A Mac beats on while it waits for the agent's next launch; a sandbox has nothing to beat.
    const beat = onMac ? Effect.asVoid(beatDevice(userId, deviceId)) : Effect.void;

    return { userId, agent, api, sessions, sequence, launches, beat };
  });

type Sessions = Effect.Success<ReturnType<typeof accountWith>>["sessions"];

/** The harnesses a limited turn is handed on to: the account's sessions given, and none of any other account's. */
const reaching = (userId: string, sessions: Sessions) =>
  Layer.succeed(NativeAgentSessions, {
    sessions: (_runtime, account) =>
      account === userId ? Option.some(Effect.succeed(sessions)) : Option.none(),
  });

/** A case of the fallback: its harness, where it runs, the fallback it is past, and who its relaunch runs on. */
interface FallbackCase {
  readonly name: string;
  readonly harness: keyof typeof HARNESS;
  readonly onMac: boolean;
  readonly fallback: Fallback;
  readonly payer: AgentPayer;
}

/**
 * Each harness on each machine, past each fallback, and who its relaunch
 * must run on: in the cloud, past each fallback; on a Mac, which runs on
 * its own login first, past it onto the account's credentials its host
 * takes handed, the Claude plan ahead of the key and never a ChatGPT plan,
 * and on a host that takes none, only at the reset.
 */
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

/**
 * Gemini, in the cloud alone: past its Google AI plan's limit onto its key,
 * and past the first of two keys out of quota, with a ChatGPT plan saved
 * between them, which never pays for it.
 */
const GEMINI_CASES: readonly FallbackCase[] = [FALLBACK.API_KEY, FALLBACK.NEXT_KEY].map(
  (fallback) => ({
    name: `${CONVERSATION_RUNTIME.GEMINI} in the cloud, ${fallback}`,
    harness: CONVERSATION_RUNTIME.GEMINI,
    onMac: false,
    fallback,
    payer: AGENT_PAYER.API_KEY,
  }),
);

afterEach(() => {
  vi.unstubAllEnvs();
});

it.layer(SUITE)("a turn its plan's limit cuts short", (it) => {
  it.effect.each([...CASES, ...GEMINI_CASES])(
    "goes on with the next payer, or at the reset, its relaunch handed the turn's line, and finishes: $name",
    ({ harness, onMac, fallback, payer }) =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const spec = HARNESS[harness];

        const { userId, agent, sessions, sequence, launches, beat } = yield* accountWith(
          harness,
          onMac,
          fallback,
        );

        const reached = reaching(userId, sessions);

        // Note that the timers are armed beside the route, so a turn held for its limit's reset resumes through its own.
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

        // The first launch's turn meets its subscription's limit, which the route writes and hands the turn on past.
        const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(LIMIT_FOR);

        const limited = numbered(
          first.firstSequence,
          fallback === FALLBACK.NEXT_KEY
            ? spec.outOfQuota(sent.lineId)
            : spec.limited(sent.lineId, resetsAt),
        );

        sequence.next = first.firstSequence + limited.length;
        assert.equal(yield* post(first, limited), 200);

        // Where no payer has room, the turn waits for the reset, at which its timer hands it on.
        if (fallback === FALLBACK.NONE) {
          yield* TestClock.adjust(Duration.subtract(LIMIT_FOR, Duration.seconds(1)));
          assert.equal((yield* launches).length, 1);
          yield* beat;
          yield* TestClock.adjust(Duration.seconds(1));

          // Note that the timer's fiber relaunches through the store, so the test yields until it has.
          for (let step = 0; step < 500 && (yield* launches).length < 2; step += 1) {
            yield* Effect.yieldNow;
          }
        }

        const all = yield* launches;
        assert.equal(all.length, 2);
        const [, second] = all;
        assert.ok(second !== undefined);
        assert.deepEqual(second.texts, ["Fix the invitations."]);
        // The line goes to a session that already holds it, which drops a prompt under an id it holds.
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
    "a Google AI plan's limit Google named no reset for is passed over for 10 minutes, as a key's is, and a teammate's line its starter's plan no longer admits is not handed on",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const spec = HARNESS[CONVERSATION_RUNTIME.GEMINI];

        // The turn the plan's 429 cuts short, and whether its line went on to a second launch.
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
            const limited = numbered(first.firstSequence, spec.limited(sent.lineId, 0));
            run.sequence.next = first.firstSequence + limited.length;
            assert.equal(yield* post(first, limited), 200);

            return { ...run, relaunched: (yield* run.launches).length === 2 };
          });

        const own = yield* limitedTurn((agent) => writtenLine(agent, "Fix the invitations."));
        assert.equal(own.relaunched, true);

        // The payer a launch would choose, read under the deployment's ring, which a plan's sign-in opens under.
        const next = nextTurnPayerOf(own.userId, MODEL_PROVIDER.GOOGLE).pipe(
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

        const teammates = yield* limitedTurn((agent) =>
          Effect.gen(function* () {
            const teammate = `user-${randomUUID()}`;
            yield* Effect.flatMap(Database, (db) =>
              db
                .insert(user)
                .values({ id: teammate, name: "Teammate", email: `${teammate}@app.test` }),
            );

            return yield* writtenLine(agent, "Fix the invitations.", teammate);
          }),
        );

        assert.equal(teammates.relaunched, false);
      }),
  );
});

/** The test's clock as a Gemini key's model call is refused: 7:40 AM Pacific (PST) on Dec 3, 2026. */
const REFUSED_AT = Date.UTC(2026, 11, 3, 15, 40);

/**
 * Each error Google documents for a model call (aistudio.google.com/docs/api-errors.md,
 * rate-limits.md), its body as the page shapes it, and what the key is
 * stored as: "RPD quotas reset at midnight Pacific time", here midnight PST
 * on Dec 4; a spend cap or a rate limit agy did not wait out after a
 * rolling 10 minutes, or after the delay its `RetryInfo` names; a 402
 * "Don't retry"; a 403 refused.
 */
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
    code: "payment_required",
    detail:
      '{"error":{"code":"payment_required","message":"Your Prepay credit balance is depleted."}}',
    stored: [PROVIDER_KEY_STATUS.QUOTA_EXCEEDED, undefined],
  },
  {
    code: "permission_denied",
    detail:
      '{"error":{"code":"permission_denied","message":"Your API key lacks permission for this resource, or your project is restricted or requires verification or billing changes."}}',
    stored: [PROVIDER_KEY_STATUS.INVALID, undefined],
  },
] as const;

it.layer(SUITE)("a Claude plan's room", (it) => {
  it.effect(
    "is its usage as read: a limit a later reading lifted holds nothing, and a stale reading is read afresh before the choice",
    () =>
      Effect.gen(function* () {
        const userId = `user-${randomUUID()}`;
        yield* Effect.flatMap(Database, (db) =>
          db.insert(user).values({ id: userId, name: "Fixture", email: `${userId}@app.test` }),
        );
        const spec = HARNESS[CONVERSATION_RUNTIME.CLAUDE_CODE];
        yield* spec.savePlan(userId, false);

        const keyOwner = {
          userId,
          provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
          kind: PROVIDER_KEY_KIND.API_KEY,
        };

        yield* saveProviderKey(
          userId,
          keyOwner.provider,
          keyOwner.kind,
          sealProviderKey(rigKeyRing(), keyOwner, Redacted.make(`sk-ant-api03-${randomUUID()}`)),
          "sk-ant-…",
          null,
          new Date(0),
        );
        yield* TestClock.adjust(Duration.hours(1));
        const now = yield* Clock.currentTimeMillis;
        const resetsAt = now + Duration.toMillis(Duration.hours(2));

        // A turn wrote a limit naming no reset; a reading heard since says the plan has room.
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

        // Anthropic answers the usage read with the 5-hour window used up.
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

        const next = nextTurnPayerOf(userId, MODEL_PROVIDER.ANTHROPIC).pipe(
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
});

it.layer(SUITE)("a Gemini key's model call Google refused", (it) => {
  it.effect.each(GOOGLE_REFUSALS)(
    "stores the key as Google's docs read the error: $code",
    ({ detail, stored }) =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        yield* TestClock.setTime(REFUSED_AT);

        const { userId, agent, sessions, sequence, launches } = yield* accountWith(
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

        const key = (yield* listProviderKeyRows(userId, PROVIDER_KEY_KIND.API_KEY)).find(
          (row) => row.id === refusedOn.subscriptionId,
        );

        assert.deepEqual([key?.status, key?.limitResetsAt?.getTime()], stored);
      }),
  );
});

it.layer(SUITE)("a reset credit spent on a ChatGPT plan at its limit", (it) => {
  it.effect(
    "carries on the plan's waiting Codex agent before its reset, a retry ChatGPT did not answer sending the same key, and leaves another account's waiting agent waiting",
    () =>
      Effect.gen(function* () {
        vi.stubEnv("VERCEL_OIDC_TOKEN", fixtureToken());
        const spec = HARNESS[CONVERSATION_RUNTIME.CODEX];

        const limitedAgent = Effect.gen(function* () {
          const { userId, agent, sessions, sequence, launches } = yield* accountWith(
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
          const [plan] = yield* listProviderKeyRows(userId, PROVIDER_KEY_KIND.CHATGPT_OAUTH);
          assert.ok(plan !== undefined);

          return { userId, agent, reached, launches, plan };
        });

        const mine = yield* limitedAgent;
        const theirs = yield* limitedAgent;

        // ChatGPT takes nothing the first time it is asked to spend, spends one the second, and then counts what is left.
        const spends = [
          jsonResponse({}, HTTP_STATUS.SERVER_ERROR),
          jsonResponse({ code: "reset" }),
        ];

        // ChatGPT lists the plan's credits in no order, a spent one among them.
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
          spentResetCredit(mine.userId, rigKeyRing(), mine.plan.id, under).pipe(
            Effect.provide(Layer.merge(chatgpt.layer, mine.reached)),
          );

        const unanswered = yield* spendUnder(key);
        const retried = yield* spendUnder(key);
        // The next press, once the plan's credits are listed, names the one that expires soonest.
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

        const [plan] = yield* listProviderKeyRows(mine.userId, PROVIDER_KEY_KIND.CHATGPT_OAUTH);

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
        yield* HARNESS[CONVERSATION_RUNTIME.CODEX].savePlan(userId, false);

        // Read under the deployment's ring, which the plan's sign-in opens under.
        const onRing = Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT);

        const cursor = yield* onRing(Effect.result(agentRuntimeChoice(userId, "cursor/auto")));
        const gpt = yield* onRing(agentRuntimeChoice(userId, "openai/gpt-6.1-sol"));
        const unconnected = yield* onRing(unconnectedProviders(userId));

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
