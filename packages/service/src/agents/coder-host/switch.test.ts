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
import { setWorkspaceExperiment } from "@repo/database/models/workspace-experiment-store";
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
import { EXPERIMENT } from "@repo/settings";
import { MESSAGE_ROLE, TURN_ORIGIN, TURN_STATUS } from "@repo/wire";
import { GOAL_PART } from "@repo/wire/ui-messages";
import { Effect, Layer, Option, Redacted, Result } from "effect";
import { afterEach, vi } from "vitest";
import { HOSTED_API_ERROR, type HostedApiError } from "../../core.js";
import { HostedEnvironment } from "../../environment.js";
import { transcriptRow } from "../../testing/agents-app-support.js";
import { NO_GITHUB } from "../../testing/github-app-fake.js";
import {
  RIG_ENVIRONMENT,
  RIG_ORIGIN,
  rigKeyRing,
  sandboxLaunch,
} from "../../testing/runner-rig.js";
import { runnerSandboxApi } from "../../testing/runner-sandbox-fake.js";
import { ChoiceOffHarness, changedAgent } from "../agent-change.js";
import { agentMachinesLayer } from "../machine/agent-machines.js";
import { AgentImage } from "./agent-image.js";
import { claudeCodeSessions } from "./claude-code-sessions.js";
import { codexSessions } from "./codex-sessions.js";
import type { RunnerSessionsOptions } from "./runner-sessions.js";
import { NativeAgentSessions } from "./runtime-sessions.js";
import { agentOnItsHarness, switchedAgent } from "./switch.js";

/**
 * An agent switched mid-chat to another provider's harness and back, end to
 * end through the service: the switch (`switchedAgent`), each harness's
 * sessions, the events route, and the store are the service's own; only the
 * runner, Vercel, and the summary's model are faked. Synthetic accounts,
 * tokens, and ids throughout.
 */

/** What every case runs over: the store, and sandboxes kept in memory. */
const SUITE = Layer.merge(getTestDB(), memorySandbox().layer);

const CLAUDE = "anthropic/claude-opus-5.5";
const GPT = "openai/gpt-6.1-sol";
const CURSOR = "cursor/composer-2.5";
const GEMINI = "google/gemini-4-neon";

/** The runtime an agent started on the model given runs on. */
function runtimeOfModel(model: string) {
  if (model === GPT) return CONVERSATION_RUNTIME.CODEX;

  return model === GEMINI ? CONVERSATION_RUNTIME.GEMINI : CONVERSATION_RUNTIME.CLAUDE_CODE;
}

/** A goal set, as a turn's notice keeps it. */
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

/** An API key of the provider's saved for the account, sealed as Settings saves it. */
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

/** What an account of a case keeps and runs. */
interface AccountAsked {
  readonly keys: readonly ProviderKeyProvider[];
  readonly model: string;
  readonly switchOn: boolean;
  readonly onMac?: boolean;
  readonly permissionMode?: AgentPermissionMode;
  /** The harness its conversation runs on, where not the one its model runs on. */
  readonly runtime?: (typeof CONVERSATION_RUNTIME)[keyof typeof CONVERSATION_RUNTIME];
}

/** An account keeping an API key of each provider named, its workspace's switch on or off, and one agent on the model given, in no repository. */
const accountWith = (asked: AccountAsked) =>
  Effect.gen(function* () {
    const userId = `user-${randomUUID()}`;
    yield* Effect.flatMap(Database, (db) =>
      db.insert(user).values({ id: userId, name: "Test User", email: `${userId}@app.test` }),
    );

    for (const provider of asked.keys) yield* savedKey(userId, provider);
    const deviceId = randomUUID();

    // Note that the Mac registered no Codex, so it runs Claude Code alone.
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

    if (asked.switchOn) {
      yield* setWorkspaceExperiment({
        organizationId: agent.organizationId,
        experiment: EXPERIMENT.HARNESS_SWITCH,
        on: true,
        by: userId,
      });
    }

    return { userId, agent };
  });

/** Each harness's sessions acting for the account, over one sandbox fake, and the layer that reaches them by runtime. */
const harnessesOf = (userId: string) =>
  Effect.gen(function* () {
    const api = runnerSandboxApi();
    const sequence = { next: 1 };

    const options: RunnerSessionsOptions = {
      userId,
      eventsUrl: `${RIG_ORIGIN}/api/agents/runner/events`,
      linesUrl: `${RIG_ORIGIN}/api/agents/runner-lines`,
      mcpUrl: `${RIG_ORIGIN}/api/agents/mcp`,
      transcriptsUrl: `${RIG_ORIGIN}/api/agents/runner-transcripts`,
      picturesUrl: `${RIG_ORIGIN}/api/agents/runner-pictures`,
      tokenUrl: `${RIG_ORIGIN}/api/agents/runner-token`,
      integrations: () => Effect.succeed([]),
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
        reference: Effect.succeed("agent-image:fixture"),
        runner: Effect.succeed([]),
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

/** The agent as its row stands now. */
const agentNow = (agent: Agent) =>
  Effect.map(readAgent(agent.userId, agent.id), (read) => Option.getOrThrow(read));

afterEach(() => {
  vi.unstubAllEnvs();
});

it.layer(SUITE)("an agent switched to another provider's harness", (it) => {
  /** A refusal: what the account keeps, how its agent stands, and who asks for which model. */
  interface RefusedCase {
    readonly name: string;
    readonly asked: AccountAsked;
    readonly to: string;
    readonly byAnother?: true;
    readonly standing?: (agent: Agent) => Effect.Effect<unknown, StoreFailure, DatabaseServices>;
    readonly error: HostedApiError;
  }

  const KEYS = [PROVIDER_KEY_PROVIDER.ANTHROPIC, PROVIDER_KEY_PROVIDER.OPENAI];

  const REFUSED: readonly RefusedCase[] = [
    {
      name: "the workspace's switch off, as another provider's model always was",
      asked: { keys: KEYS, model: CLAUDE, switchOn: false },
      to: GPT,
      error: HOSTED_API_ERROR.INVALID_REQUEST,
    },
    {
      name: "a teammate asking for a Mac agent's starter",
      asked: { keys: KEYS, model: CLAUDE, switchOn: true, onMac: true },
      to: GPT,
      byAnother: true,
      error: HOSTED_API_ERROR.NOT_PERMITTED,
    },
    {
      name: "a mode the new harness does not take",
      asked: {
        keys: KEYS,
        model: CLAUDE,
        switchOn: true,
        permissionMode: AGENT_PERMISSION_MODE.ASK,
      },
      to: CURSOR,
      error: HOSTED_API_ERROR.PERMISSION_MODE_REFUSED,
    },
    {
      name: "a Mac that runs no such harness",
      asked: { keys: KEYS, model: CLAUDE, switchOn: true, onMac: true },
      to: GPT,
      error: HOSTED_API_ERROR.LOCAL_AGENT_REFUSED,
    },
    {
      name: "no payer for the new provider",
      asked: { keys: [PROVIDER_KEY_PROVIDER.ANTHROPIC], model: CLAUDE, switchOn: true },
      to: GPT,
      error: HOSTED_API_ERROR.AGENT_CREDENTIAL_MISSING,
    },
    {
      name: "a goal running",
      asked: { keys: KEYS, model: GPT, switchOn: true },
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
      const account = refusedCase.byAnother === true ? `user-${randomUUID()}` : userId;

      const switched = yield* Effect.result(
        switchedAgent(account, agent, { model: refusedCase.to, effort: "high" }).pipe(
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

  it.effect(
    "refuses a Gemini agent another provider's model as a plain pick, leaving it to the switch",
    () =>
      Effect.gen(function* () {
        const { userId, agent } = yield* accountWith({
          keys: KEYS,
          model: GEMINI,
          switchOn: true,
        });

        const changed = yield* Effect.result(
          changedAgent(userId, agent, { choice: { model: GPT, effort: "medium" } }),
        );

        const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

        assert.deepEqual(
          [
            Result.isFailure(changed) && changed.failure instanceof ChoiceOffHarness,
            routing.runtime,
            (yield* agentNow(agent)).model,
          ],
          [true, CONVERSATION_RUNTIME.GEMINI, GEMINI],
        );
      }),
  );

  it.effect.each([
    {
      name: "moves it onto that harness for its starter",
      by: "starter",
      to: CONVERSATION_RUNTIME.CODEX,
    },
    {
      name: "leaves it for an account that may not write to it",
      by: "another",
      to: CONVERSATION_RUNTIME.GEMINI,
    },
    {
      name: "leaves it, queuing no switch, while a turn is under way",
      by: "starter",
      to: CONVERSATION_RUNTIME.GEMINI,
      turnOpen: true,
    },
  ] as const)("an agent whose model runs off its conversation's harness: $name", (row) =>
    Effect.gen(function* () {
      const { userId, agent } = yield* accountWith({
        keys: KEYS,
        model: GPT,
        switchOn: true,
        runtime: CONVERSATION_RUNTIME.GEMINI,
      });

      const { reached } = yield* harnessesOf(userId);

      if ("turnOpen" in row) {
        yield* Effect.flatMap(Database, (db) =>
          db.insert(turns).values({
            userId,
            conversationId: agent.conversationId,
            origin: TURN_ORIGIN.TYPED,
            status: TURN_STATUS.RUNNING,
          }),
        );
      }

      const account = row.by === "starter" ? userId : `user-${randomUUID()}`;
      yield* agentOnItsHarness(account, agent).pipe(Effect.provide(reached));
      const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

      assert.deepEqual(
        [routing.runtime, routing.pendingSwitch, (yield* agentNow(agent)).model],
        [row.to, null, GPT],
      );
    }),
  );

  it.effect("rolls a switch back where the agent was given another model since it was read", () =>
    Effect.gen(function* () {
      const { userId, agent } = yield* accountWith({
        keys: KEYS,
        model: GPT,
        switchOn: true,
        runtime: CONVERSATION_RUNTIME.GEMINI,
      });

      const { reached } = yield* harnessesOf(userId);

      const switched = yield* Effect.result(
        switchedAgent(userId, agent, { model: GPT, effort: "high" }, { model: GEMINI }).pipe(
          Effect.provide(reached),
        ),
      );

      const routing = Option.getOrThrow(yield* readAgentRouting(userId, agent.id));

      assert.deepEqual(
        [Result.isFailure(switched), routing.runtime],
        [true, CONVERSATION_RUNTIME.GEMINI],
      );
    }),
  );
});
