import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database, type DatabaseServices, type StoreFailure } from "@repo/database/core/query";
import {
  type Agent,
  createAgent,
  readAgent,
  readAgentRouting,
} from "@repo/database/models/agent-store";
import { registerDevice } from "@repo/database/models/device-store";
import { sealProviderKey } from "@repo/database/models/provider-key-seal";
import { saveProviderKey } from "@repo/database/models/provider-key-store";
import { user } from "@repo/database/schemas/auth";
import { turns } from "@repo/database/schemas/storage";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { DEVICE_LAYOUT, getTestDB, startTask } from "@repo/database/testing";
import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  type ProviderKeyProvider,
} from "@repo/features/provider-key-wire";
import { memorySandbox } from "@repo/sandbox/testing";
import { MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { GOAL_PART } from "@repo/wire/ui-messages";
import { Effect, Layer, Option, Redacted, Result } from "effect";
import { afterEach, vi } from "vitest";
import { HOSTED_API_ERROR, type HostedApiError } from "../../core.js";
import { HostedEnvironment } from "../../environment.js";
import { fixtureAgentImage } from "../../testing/agent-image-fake.js";
import { text, transcriptRow } from "../../testing/agents-app-support.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import {
  RIG_ENVIRONMENT,
  RIG_ORIGIN,
  rigKeyRing,
  sandboxLaunch,
} from "../../testing/runner-rig.js";
import { runnerSandboxApi } from "../../testing/runner-sandbox-fake.js";
import { agentChoiceWritten } from "../agent-change.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import { AgentImage } from "./agent-image.js";
import { claudeCodeSessions } from "./claude-code-sessions.js";
import { codexSessions } from "./codex-sessions.js";
import { switchReplayOf } from "./replay.js";
import type { RunnerSessionsOptions } from "./runner-sessions.js";
import { NativeAgentSessions } from "./runtime-sessions.js";
import { switchedAgent } from "./switch.js";

const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const CLAUDE = "anthropic/claude-opus-5.5";
const GPT = "openai/gpt-6.1-sol";
const CURSOR = "cursor/composer-2.5";
const GEMINI = "google/gemini-4-neon";

const PG_MESSAGE_LIMIT_BYTES = 16 * 1024 * 1024;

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

const savedKey = (userId: string, provider: ProviderKeyProvider) => {
  const owner = { userId, provider, kind: PROVIDER_KEY_KIND.API_KEY };

  return saveProviderKey(
    userId,
    provider,
    owner.kind,
    sealProviderKey(rigKeyRing(), owner, Redacted.make(`sk-fixture-${randomUUID()}`)),
    "sk-…",
    null,
    new Date(0),
  );
};

interface AccountAsked {
  readonly keys: readonly ProviderKeyProvider[];
  readonly model: string;
  readonly onMac?: boolean;
  readonly permissionMode?: AgentPermissionMode;
  readonly runtime?: (typeof CONVERSATION_RUNTIME)[keyof typeof CONVERSATION_RUNTIME];
}

const accountWith = (asked: AccountAsked) =>
  Effect.gen(function* () {
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
    );

    for (const provider of asked.keys) yield* savedKey(userId, provider);
    const deviceId = randomUUID();

    if (asked.onMac === true) {
      yield* registerDevice(userId, { id: deviceId, name: "Studio", ...DEVICE_LAYOUT });
    }

    const task = yield* startTask(userId, { name: "Teammate invitations" });

    const started = yield* createAgent(userId, {
      taskId: task.id,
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
      instructions: () => Effect.succeed("You are a Vespin coding agent."),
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

    const claude = yield* claudeCodeSessions(options).pipe(Effect.provide(built));
    const codex = yield* codexSessions(options).pipe(Effect.provide(built));

    const reached = Layer.succeed(NativeAgentSessions, {
      sessions: (runtime, account) =>
        account !== userId
          ? Option.none()
          : runtime === CONVERSATION_RUNTIME.CODEX
            ? Option.some(Effect.succeed(codex))
            : runtime === CONVERSATION_RUNTIME.CLAUDE_CODE
              ? Option.some(Effect.succeed(claude))
              : Option.none(),
    });

    const launches = Effect.forEach(api.commands, (command) => sandboxLaunch(api, userId, command));

    return { api, sequence, claude, codex, reached, launches };
  });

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
    readonly error: HostedApiError;
  }

  const KEYS = [PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_PROVIDER.OPENAI];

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
      name: "a goal running",
      asked: { keys: KEYS, model: GPT },
      to: CLAUDE,
      standing: (agent) => transcriptRow(agent, 1_000, MESSAGE_ROLE.ASSISTANT, [GOAL_SET]),
      error: HOSTED_API_ERROR.AGENT_NOT_READY,
    },
  ];

  it.effect.each(REFUSED)("is refused, changing nothing, for $name", (refusedCase) =>
    Effect.gen(function* () {
      const { userId, agent } = yield* accountWith(refusedCase.asked);
      const { reached } = yield* harnessesOf(userId);
      yield* refusedCase.standing?.(agent) ?? Effect.void;

      const switched = yield* Effect.result(
        switchedAgent(userId, agent, { model: refusedCase.to, effort: "high" }).pipe(
          Effect.provide(reached),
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

      yield* agentChoiceWritten(userId, agent, { model: row.to, effort: "high" }).pipe(
        Effect.provide(reached),
      );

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

  it.effect(
    "files a long conversation's older steps where a runner line can still be read back",
    () =>
      Effect.gen(function* () {
        const { agent } = yield* accountWith({ keys: KEYS, model: CLAUDE });
        const said = "a long answer ".repeat(15_000);

        yield* Effect.forEach(
          Array.from({ length: 80 }, (_, index) => index + 1),
          (seq) => transcriptRow(agent, seq, MESSAGE_ROLE.ASSISTANT, [text(said)]),
          { discard: true },
        );

        const replay = yield* switchReplayOf(
          agent,
          { windowTokens: 200_000, instructionsTokens: 24_000, besideBytes: 0 },
          { olderSteps: 0 },
          () => "The developer switched you.",
        );

        const older = replay.older ?? assert.fail("no older steps were filed");
        const stored = Buffer.from(older.text).toString("base64").length;

        assert.ok(older.steps > 0 && stored < PG_MESSAGE_LIMIT_BYTES, `${stored} bytes stored`);
      }),
  );
});
