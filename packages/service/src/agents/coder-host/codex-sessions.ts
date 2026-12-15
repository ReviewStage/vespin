import {
  CODEX_EFFORT,
  type CodexConfig,
  type CodexEffort,
  GATEWAY_ENV,
  INPUT_LINE,
  type InputLine,
  RUNNER_ENV,
  RUNNER_GATEWAY,
  RUNNER_HARNESS,
} from "@repo/agent-runner/protocol";
import type { Agent } from "@repo/database/models/agent-store";
import { PROVIDER_KEY_UNREADABLE } from "@repo/database/models/provider-key-seal";
import { readWorkspacePersistentReasoning } from "@repo/database/models/workspace-preference-store";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { MODEL_PROVIDER, MODEL_SPEED } from "@repo/features/models-wire";
import { PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { Duration, Effect, type Redacted } from "effect";
import { CHATGPT_ACCESS, refreshChatGptAccess } from "../../accounts/chatgpt-credentials.js";
import {
  type AgentApiKey,
  agentApiKeyOf,
  GATEWAY_UNREACHED,
  keyEnvironmentOn,
} from "../../accounts/own-api-key.js";
import { HostedEnvironment } from "../../environment.js";
import { providerModelOf } from "../../providers/model-catalog.js";
import { SUPPORTED_MODELS } from "../../providers/supported-models.js";
import {
  LaunchRefused,
  type MachineLayout,
  type RunnerCredential,
} from "../machine/agent-machine.js";
import { runsInSandbox, type SandboxedAgent } from "../machine/in-sandbox.js";
import {
  KEY_REFUSAL,
  PLAN_REFUSAL,
  type PlanRefusal,
  type SessionTurn,
} from "../sessions/agent-sessions.js";
import {
  deploymentKeyRing,
  hostMeets,
  keyReachOf,
  launchPayerOf,
  planStandsAhead,
  subscriptionStanding,
} from "./agent-runtime-choice.js";
import type { LaunchAdapter } from "./harness-adapter.js";
import { codexCommandRoute } from "./harness-commands.js";
import { launchModeOn } from "./permission-mode.js";
import {
  type HarnessLaunch,
  type RunnerServices,
  type RunnerSessionsOptions,
  runnerSessions,
} from "./runner-sessions.js";
import type { NativeSessions } from "./runtime-sessions.js";

const CODEX_HOME_ENV = "CODEX_HOME";

export const CODEX_TOKEN_MARGIN = Duration.minutes(45);

function apiKeyCredential(key: Redacted.Redacted<string>): RunnerCredential {
  return { variable: RUNNER_ENV.OPENAI_API_KEY, value: key };
}

const REFUSAL_OF_ACCESS = {
  [CHATGPT_ACCESS.NONE]: PLAN_REFUSAL.NONE,
  [CHATGPT_ACCESS.SIGNED_OUT]: PLAN_REFUSAL.SIGNED_OUT,
  [CHATGPT_ACCESS.UNREADABLE]: PLAN_REFUSAL.UNREADABLE,
  [CHATGPT_ACCESS.UNREACHABLE]: PLAN_REFUSAL.UNREACHABLE,
  [CHATGPT_ACCESS.LIMIT_REACHED]: PLAN_REFUSAL.LIMIT_REACHED,
  [CHATGPT_ACCESS.INELIGIBLE]: PLAN_REFUSAL.INELIGIBLE,
} as const satisfies Record<string, PlanRefusal>;

const MAX_EFFORT_HOST_FLOOR = "0.26.0";

const PERSISTENT_EFFORT_HOST_FLOOR = "0.26.0";

function effortOf(effort: string): CodexEffort | undefined {
  return Object.values(CODEX_EFFORT).find((level) => level === effort);
}

function persistentFallbackOf(agent: Agent): CodexEffort | undefined {
  const model = SUPPORTED_MODELS.find((each) => each.id === agent.model);

  return model?.defaultEffort === undefined ? undefined : effortOf(model.defaultEffort);
}

const persistentOn = (userId: string, agent: Agent) =>
  Effect.gen(function* () {
    if (!(yield* readWorkspacePersistentReasoning(agent.organizationId))) {
      return persistentFallbackOf(agent);
    }

    if (runsInSandbox(agent)) return CODEX_EFFORT.PERSISTENT;

    const meets = yield* hostMeets(userId, agent.deviceId, PERSISTENT_EFFORT_HOST_FLOOR);

    return meets ? CODEX_EFFORT.PERSISTENT : persistentFallbackOf(agent);
  });

const effortOn = (userId: string, agent: Agent) => {
  const effort = effortOf(agent.effort);

  if (effort === CODEX_EFFORT.PERSISTENT) return persistentOn(userId, agent);

  if (runsInSandbox(agent)) return Effect.succeed(effort);

  if (effort !== CODEX_EFFORT.MAX) return Effect.succeed(effort);

  return Effect.map(hostMeets(userId, agent.deviceId, MAX_EFFORT_HOST_FLOOR), (meets) =>
    meets ? CODEX_EFFORT.MAX : CODEX_EFFORT.XHIGH,
  );
};

type SpeedKeys = { readonly fast: boolean; readonly ultrafast?: true };

function speedKeysOf(agent: Agent): SpeedKeys {
  const speed = providerModelOf(agent.model)?.speed;

  if (speed === MODEL_SPEED.ULTRAFAST) return { fast: true, ultrafast: true };

  return { fast: speed === MODEL_SPEED.FAST };
}

function codexModelOf(agent: Agent): string | undefined {
  const model = providerModelOf(agent.model);

  return model?.provider === MODEL_PROVIDER.OPENAI ? model.modelId : undefined;
}

function homeOf(layout: Pick<MachineLayout, "codexHome">): Readonly<Record<string, string>> {
  return layout.codexHome === undefined ? {} : { [CODEX_HOME_ENV]: layout.codexHome };
}

function apiKeyLaunch(
  { key, baseUrl }: AgentApiKey,
  layout: Pick<MachineLayout, "codexHome">,
): HarnessLaunch {
  if (baseUrl === undefined) return { env: homeOf(layout), credentials: [apiKeyCredential(key)] };

  return {
    env: {
      ...homeOf(layout),
      [GATEWAY_ENV.OPENAI_BASE_URL]: baseUrl,
      [RUNNER_ENV.GATEWAY]: RUNNER_GATEWAY.HANDED,
    },
    credentials: [apiKeyCredential(key)],
  };
}

export function codexAdapter(options: RunnerSessionsOptions): LaunchAdapter {
  const { userId, tokenUrl } = options;

  const standingPlan = Effect.fnUntraced(function* (subscriptionId: string | undefined) {
    const ring = yield* deploymentKeyRing;
    yield* subscriptionStanding(userId, RUNNER_HARNESS.CODEX, subscriptionId);
    const access = yield* refreshChatGptAccess(userId, ring, CODEX_TOKEN_MARGIN, subscriptionId);

    if (access.outcome !== CHATGPT_ACCESS.READY) {
      return yield* new LaunchRefused({
        reason: `ChatGPT sign-in ${access.outcome}`,
        planRefusal: REFUSAL_OF_ACCESS[access.outcome],
        ...(access.outcome === CHATGPT_ACCESS.LIMIT_REACHED
          ? { planResetsAt: access.limitResetsAt }
          : undefined),
      });
    }

    return access.plan;
  });

  const apiKeyEnv = (
    keyId: string | undefined,
    layout: Pick<MachineLayout, "codexHome">,
    agent: Pick<Agent, "deviceId"> & SandboxedAgent,
  ) =>
    Effect.gen(function* () {
      const environment = keyEnvironmentOn(agent, yield* HostedEnvironment);

      const key = yield* agentApiKeyOf(
        userId,
        PROVIDER_KEY_PROVIDER.OPENAI,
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

      return apiKeyLaunch(key, layout);
    });

  const planEnv = (subscriptionId: string | undefined, layout: Pick<MachineLayout, "codexHome">) =>
    Effect.as(standingPlan(subscriptionId), { env: homeOf(layout) } satisfies HarnessLaunch);

  const launch = (agent: Agent, layout: MachineLayout) =>
    Effect.gen(function* () {
      const turn = yield* launchPayerOf(userId, agent, MODEL_PROVIDER.OPENAI);

      if (turn.payer === AGENT_PAYER.MAC_SIGN_IN) {
        const onMachineLogin: HarnessLaunch = { env: homeOf(layout) };

        return onMachineLogin;
      }

      return yield* turn.payer === AGENT_PAYER.API_KEY
        ? apiKeyEnv(turn.subscriptionId, layout, agent)
        : planEnv(turn.subscriptionId, layout);
    });

  const config = (
    agent: Agent,
    layout: MachineLayout,
    resume: string | undefined,
    firstSequence: number,
    rewindBefore: string | undefined,
  ) =>
    Effect.gen(function* () {
      const model = codexModelOf(agent);

      if (model === undefined) return yield* new LaunchRefused({ reason: "model" });

      if (layout.codexExecutable === undefined) {
        return yield* new LaunchRefused({ reason: "no codex" });
      }

      const mode = yield* launchModeOn(agent, layout, RUNNER_HARNESS.CODEX);

      const effort = yield* effortOn(userId, agent);
      const speed = speedKeysOf(agent);

      const written: CodexConfig = {
        harness: RUNNER_HARNESS.CODEX,
        cwd: layout.checkoutPath,
        agentId: agent.id,
        executable: layout.codexExecutable,
        model,
        ...(effort === undefined ? undefined : { effort }),
        ...(speed.fast ? speed : undefined),
        developerInstructions: yield* options.instructions(agent, layout),
        ...(resume === undefined ? undefined : { threadId: resume }),
        ...(rewindBefore === undefined ? undefined : { rewindBefore }),
        firstSequence,
        eventsUrl: options.eventsUrl,
        mcpUrl: options.mcpUrl,
        mcpToolTimeoutSeconds: options.mcpToolTimeoutSeconds,
        integrations: yield* options.integrations(agent),
        tokenUrl,
        ...(layout.installedSkills === undefined
          ? undefined
          : { installedSkills: layout.installedSkills }),
        ...mode,
      };

      return written;
    });

  const ahead = (agent: Agent) =>
    Effect.gen(function* () {
      const model = codexModelOf(agent);
      const effort = yield* effortOn(userId, agent);

      const choice: InputLine = {
        type: INPUT_LINE.MODEL,
        ...(model === undefined ? undefined : { model, ...speedKeysOf(agent) }),
        ...(effort === undefined ? undefined : { effort }),
      };

      yield* planStandsAhead(userId, agent, MODEL_PROVIDER.OPENAI, standingPlan);

      return { lines: [choice] };
    });

  return {
    harness: RUNNER_HARNESS.CODEX,
    sessionsOnDisk: true,
    launch,
    config,
    ahead,
    commandRoute: codexCommandRoute,
  };
}

export const codexSessions = <Turn extends SessionTurn = SessionTurn>(
  options: RunnerSessionsOptions,
): Effect.Effect<NativeSessions<Turn>, never, RunnerServices> =>
  runnerSessions<Turn>(codexAdapter(options), options);
