import { CLAUDE_EXECUTABLE } from "@repo/agent-runner/pins";
import {
  type ClaudeCodeConfig,
  EFFORT,
  type Effort,
  GATEWAY_ENV,
  INPUT_LINE,
  RUNNER_ENV,
  RUNNER_GATEWAY,
  RUNNER_HARNESS,
} from "@repo/agent-runner/protocol";
import type { Agent } from "@repo/database/models/agent-store";
import { openProviderKey, PROVIDER_KEY_UNREADABLE } from "@repo/database/models/provider-key-seal";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { MODEL_PROVIDER, MODEL_SPEED } from "@repo/features/models-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { Effect, type Redacted, Result } from "effect";
import {
  type AgentApiKey,
  agentApiKeyOf,
  GATEWAY_UNREACHED,
  keyEnvironmentOn,
} from "../../accounts/own-api-key.js";
import { HostedEnvironment } from "../../environment.js";
import { providerModelOf } from "../../providers/model-catalog.js";
import { LaunchRefused, type MachineLayout } from "../machine/agent-machine.js";
import type { SandboxedAgent } from "../machine/in-sandbox.js";
import { LAUNCH_SWAP } from "../sandbox-firewall.js";
import { KEY_REFUSAL, PLAN_REFUSAL, type SessionTurn } from "../sessions/agent-sessions.js";
import { BEARER_PREFIX } from "../workspace-mcp/bearer.js";
import {
  deploymentKeyRing,
  keyReachOf,
  launchPayerOf,
  planStandsAhead,
  recordedPayer,
  subscriptionStanding,
} from "./agent-runtime-choice.js";
import type { LaunchAdapter } from "./harness-adapter.js";
import { claudeCodeCommandRoute, claudeCodeHeldAsWords } from "./harness-commands.js";
import { launchAllowedCommands, launchModeOn } from "./permission-mode.js";
import {
  type HarnessLaunch,
  type RunnerServices,
  type RunnerSessionsOptions,
  runnerSessions,
} from "./runner-sessions.js";
import type { NativeSessions } from "./runtime-sessions.js";

const ANTHROPIC_API = "api.anthropic.com";

const CLI_CREDENTIAL = {
  PLAN: { variable: RUNNER_ENV.CLAUDE_TOKEN, header: "authorization", scheme: BEARER_PREFIX },
  API_KEY: { variable: RUNNER_ENV.API_KEY, header: "x-api-key", scheme: "" },
  GATEWAY: {
    variable: GATEWAY_ENV.ANTHROPIC_AUTH_TOKEN,
    header: "authorization",
    scheme: BEARER_PREFIX,
  },
} as const;

type CliCredential = (typeof CLI_CREDENTIAL)[keyof typeof CLI_CREDENTIAL];

function launchCredential(
  sent: CliCredential,
  credential: Redacted.Redacted<string>,
  domain = ANTHROPIC_API,
): HarnessLaunch {
  return {
    env: {},
    credentials: [
      {
        variable: sent.variable,
        value: credential,
        target: { domain },
        header: sent.header,
        scheme: sent.scheme,
        slot: LAUNCH_SWAP.CLAUDE,
      },
    ],
  };
}

function gatewayLaunch(baseUrl: string, token: Redacted.Redacted<string>): HarnessLaunch {
  const launch = launchCredential(CLI_CREDENTIAL.GATEWAY, token, new URL(baseUrl).hostname);

  return {
    ...launch,
    env: { [GATEWAY_ENV.ANTHROPIC_BASE_URL]: baseUrl, [RUNNER_ENV.GATEWAY]: RUNNER_GATEWAY.HANDED },
  };
}

function apiKeyLaunch({ key, baseUrl }: AgentApiKey): HarnessLaunch {
  return baseUrl === undefined
    ? launchCredential(CLI_CREDENTIAL.API_KEY, key)
    : gatewayLaunch(baseUrl, key);
}

const ON_MACHINE_LOGIN: HarnessLaunch = { env: {} };

function effortOf(effort: string): Effort | undefined {
  return Object.values(EFFORT).find((level) => level === effort);
}

export function claudeCodeAdapter(options: RunnerSessionsOptions): LaunchAdapter {
  const { userId } = options;

  const apiKeyCredential = Effect.fnUntraced(function* (
    keyId: string | undefined,
    agent: Pick<Agent, "deviceId"> & SandboxedAgent,
  ) {
    const environment = keyEnvironmentOn(agent, yield* HostedEnvironment);

    const key = yield* agentApiKeyOf(
      userId,
      PROVIDER_KEY_PROVIDER.ANTHROPIC,
      environment,
      yield* keyReachOf(userId, agent),
      keyId,
    );

    if (key === undefined) {
      return yield* new LaunchRefused({ reason: "no API key", keyRefusal: KEY_REFUSAL.MISSING });
    }

    if (key === PROVIDER_KEY_UNREADABLE) {
      return yield* new LaunchRefused({
        reason: "API key unreadable",
        keyRefusal: KEY_REFUSAL.UNREADABLE,
      });
    }

    if (key === GATEWAY_UNREACHED) {
      return yield* new LaunchRefused({
        reason: "API key's gateway unreached",
        keyRefusal: KEY_REFUSAL.GATEWAY_UNREACHED,
      });
    }

    return apiKeyLaunch(key);
  });

  const planCredential = Effect.fnUntraced(function* (subscriptionId: string | undefined) {
    const ring = yield* deploymentKeyRing;
    const row = yield* subscriptionStanding(userId, RUNNER_HARNESS.CLAUDE_CODE, subscriptionId);

    const opened = openProviderKey(
      ring,
      {
        userId,
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      },
      row,
    );

    if (Result.isFailure(opened)) {
      return yield* new LaunchRefused({
        reason: "setup-token unreadable",
        planRefusal: PLAN_REFUSAL.UNREADABLE,
      });
    }

    return launchCredential(CLI_CREDENTIAL.PLAN, opened.success);
  });

  const config = (
    agent: Agent,
    layout: MachineLayout,
    resume: string | undefined,
    firstSequence: number,
    rewindBefore: string | undefined,
  ) =>
    Effect.gen(function* () {
      const model = providerModelOf(agent.model);

      if (model === undefined) return yield* Effect.fail(new LaunchRefused({ reason: "model" }));
      const mode = yield* launchModeOn(agent, layout, RUNNER_HARNESS.CLAUDE_CODE);

      const effort = effortOf(agent.effort);
      const { payer } = yield* recordedPayer(userId, agent.id);

      const cacheHour = payer === AGENT_PAYER.API_KEY;

      const written: ClaudeCodeConfig = {
        harness: RUNNER_HARNESS.CLAUDE_CODE,
        cwd: layout.checkoutPath,
        agentId: agent.id,
        executable: layout.claudeExecutable ?? CLAUDE_EXECUTABLE,
        model: model.modelId,
        ...(effort === undefined ? undefined : { effort }),
        ...(model.speed === MODEL_SPEED.FAST ? { fast: true } : undefined),
        ...(cacheHour ? { promptCacheHour: true } : undefined),
        append: yield* options.instructions(agent, layout),
        ...(resume === undefined ? undefined : { resume }),
        ...(rewindBefore === undefined ? undefined : { rewindBefore }),
        firstSequence,
        eventsUrl: options.eventsUrl,
        mcpUrl: options.mcpUrl,
        mcpToolTimeoutSeconds: options.mcpToolTimeoutSeconds,
        integrations: yield* options.integrations(agent),
        ...(layout.installedSkills === undefined
          ? undefined
          : { installedSkills: layout.installedSkills }),
        ...mode,
        ...(yield* launchAllowedCommands(agent, mode)),
      };

      return written;
    });

  const ahead = (agent: Agent) => {
    const effort = effortOf(agent.effort);
    const model = providerModelOf(agent.model);

    const asked = planStandsAhead(userId, agent, MODEL_PROVIDER.ANTHROPIC, (subscriptionId) =>
      subscriptionStanding(userId, RUNNER_HARNESS.CLAUDE_CODE, subscriptionId),
    );

    return Effect.as(asked, {
      lines: [
        {
          type: INPUT_LINE.MODEL,
          ...(model === undefined
            ? undefined
            : { model: model.modelId, fast: model.speed === MODEL_SPEED.FAST }),
          ...(effort === undefined ? undefined : { effort }),
        },
      ],
    });
  };

  return {
    harness: RUNNER_HARNESS.CLAUDE_CODE,
    sessionsOnDisk: true,
    launch: (agent) =>
      Effect.gen(function* () {
        const turn = yield* launchPayerOf(userId, agent, MODEL_PROVIDER.ANTHROPIC);

        if (turn.payer === AGENT_PAYER.MAC_SIGN_IN) return ON_MACHINE_LOGIN;

        return yield* turn.payer === AGENT_PAYER.API_KEY
          ? apiKeyCredential(turn.subscriptionId, agent)
          : planCredential(turn.subscriptionId);
      }),
    config,
    commandRoute: claudeCodeCommandRoute,
    heldAsWords: claudeCodeHeldAsWords,
    ahead,
  };
}

export const claudeCodeSessions = <Turn extends SessionTurn = SessionTurn>(
  options: RunnerSessionsOptions,
): Effect.Effect<NativeSessions<Turn>, never, RunnerServices> =>
  runnerSessions<Turn>(claudeCodeAdapter(options), options);
