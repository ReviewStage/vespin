import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { INPUT_LINE, RUNNER_END, RUNNER_EVENT } from "@repo/agent-runner/protocol";
import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { settleRunnerLostTurns } from "@repo/database/models/abandoned-turns";
import {
  agentQueueNow,
  claimQueueHead,
  queueSentLine,
} from "@repo/database/models/agent-queue-store";
import {
  type Agent,
  createAgent,
  latestTurnsOfReached,
  readAgent,
  readAgentRouting,
} from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { runnerLinesPast } from "@repo/database/models/runner-line-store";
import { storeWriter } from "@repo/database/models/writer";
import { accountProviderKey } from "@repo/database/schemas/account-provider-key";
import { agentBootTable } from "@repo/database/schemas/agent-boot";
import { user } from "@repo/database/schemas/auth";
import { messages, turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME, MESSAGE_SENDER } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, openWorkspace, startTask } from "@repo/database/testing";
import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import { BOOT_PHASE } from "@repo/features/agent-boot";
import { AGENT_KIND, AGENT_MACHINE } from "@repo/features/agent-wire";
import { DEVICE_CAPABILITY } from "@repo/features/device-agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import {
  ACTION_RESULT_STATUS,
  isRecord,
  isWireArray,
  MESSAGE_ROLE,
  SANDBOX_PROVIDER,
  TURN_ORIGIN,
  TURN_STATUS,
  valueFromJsonText,
  type WireRecord,
} from "@repo/wire";
import { sentLineId } from "@repo/wire/host-ids";
import { noNetwork } from "@repo/wire/testing";
import { GOAL_PART } from "@repo/wire/ui-messages";
import { and, eq, isNull, sql } from "drizzle-orm";
import { Clock, Duration, Effect, Layer, Option, Redacted, Result } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, vi } from "vitest";
import { sealCodexDeviceCredentials } from "../../accounts/chatgpt-credentials.js";
import { USER_ROLE } from "../../admin/admin-access.js";
import { HOSTED_API_ERROR, type HostedApiError, TURN_FAILURE } from "../../core.js";
import { HostedEnvironment, type HostedEnvironmentValues } from "../../environment.js";
import { keptAfterResponse } from "../../http/after-response.js";
import {
  modelCatalogOf,
  type OfferedModel,
  providerModelOf,
} from "../../providers/model-catalog.js";
import { SlackBot, slackBotOver } from "../../slack/slack-bot.js";
import { fixtureAgentImage } from "../../testing/agent-image-fake.js";
import { text, transcriptRow } from "../../testing/agents-app-support.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import {
  eventsRoute,
  instructionsHolding,
  numbered,
  RIG_ENVIRONMENT,
  RIG_ORIGIN,
  rigKeyRing,
  sandboxLaunch,
  writtenLine,
} from "../../testing/runner-rig.js";
import { runnerSandboxApi } from "../../testing/runner-sandbox-fake.js";
import { agentChoiceWritten } from "../agent-change.js";
import { AGENT_CALLER, runListModels, runUpdateAgent } from "../agent-tools.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import { AgentImage } from "./agent-image.js";
import { sendClaimed } from "./agent-queue.js";
import { claudeCodeAdapter } from "./claude-code-sessions.js";
import { codexAdapter } from "./codex-sessions.js";
import { geminiAdapter } from "./gemini-sessions.js";
import { type RunnerSessionsOptions, runnerSessions } from "./runner-sessions.js";
import { NativeAgentSessions, routedSessions } from "./runtime-sessions.js";
import { STEER_OUTCOME, steerAgentWritten } from "./steer.js";
import { switchedAgent } from "./switch.js";
import { CODER_TOOL_SET } from "./tool-set.js";
import { TURN_SENT, TurnQueue } from "./turn-delivery.js";
import { WAITED_TURN_DUE_CHECK } from "./waited-turn-due-check.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const CLAUDE = "anthropic/claude-opus-5.5";
const GPT = "openai/gpt-6.1-sol";
const CURSOR = "cursor/composer-2.5";
const GEMINI = "google/gemini-4-neon";

const PROMPT = "Fix the invitations.";
const NEXT = "Start with the emails.";

const SELF_OFFERED: readonly OfferedModel[] = [
  {
    id: CLAUDE,
    name: "Claude Opus 5.5",
    provider: MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "high"],
  },
  { id: GPT, name: "GPT-6.1 Sol", provider: MODEL_PROVIDER.OPENAI, efforts: ["high"] },
];

const clockMoving = TestClock.adjust(Duration.seconds(1)).pipe(
  Effect.andThen(TestClock.withLive(Effect.sleep(Duration.millis(10)))),
  Effect.forever,
);

const PG_MESSAGE_LIMIT_BYTES = 16 * 1024 * 1024;

const AGY_USER_STEP_BYTES = 192_000;

function runtimeOfModel(model: string) {
  if (model === GPT) return CONVERSATION_RUNTIME.CODEX;

  if (model === CURSOR) return CONVERSATION_RUNTIME.CURSOR;

  return model === GEMINI ? CONVERSATION_RUNTIME.GEMINI : CONVERSATION_RUNTIME.CLAUDE_CODE;
}

const GOAL_SET = {
  type: GOAL_PART,
  data: {
    event: "set",
    condition: "Every invitation sends",
    reason: null,
    turns: null,
    tokens: null,
    tokenBudget: null,
  },
};

const savedKey = (userId: string, workspaceId: string, provider: ProviderKeyProvider) => {
  const owner = { userId, provider, kind: PROVIDER_KEY_KIND.API_KEY };

  return saveProviderKey({
    userId,
    workspaceId,
    provider,
    kind: owner.kind,
    sealed: sealProviderKey(rigKeyRing(), owner, Redacted.make(`sk-fixture-${randomUUID()}`)),
    hint: "sk-…",
    fastAccess: null,
    now: new Date(0),
  });
};

interface AccountAsked {
  readonly keys: readonly ProviderKeyProvider[];
  readonly model: string;
  readonly onMac?: boolean;
  readonly onHostVm?: boolean;
  readonly admin?: boolean;
  readonly manager?: boolean;
  readonly permissionMode?: AgentPermissionMode;
  readonly runtime?: (typeof CONVERSATION_RUNTIME)[keyof typeof CONVERSATION_RUNTIME];
}

const accountWith = (asked: AccountAsked) =>
  Effect.gen(function* () {
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({
        id: userId,
        name: "Test User",
        email: `${userId}@app.test`,
        ...(asked.admin === true ? { role: USER_ROLE.ADMIN } : undefined),
      }),
    );

    const workspaceId = yield* openWorkspace(userId);

    for (const provider of asked.keys) yield* savedKey(userId, workspaceId, provider);
    const deviceId = randomUUID();

    if (asked.onMac === true) {
      yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });
    }

    if (asked.onHostVm === true) {
      yield* registerDevice(userId, {
        id: deviceId,
        name: "Studio",
        ...DEVICE_LAYOUT,
        capabilities: [DEVICE_CAPABILITY.RUNS_VMS],
      });
    }

    const task = yield* startTask(userId, { name: "Teammate invitations" });

    const started = yield* createAgent(userId, {
      ...(asked.manager === true
        ? { kind: AGENT_KIND.MANAGER, taskId: null, workspaceId }
        : { taskId: task.id }),
      idempotencyKey: randomUUID(),
      model: asked.model,
      effort: "high",
      descriptionSnapshot: "# Teammate invitations\n",
      prompt: null,
      repository: null,
      runtime: asked.runtime ?? runtimeOfModel(asked.model),
      ...(asked.permissionMode === undefined
        ? undefined
        : { permissionMode: asked.permissionMode }),
      ...(asked.onMac === true ? { machine: AGENT_MACHINE.DEVICE, deviceId } : undefined),
      ...(asked.onHostVm === true
        ? { machine: AGENT_MACHINE.DEVICE, deviceId, sandboxProvider: SANDBOX_PROVIDER.HOST }
        : undefined),
    });

    const agent = Option.getOrThrow(started).agent;

    return { userId, agent };
  });

const harnessesOf = (userId: string) =>
  Effect.gen(function* () {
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

    const environment = Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT);

    const built = Layer.mergeAll(
      api.layer,
      agentMachinesLayer({ run: (effect) => Effect.runPromise(effect) }).pipe(
        Layer.provide(Layer.merge(api.layer, environment)),
      ),
      environment,
      NO_GITHUB,
      Layer.succeed(AgentImage, {
        ...fixtureAgentImage(),
      }),
    );

    const claude = yield* runnerSessions(claudeCodeAdapter(options), options).pipe(
      Effect.provide(built),
    );

    const codex = yield* runnerSessions(codexAdapter(options), options).pipe(Effect.provide(built));

    const gemini = yield* runnerSessions(geminiAdapter(options), options).pipe(
      Effect.provide(built),
    );

    const sessions = Layer.succeed(NativeAgentSessions, {
      sessions: (runtime, account) =>
        account !== userId
          ? Option.none()
          : runtime === CONVERSATION_RUNTIME.CODEX
            ? Option.some(Effect.succeed(codex))
            : runtime === CONVERSATION_RUNTIME.CLAUDE_CODE
              ? Option.some(Effect.succeed(claude))
              : runtime === CONVERSATION_RUNTIME.GEMINI
                ? Option.some(Effect.succeed(gemini))
                : Option.none(),
    });

    const reached = Layer.merge(sessions, noNetwork);

    const launches = Effect.forEach(api.commands, (command) => sandboxLaunch(userId, command));

    return { api, sequence, claude, codex, gemini, sessions, reached, launches };
  });

const claudePlan = (userId: string, workspaceId: string) => {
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
  });
};

const CLAUDE_TOP = { parent_tool_use_id: null, session_id: "00000000-0000-4000-8000-000000000001" };

const claudeLimited = (lineId: string, resetsAt: number): readonly unknown[] => [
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
      content: [{ type: "text", text: "You've hit your session limit" }],
    },
    error: "rate_limit",
    uuid: randomUUID(),
    ...CLAUDE_TOP,
  },
  { type: "result", subtype: "success", is_error: true, ...CLAUDE_TOP },
  { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
];

const codexTurn = (method: string, turn: WireRecord) => ({
  method,
  params: { threadId: "00000000-0000-4000-8000-000000000002", turnId: "turn-1", turn },
});

const codexFinished = (lineIds: readonly string[]): readonly unknown[] => [
  ...lineIds.map((uuid) => ({ type: RUNNER_EVENT.ACCEPTED, uuid })),
  codexTurn("turn/started", { id: "turn-1" }),
  codexTurn("turn/completed", { id: "turn-1", status: "completed" }),
  { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
];

const agentNow = (agent: Agent) =>
  Effect.map(readAgent(agent.userId, agent.id), (read) => Option.getOrThrow(read));

afterEach(() => {
  vi.unstubAllEnvs();
});

it.layer(SUITE)("an agent switched to another provider's harness", (it) => {
  interface RefusedCase {
    readonly name: string;
    readonly asked: AccountAsked;
    readonly to: string;
    readonly standing?: (agent: Agent) => Effect.Effect<unknown, StoreFailure, DatabaseServices>;
    readonly deployment?: HostedEnvironmentValues;
    readonly error: HostedApiError;
  }

  const KEYS = [PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_PROVIDER.OPENAI];

  const KEYS_AND_CURSOR = [...KEYS, PROVIDER_KEY_PROVIDER.CURSOR];

  const REFUSED: readonly RefusedCase[] = [
    {
      name: "a mode the new harness does not take",
      asked: {
        keys: KEYS,
        model: CLAUDE,
        permissionMode: AGENT_PERMISSION_MODE.ASK,
      },
      to: CURSOR,
      error: HOSTED_API_ERROR.PERMISSION_MODE_REFUSED,
    },
    {
      name: "a Mac that runs no such harness",
      asked: { keys: KEYS, model: CLAUDE, onMac: true },
      to: GPT,
      error: HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
    },
    {
      name: "no payer for the new provider",
      asked: { keys: [PROVIDER_KEY_PROVIDER.ANTHROPIC], model: CLAUDE },
      to: GPT,
      error: HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING,
    },
    {
      name: "no payer for the new provider, in a VM on its starter's Mac as in the cloud",
      asked: { keys: [PROVIDER_KEY_PROVIDER.ANTHROPIC], model: CLAUDE, onHostVm: true },
      to: GPT,
      error: HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING,
    },
    {
      name: "an admin's agent in a VM on its starter's Mac, on a Preview whose stand-in keys never reach the Mac",
      asked: { keys: KEYS, model: CLAUDE, onHostVm: true, admin: true },
      to: GPT,
      deployment: {
        ...RIG_ENVIRONMENT,
        previewApiKeys: {
          [PROVIDER_KEY_PROVIDER.ANTHROPIC]: Redacted.make("sk-ant-preview-stand-in-3333"),
          [PROVIDER_KEY_PROVIDER.OPENAI]: Redacted.make("sk-proj-preview-stand-in-3333"),
        },
        onPreview: true,
      },
      error: HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING,
    },
    {
      name: "a goal running",
      asked: { keys: KEYS, model: GPT },
      to: CLAUDE,
      standing: (agent) => transcriptRow(agent, 1_000, MESSAGE_ROLE.ASSISTANT, [GOAL_SET]),
      error: HOSTED_API_ERROR.AGENT_NOT_READY,
    },
    {
      name: "a transcript that does not read",
      asked: { keys: KEYS, model: GPT },
      to: CLAUDE,
      standing: (agent) =>
        Effect.gen(function* () {
          yield* transcriptRow(agent, 1_000, MESSAGE_ROLE.ASSISTANT, [text("Done.")]);
          const db = yield* Database;
          yield* db
            .update(messages)
            .set({ parts: sql`'[{"type":"text"}]'::jsonb` })
            .where(eq(messages.conversationId, agent.conversationId));
        }),
      error: HOSTED_API_ERROR.UNAVAILABLE,
    },
  ];

  it.effect.each(REFUSED)("is refused, changing nothing, for $name", (refusedCase) =>
    Effect.gen(function* () {
      const { userId, agent } = yield* accountWith(refusedCase.asked);
      const { reached } = yield* harnessesOf(userId);
      yield* refusedCase.standing?.(agent) ?? Effect.void;

      const switched = yield* Effect.result(
        switchedAgent(
          userId,
          agent,
          { model: refusedCase.to, effort: "high" },
          () => Effect.void,
        ).pipe(
          Effect.provide(reached),
          refusedCase.deployment === undefined
            ? (effect) => effect
            : Effect.provideService(HostedEnvironment, refusedCase.deployment),
        ),
      );

      const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

      assert.deepEqual(
        [
          Result.isFailure(switched) ? switched.failure.error : undefined,
          routing.runtime,
          (yield* agentNow(agent)).model,
        ],
        [refusedCase.error, runtimeOfModel(agent.model), agent.model],
      );
    }),
  );

  const EVERY_KEY = Object.values(PROVIDER_KEY_PROVIDER);
  const EVERY_MODEL = [CLAUDE, GPT, CURSOR, GEMINI];

  const catalog = modelCatalogOf(
    [CLAUDE, GPT, GEMINI].map((id) => {
      const named = providerModelOf(id);
      assert.ok(named !== undefined);

      return { id, name: id, provider: named.provider, efforts: ["high"] };
    }),
  );

  interface ListedCase {
    readonly name: string;
    readonly asked: AccountAsked;
    readonly goal?: boolean;
    readonly models: readonly string[];
  }

  const LISTED: readonly ListedCase[] = [
    {
      name: "a coding agent in the cloud with every provider paid for",
      asked: { keys: EVERY_KEY, model: CLAUDE },
      models: EVERY_MODEL,
    },
    {
      name: "a Manager with every provider paid for",
      asked: { keys: EVERY_KEY, model: CLAUDE, manager: true },
      models: EVERY_MODEL,
    },
    {
      name: "a Manager with two providers paid for",
      asked: { keys: KEYS, model: GPT, manager: true },
      models: [CLAUDE, GPT],
    },
    {
      name: "a coding agent in a VM on a Mac with two providers paid for",
      asked: { keys: KEYS, model: CLAUDE, onHostVm: true },
      models: [CLAUDE, GPT],
    },
    {
      name: "a coding agent on a Mac with Claude Code alone, whatever keys are saved",
      asked: { keys: EVERY_KEY, model: CLAUDE, onMac: true },
      models: [CLAUDE],
    },
    {
      name: "a coding agent on a Mac with Claude Code alone, moved off Codex with no key saved",
      asked: { keys: [], model: GPT, onMac: true },
      models: [CLAUDE, GPT],
    },
    {
      name: "a coding agent in a permission mode Cursor does not take",
      asked: { keys: KEYS_AND_CURSOR, model: CLAUDE, permissionMode: AGENT_PERMISSION_MODE.ASK },
      models: [CLAUDE, GPT],
    },
    {
      name: "a coding agent whose goal runs",
      asked: { keys: EVERY_KEY, model: GPT },
      goal: true,
      models: [GPT],
    },
  ];

  it.effect.each(LISTED)("list_models names the models a pick moves to, for $name", (row) =>
    Effect.gen(function* () {
      const opened = Effect.gen(function* () {
        const account = yield* accountWith(row.asked);

        if (row.goal === true) {
          yield* transcriptRow(account.agent, 1_000, MESSAGE_ROLE.ASSISTANT, [GOAL_SET]);
        }

        return { ...account, reached: (yield* harnessesOf(account.userId)).reached };
      });

      const { userId, agent, reached } = yield* opened;

      const answer = yield* runListModels(
        {
          caller: {
            kind: AGENT_CALLER.MEMBER,
            userId,
            workspaceId: agent.organizationId,
            clientId: "client-1",
          },
        },
        { agentId: agent.id },
      ).pipe(Effect.provide(Layer.mergeAll(reached, catalog, NO_GITHUB)));

      assert.ok(isWireArray(answer.models), JSON.stringify(answer));
      const ids = answer.models.map((model) => (isRecord(model) ? model.id : undefined));

      const taken = yield* Effect.filter(EVERY_MODEL, (model) =>
        Effect.gen(function* () {
          const picked = yield* opened;

          const written = yield* Effect.result(
            agentChoiceWritten(yield* memberDb(picked.userId), picked.agent, {
              model,
              effort: "high",
            }).pipe(Effect.provide(picked.reached)),
          );

          return Result.isSuccess(written);
        }),
      );

      assert.deepEqual(
        {
          listed: EVERY_MODEL.filter((id) => ids.includes(id)).toSorted(),
          taken: taken.toSorted(),
        },
        { listed: row.models.toSorted(), taken: row.models.toSorted() },
      );
    }),
  );

  it.effect.each([
    {
      name: "Claude Code's to GPT, moved onto Codex",
      model: CLAUDE,
      to: GPT,
      kept: { runtime: CONVERSATION_RUNTIME.CODEX, model: GPT, waits: false },
    },
    {
      name: "Codex's to Claude, moved onto Claude Code",
      model: GPT,
      to: CLAUDE,
      kept: { runtime: CONVERSATION_RUNTIME.CLAUDE_CODE, model: CLAUDE, waits: false },
    },
    {
      name: "Claude Code's to Cursor, moved onto Cursor",
      model: CLAUDE,
      to: CURSOR,
      kept: { runtime: CONVERSATION_RUNTIME.CURSOR, model: CURSOR, waits: false },
    },
    {
      name: "Claude Code's to Gemini, moved onto Gemini",
      model: CLAUDE,
      to: GEMINI,
      kept: { runtime: CONVERSATION_RUNTIME.GEMINI, model: GEMINI, waits: false },
    },
    {
      name: "Gemini's to GPT, moved onto Codex",
      model: GEMINI,
      to: GPT,
      kept: { runtime: CONVERSATION_RUNTIME.CODEX, model: GPT, waits: false },
    },
    {
      name: "Claude Code's to GPT while a turn runs, kept whole until it ends",
      model: CLAUDE,
      to: GPT,
      turnRunning: true,
      kept: { runtime: CONVERSATION_RUNTIME.CLAUDE_CODE, model: CLAUDE, waits: true },
    },
  ])("an agent's model and harness agree after a pick of $name", (row) =>
    Effect.gen(function* () {
      const { userId, agent } = yield* accountWith({
        keys: EVERY_KEY,
        model: row.model,
      });

      const { reached } = yield* harnessesOf(userId);

      if ("turnRunning" in row) {
        yield* Effect.flatMap(Database, (db) =>
          db.insert(turns).values({
            userId,
            conversationId: agent.conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.RUNNING,
          }),
        );
      }

      yield* agentChoiceWritten(yield* memberDb(userId), agent, {
        model: row.to,
        effort: "high",
      }).pipe(Effect.provide(reached));

      const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

      assert.deepEqual(
        {
          runtime: routing.runtime,
          model: (yield* agentNow(agent)).model,
          waits: routing.pendingSwitch !== null,
        },
        row.kept,
      );
    }),
  );

  const SELF_NAMED = [
    { name: "a coding agent leaving agentId out", manager: false, named: false },
    { name: "a coding agent naming its own agentId", manager: false, named: true },
    { name: "a Manager leaving agentId out", manager: true, named: false },
    { name: "a Manager naming its own agentId", manager: true, named: true },
  ];

  const selfAtWork = (row: (typeof SELF_NAMED)[number]) =>
    Effect.gen(function* () {
      const { userId, agent } = yield* accountWith({
        keys: EVERY_KEY,
        model: CLAUDE,
        manager: row.manager,
      });

      const harnesses = yield* harnessesOf(userId);
      const post = yield* eventsRoute(harnesses.sessions);
      const sent = yield* writtenLine(agent, PROMPT);
      const opened = yield* harnesses.claude.open(sent);
      assert.ok("sessionId" in opened, JSON.stringify(opened));
      yield* harnesses.claude.deliverTurn(opened.sessionId, agent.conversationId);
      const [command] = harnesses.api.commands;
      assert.ok(command !== undefined);
      const launch = yield* sandboxLaunch(userId, command);

      const started = numbered(launch.firstSequence, [
        { type: RUNNER_EVENT.ACCEPTED, uuid: sent.lineId },
        { type: "system", subtype: "init", ...CLAUDE_TOP },
      ]);

      harnesses.sequence.next = launch.firstSequence + started.length;
      assert.equal(yield* post(launch, started), 200);

      const kept = keptAfterResponse();
      const agentSessions = yield* routedSessions(userId).pipe(Effect.provide(harnesses.reached));
      const writer = storeWriter({ tools: CODER_TOOL_SET });

      const updatesItself = (changes: WireRecord) =>
        runUpdateAgent(
          {
            caller: { kind: AGENT_CALLER.AGENT, agent },
            agentSessions,
            agentSessionsAs: () => agentSessions,
            writer,
            clientKey: randomUUID(),
          },
          { ...(row.named ? { agentId: agent.id } : undefined), ...changes },
        ).pipe(
          Effect.provide(
            Layer.mergeAll(
              harnesses.reached,
              kept.layer,
              modelCatalogOf(SELF_OFFERED),
              NO_GITHUB,
              Layer.succeed(HostedEnvironment, RIG_ENVIRONMENT),
              Layer.succeed(SlackBot, slackBotOver(undefined)),
            ),
          ),
          Effect.tap(() => Effect.repeat(kept.run, { times: 3 })),
        );

      const linesSince = Effect.map(
        runnerLinesPast(userId, agent.id, { launch: launch.firstSequence, after: 0, limit: 50 }),
        (lines) => lines.map((line) => valueFromJsonText(line.text)).filter(isRecord),
      );

      const latest = Effect.map(latestTurnsOfReached([agent.conversationId]), (read) =>
        read.get(agent.conversationId),
      );

      const turnEnds = post(
        launch,
        numbered(launch.firstSequence + started.length, [
          { type: "result", subtype: "success", is_error: false, ...CLAUDE_TOP },
          { type: RUNNER_EVENT.END, reason: RUNNER_END.TURN_ENDED },
        ]),
      );

      const steered = Effect.flatMap(agentNow(agent), (now) =>
        steerAgentWritten(agentSessions, writer, userId, now, {
          text: NEXT,
          clientKey: randomUUID(),
          sender: { kind: MESSAGE_SENDER.MEMBER, userId },
        }),
      ).pipe(Effect.provide(harnesses.reached));

      return { userId, agent, harnesses, updatesItself, linesSince, latest, turnEnds, steered };
    });

  it.effect.each(SELF_NAMED)(
    "$name moves itself mid-turn to another effort of its provider, its runner told and its turn left running",
    (row) =>
      Effect.gen(function* () {
        const self = yield* selfAtWork(row);
        const before = yield* self.linesSince;

        const answer = yield* self.updatesItself({ model: CLAUDE, effort: "low" });

        const told = (yield* self.linesSince).slice(before.length);
        const now = yield* agentNow(self.agent);
        const turn = yield* self.latest;

        assert.deepEqual(
          {
            status: answer.status,
            note: answer.note,
            chosen: [now.model, now.effort],
            told: told.map(({ type, effort }) => ({ type, effort })),
            turn: [turn?.status, turn?.settledAt],
            launches: self.harnesses.api.commands.length,
          },
          {
            status: ACTION_RESULT_STATUS.ACCEPTED,
            note: undefined,
            chosen: [CLAUDE, "low"],
            told: [{ type: INPUT_LINE.MODEL, effort: "low" }],
            turn: [TURN_STATUS.RUNNING, null],
            launches: 1,
          },
        );
      }),
  );

  it.effect.each(SELF_NAMED)(
    "$name moves itself mid-turn to another provider's model, told it starts next turn, its turn left to end on the old harness and the next opened on the new",
    (row) =>
      Effect.gen(function* () {
        const self = yield* selfAtWork(row);
        const { userId, agent } = self;
        const before = yield* self.linesSince;

        const answer = yield* self.updatesItself({ model: GPT, effort: "high", title: "Emails" });

        const answered = isRecord(answer.agent) ? answer.agent : {};
        const waiting = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));
        const during = yield* self.latest;

        assert.deepEqual(
          {
            answered: [answered.title, answered.model],
            nextTurn: String(answer.note).includes("next turn"),
            standing: [(yield* agentNow(agent)).model, waiting.runtime],
            waits: waiting.pendingSwitch !== null,
            told: (yield* self.linesSince).slice(before.length),
            turn: [during?.status, during?.settledAt],
          },
          {
            answered: ["Emails", GPT],
            nextTurn: true,
            standing: [CLAUDE, CONVERSATION_RUNTIME.CLAUDE_CODE],
            waits: true,
            told: [],
            turn: [TURN_STATUS.RUNNING, null],
          },
        );

        assert.equal(yield* self.turnEnds, 200);
        const ended = yield* self.latest;
        assert.equal(ended?.status, TURN_STATUS.SETTLED);
        assert.equal((yield* self.steered).outcome, STEER_OUTCOME.SENT);
        const moved = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

        assert.deepEqual(
          [(yield* agentNow(agent)).model, moved.runtime, moved.pendingSwitch],
          [GPT, CONVERSATION_RUNTIME.CODEX, null],
        );
      }),
  );

  it.effect.each([
    { name: "resumes its prompt", queued: false, followUp: false, texts: [PROMPT] },
    {
      name: "resumes its prompt and hands over the queued message",
      queued: true,
      followUp: false,
      texts: [PROMPT, NEXT],
    },
    {
      name: "resumes its prompt and takes a message sent before the switch lands",
      queued: false,
      followUp: true,
      texts: [PROMPT, NEXT],
    },
  ])("a switch while a turn waits out a usage limit applies at once and $name", (row) =>
    Effect.gen(function* () {
      const { userId, agent } = yield* accountWith({
        keys: [PROVIDER_KEY_PROVIDER.OPENAI],
        model: CLAUDE,
      });

      yield* claudePlan(userId, agent.organizationId);
      const harnesses = yield* harnessesOf(userId);
      const post = yield* eventsRoute(harnesses.sessions);
      const sent = yield* writtenLine(agent, PROMPT);
      const opened = yield* harnesses.claude.open(sent);
      assert.ok("sessionId" in opened, JSON.stringify(opened));
      yield* harnesses.claude.deliverTurn(opened.sessionId, agent.conversationId);
      const [limitedOn] = harnesses.api.commands;
      assert.ok(limitedOn !== undefined);
      const first = yield* sandboxLaunch(userId, limitedOn);
      const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.hours(1));
      const limited = numbered(first.firstSequence, claudeLimited(sent.lineId, resetsAt));
      harnesses.sequence.next = first.firstSequence + limited.length;
      assert.equal(yield* post(first, limited), 200);

      const latest = Effect.map(latestTurnsOfReached([agent.conversationId]), (read) =>
        read.get(agent.conversationId),
      );

      const paused = yield* latest;
      assert.deepEqual(
        [paused?.status, paused?.waitsUntil?.getTime()],
        [TURN_STATUS.PAUSED, resetsAt],
      );

      const next = {
        text: NEXT,
        clientKey: randomUUID(),
        sender: { kind: MESSAGE_SENDER.MEMBER, userId },
      } as const;

      if (row.queued) {
        yield* queueSentLine(agent.id, userId, {
          id: randomUUID(),
          sendKey: next.clientKey,
          text: next.text,
          line: { sender: next.sender },
        });
      }

      const kept = keptAfterResponse();

      yield* agentChoiceWritten(yield* memberDb(userId), agent, {
        model: GPT,
        effort: "high",
      }).pipe(Effect.provide(Layer.merge(harnesses.reached, kept.layer)));

      if (row.followUp) {
        const written = yield* Effect.flatMap(routedSessions(userId), (sessions) =>
          steerAgentWritten(sessions, storeWriter({ tools: CODER_TOOL_SET }), userId, agent, next),
        ).pipe(Effect.provide(harnesses.reached));

        assert.equal(written.outcome, STEER_OUTCOME.SENT);
      }

      yield* Effect.repeat(kept.run, { times: 3 });

      const [, resumedOn, ...further] = harnesses.api.commands;
      assert.ok(resumedOn !== undefined);
      assert.equal(further.length, 0);
      const second = yield* sandboxLaunch(userId, resumedOn);

      const handed = (yield* runnerLinesPast(userId, agent.id, {
        launch: second.firstSequence,
        after: 0,
        limit: 50,
      })).map((line) => line.text);

      const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

      const finished = numbered(
        second.firstSequence,
        codexFinished(
          row.texts.length === 1 ? [sent.lineId] : [sent.lineId, sentLineId(next.clientKey)],
        ),
      );

      assert.equal(yield* post(second, finished), 200);
      const ended = yield* latest;

      assert.deepEqual(
        {
          texts: second.texts,
          replays: handed.filter((line) => line.includes("The developer switched you from")).length,
          runtime: routing.runtime,
          pending: routing.pendingSwitch,
          queued: (yield* agentQueueNow(agent.id)).messages.length,
          sameTurn: ended?.id === paused?.id,
          status: ended?.status,
        },
        {
          texts: row.texts,
          replays: 1,
          runtime: CONVERSATION_RUNTIME.CODEX,
          pending: null,
          queued: 0,
          sameTurn: true,
          status: TURN_STATUS.SETTLED,
        },
      );
    }),
  );

  it.effect.each([
    { name: "whose turn waits out the limit", idle: false },
    { name: "idle between turns", idle: true },
  ])(
    "a capped agent $name refuses an agent's message but keeps starter notices in one waiting turn until a switch",
    (row) =>
      Effect.gen(function* () {
        const { userId, agent } = yield* accountWith({
          keys: [PROVIDER_KEY_PROVIDER.OPENAI],
          model: CLAUDE,
        });

        yield* claudePlan(userId, agent.organizationId);
        const harnesses = yield* harnessesOf(userId);
        const post = yield* eventsRoute(harnesses.sessions);
        const sent = yield* writtenLine(agent, PROMPT);
        const opened = yield* harnesses.claude.open(sent);
        assert.ok("sessionId" in opened, JSON.stringify(opened));
        yield* harnesses.claude.deliverTurn(opened.sessionId, agent.conversationId);
        const [limitedOn] = harnesses.api.commands;
        assert.ok(limitedOn !== undefined);
        const first = yield* sandboxLaunch(userId, limitedOn);
        const resetsAt = (yield* Clock.currentTimeMillis) + Duration.toMillis(Duration.hours(1));
        const limited = numbered(first.firstSequence, claudeLimited(sent.lineId, resetsAt));
        harnesses.sequence.next = first.firstSequence + limited.length;
        assert.equal(yield* post(first, limited), 200);

        if (row.idle) {
          yield* Effect.flatMap(Database, (db) =>
            db
              .update(turns)
              .set({ status: TURN_STATUS.SETTLED, waitsUntil: null, settledAt: new Date(0) })
              .where(eq(turns.conversationId, agent.conversationId)),
          );
        }

        const messaged = (text: string, waitsOutLimit?: true) =>
          Effect.flatMap(routedSessions(userId), (sessions) =>
            steerAgentWritten(sessions, storeWriter({ tools: CODER_TOOL_SET }), userId, agent, {
              text,
              clientKey: randomUUID(),
              sender: {
                kind: MESSAGE_SENDER.AGENT,
                agentId: agent.id,
                name: "Worker",
                model: CLAUDE,
              },
              waitsOutLimit,
            }),
          ).pipe(Effect.provide(harnesses.reached));

        const refused = yield* Effect.flip(messaged("Which model are you on?"));
        assert.equal(refused.error, HOSTED_API_ERROR.AGENT_PLAN_LIMIT_REACHED);

        const deliver = harnesses.claude.deliverTurn(opened.sessionId, agent.conversationId);
        const heldInQueue = "The first worker is paused.";
        const sentStraight = "The second worker is paused.";
        const notices = [heldInQueue, sentStraight];

        yield* Effect.flatMap(Database, (db) =>
          db.insert(agentBootTable).values({
            agentId: agent.id,
            phase: BOOT_PHASE.HANDING_OFF,
            phaseAt: new Date(0),
            deadlineAt: new Date(resetsAt),
          }),
        );

        assert.equal((yield* messaged(heldInQueue, true)).outcome, STEER_OUTCOME.QUEUED);
        const queued = Option.getOrThrow(yield* claimQueueHead(agent.id));

        assert.equal(
          yield* sendClaimed(routedSessions, agent, queued).pipe(Effect.provide(harnesses.reached)),
          true,
        );
        yield* deliver;

        assert.equal((yield* messaged(sentStraight, true)).outcome, STEER_OUTCOME.SENT);
        yield* deliver;

        const unfinished = yield* Effect.flatMap(Database, (db) =>
          db
            .select({ status: turns.status, waitsUntil: turns.waitsUntil })
            .from(turns)
            .where(and(eq(turns.conversationId, agent.conversationId), isNull(turns.settledAt))),
        );

        assert.deepEqual(unfinished, [
          { status: TURN_STATUS.PAUSED, waitsUntil: new Date(resetsAt) },
        ]);
        assert.equal(harnesses.api.commands.length, 1, "a capped agent is not launched again");

        const kept = keptAfterResponse();

        yield* agentChoiceWritten(yield* memberDb(userId), agent, {
          model: GPT,
          effort: "high",
        }).pipe(Effect.provide(Layer.merge(harnesses.reached, kept.layer)));
        yield* Effect.repeat(kept.run, { times: 3 });
        yield* harnesses.codex.deliverTurn(opened.sessionId, agent.conversationId);

        const resumedOn = harnesses.api.commands.at(-1);
        assert.ok(resumedOn !== undefined && resumedOn !== limitedOn);
        const second = yield* sandboxLaunch(userId, resumedOn);

        const handed = (yield* runnerLinesPast(userId, agent.id, {
          launch: second.firstSequence,
          after: 0,
          limit: 50,
        }))
          .map((line) => line.text)
          .join("\n");

        for (const text of notices) {
          assert.ok(second.texts.join("\n").includes(text) || handed.includes(text), text);
        }
      }),
  );

  it.effect(
    "a switch, while a turn waits out a usage limit, to a ChatGPT plan at its own limit waits for that plan's reset with the next message, no payer left from the old harness, and goes on in Codex then",
    () =>
      Effect.gen(function* () {
        const { userId, agent } = yield* accountWith({ keys: [], model: CLAUDE });
        yield* claudePlan(userId, agent.organizationId);
        const now = yield* Clock.currentTimeMillis;
        const resetsAt = now + Duration.toMillis(Duration.hours(3));
        const spentUntil = now + Duration.toMillis(Duration.hours(2));

        const { sealed, hint } = sealCodexDeviceCredentials(rigKeyRing(), userId, {
          accessToken: "access-fixture",
          refreshToken: "refresh-fixture",
          idToken: "id-token-fixture",
          accountId: "chatgpt-subject",
          chatgptAccountId: "chatgpt-workspace",
          accessExpiresAt: new Date(resetsAt),
        });

        const spent = yield* saveProviderKey({
          userId,
          workspaceId: agent.organizationId,
          provider: PROVIDER_KEY_PROVIDER.OPENAI,
          kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
          sealed,
          hint,
          fastAccess: null,
          now: new Date(now),
          accessExpiresAt: new Date(resetsAt),
        });

        yield* Effect.flatMap(Database, (db) =>
          db
            .update(accountProviderKey)
            .set({
              status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
              limitResetsAt: new Date(spentUntil),
              usageHeardAt: new Date(now),
            })
            .where(eq(accountProviderKey.id, spent)),
        );

        const harnesses = yield* harnessesOf(userId);
        const post = yield* eventsRoute(harnesses.sessions);
        const sent = yield* writtenLine(agent, PROMPT);
        const opened = yield* harnesses.claude.open(sent);
        assert.ok("sessionId" in opened, JSON.stringify(opened));
        yield* harnesses.claude.deliverTurn(opened.sessionId, agent.conversationId);
        const [first] = yield* harnesses.launches;
        assert.ok(first !== undefined);
        const limited = numbered(first.firstSequence, claudeLimited(sent.lineId, resetsAt));
        harnesses.sequence.next = first.firstSequence + limited.length;
        assert.equal(yield* post(first, limited), 200);

        const latest = Effect.map(latestTurnsOfReached([agent.conversationId]), (read) =>
          read.get(agent.conversationId),
        );

        assert.equal((yield* latest)?.status, TURN_STATUS.PAUSED);

        const kept = keptAfterResponse();
        yield* agentChoiceWritten(yield* memberDb(userId), agent, {
          model: GPT,
          effort: "high",
        }).pipe(
          Effect.provide(Layer.merge(harnesses.reached, kept.layer)),
          Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
        );
        yield* Effect.repeat(kept.run, { times: 3 });

        const moved = yield* latest;

        assert.deepEqual(
          [moved?.status, moved?.waitsUntil?.getTime(), harnesses.api.commands.length],
          [TURN_STATUS.PAUSED, spentUntil, 1],
        );

        yield* TestClock.adjust(Duration.seconds(1));

        yield* Effect.flatMap(routedSessions(userId), (sessions) =>
          Effect.flatMap(agentNow(agent), (switched) =>
            steerAgentWritten(sessions, storeWriter({ tools: CODER_TOOL_SET }), userId, switched, {
              text: NEXT,
              clientKey: randomUUID(),
              sender: { kind: MESSAGE_SENDER.MEMBER, userId },
            }),
          ),
        ).pipe(Effect.provide(harnesses.reached));

        const held = yield* latest;
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

        assert.deepEqual(
          [
            held?.status,
            held?.waitsUntil?.getTime(),
            routing.runtime,
            routing.payer,
            routing.subscriptionId,
          ],
          [TURN_STATUS.PAUSED, spentUntil, CONVERSATION_RUNTIME.CODEX, null, null],
        );
        assert.equal(held?.id, moved?.id);

        yield* TestClock.adjust(Duration.hours(2));
        const due = keptAfterResponse();
        yield* WAITED_TURN_DUE_CHECK.handle(held?.id ?? "", spentUntil).pipe(
          Effect.provide(Layer.merge(harnesses.reached, due.layer)),
          Effect.provideService(HostedEnvironment, RIG_ENVIRONMENT),
        );
        yield* Effect.raceFirst(due.run, clockMoving);
        const [, resumedOn, ...later] = harnesses.api.commands;
        assert.ok(resumedOn !== undefined);
        assert.deepEqual(later, []);
        const second = yield* sandboxLaunch(userId, resumedOn);

        const handed = (yield* runnerLinesPast(userId, agent.id, {
          launch: second.firstSequence,
          after: 0,
          limit: 50,
        }))
          .map((line) => line.text)
          .join("\n");

        assert.deepEqual([handed.includes(PROMPT), handed.includes(NEXT)], [true, true]);
        assert.equal((yield* latest)?.status, TURN_STATUS.RUNNING);
      }),
  );

  it.effect(
    "a switch while a turn waits for its limit's reset before it ever started hands its message to the new harness",
    () =>
      Effect.gen(function* () {
        const { userId, agent } = yield* accountWith({ keys: EVERY_KEY, model: CLAUDE });
        const harnesses = yield* harnessesOf(userId);
        const target = { userId, conversationId: agent.conversationId };
        const sent = yield* writtenLine(agent, PROMPT);
        const opened = yield* harnesses.claude.open(sent);
        assert.ok("sessionId" in opened, JSON.stringify(opened));
        yield* harnesses.claude.deliverTurn(opened.sessionId, agent.conversationId);
        const [refused] = harnesses.api.commands;
        assert.ok(refused !== undefined);
        harnesses.api.exit(refused, 1);

        const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
        const now = yield* Clock.currentTimeMillis;
        yield* writer.holdQueuedTurns(
          target,
          new Date(now + Duration.toMillis(Duration.hours(1))),
          Duration.toMillis(Duration.hours(1)),
        );

        const published: string[] = [];

        yield* agentChoiceWritten(yield* memberDb(userId), agent, {
          model: GPT,
          effort: "high",
        }).pipe(
          Effect.provide(harnesses.reached),
          Effect.provideService(TurnQueue, {
            publish: (turn) =>
              Effect.sync(() => {
                published.push(turn.turnId);

                return TURN_SENT.SENT;
              }),
          }),
        );

        const turn = (yield* latestTurnsOfReached([agent.conversationId])).get(
          agent.conversationId,
        );

        assert.deepEqual(published, [turn?.id]);
        yield* harnesses.codex.deliverTurn(opened.sessionId, agent.conversationId);
        const resumedOn = harnesses.api.commands.at(-1);
        assert.ok(resumedOn !== undefined && resumedOn !== refused);
        const launched = yield* sandboxLaunch(userId, resumedOn);
        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

        assert.deepEqual(
          [routing.runtime, launched.texts, turn?.status, turn?.waitsUntil],
          [CONVERSATION_RUNTIME.CODEX, [PROMPT], TURN_STATUS.QUEUED, null],
        );
      }),
  );

  it.effect(
    "switches a very long conversation to Gemini and back, each launch carrying the newest steps that fit as plain text, the oldest cut, no reasoning, and no file, and Gemini's within agy's user step with the message last",
    () =>
      Effect.gen(function* () {
        const { userId, agent } = yield* accountWith({ keys: EVERY_KEY, model: CLAUDE });
        const harnesses = yield* harnessesOf(userId);
        const steps = 200;

        yield* Effect.forEach(
          Array.from({ length: steps }, (_, index) => index + 1),
          (seq) =>
            transcriptRow(agent, seq, MESSAGE_ROLE.ASSISTANT, [
              { type: "reasoning", text: `hidden thought ${seq}` },
              text(`step ${seq}: ${"a long answer ".repeat(4_300)}`),
            ]),
          { discard: true },
        );

        const turnOn = (sessions: typeof harnesses.claude, model: string, words: string) =>
          Effect.gen(function* () {
            yield* agentChoiceWritten(yield* memberDb(userId), yield* agentNow(agent), {
              model,
              effort: "high",
            }).pipe(Effect.provide(harnesses.reached));

            const clientKey = randomUUID();
            const writer = yield* storeWriter({ tools: CODER_TOOL_SET });
            const target = { userId, conversationId: agent.conversationId };

            yield* writer.writeAwaitingLine(
              target,
              { text: words, clientKey, sender: { kind: MESSAGE_SENDER.APP } },
              Effect.succeed(true),
            );

            const opened = yield* sessions.open({
              conversationId: agent.conversationId,
              message: words,
              lineId: sentLineId(clientKey),
            });

            assert.ok("sessionId" in opened, JSON.stringify(opened));
            yield* sessions.deliverTurn(opened.sessionId, agent.conversationId);
            const command = harnesses.api.commands.at(-1) ?? assert.fail("nothing launched");
            const launched = yield* sandboxLaunch(userId, command);

            const lines = yield* runnerLinesPast(userId, agent.id, {
              launch: launched.firstSequence,
              after: 0,
              limit: 50,
            });

            yield* settleRunnerLostTurns(
              writer,
              agent.conversationId,
              yield* Clock.currentTimeMillis,
              TURN_FAILURE.MODEL,
            );
            harnesses.api.exit(command, 0);

            return lines.map((line) => line.text).join("\n");
          });

        const asked = ["Carry on with the invitations.", "Now the emails."];

        const told = [
          yield* turnOn(harnesses.gemini, GEMINI, asked[0] ?? ""),
          yield* turnOn(harnesses.claude, CLAUDE, asked[1] ?? ""),
        ];

        const filed = harnesses.api.uploads.flatMap((files) =>
          [...files.keys()].filter((path) => path.endsWith(".md")),
        );

        assert.deepEqual(
          told.map((each, at) => ({
            asked: each.lastIndexOf(asked[at] ?? "-") > each.lastIndexOf(`step ${steps}:`),
            newest: each.includes(`step ${steps}:`),
            oldest: each.includes("step 1:"),
            cut: /The oldest \d+ steps are left out/u.test(each),
            reasoning: each.includes("hidden thought"),
            readable: Buffer.byteLength(each) < PG_MESSAGE_LIMIT_BYTES,
            withinAgyStep: Buffer.byteLength(each) <= AGY_USER_STEP_BYTES,
          })),
          [
            {
              asked: true,
              newest: true,
              oldest: false,
              cut: true,
              reasoning: false,
              readable: true,
              withinAgyStep: true,
            },
            {
              asked: true,
              newest: true,
              oldest: false,
              cut: true,
              reasoning: false,
              readable: true,
              withinAgyStep: false,
            },
          ],
        );
        assert.deepEqual(filed, []);
      }),
  );
});
