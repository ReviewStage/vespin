import type { Agent } from "@repo/database/models/agent-store";
import {
  PROVIDER_KEY_UNREADABLE,
  type ProviderKeyUnreadable,
} from "@repo/database/models/provider-key-seal";
import { AGENT_PAYER } from "@repo/features/agent-wire";
import type { ModelProvider } from "@repo/features/models-wire";
import { Effect, type Redacted } from "effect";
import {
  agentApiKeyOf,
  apiKeyLookupOf,
  GATEWAY_UNREACHED,
  keyEnvironmentOn,
  ownApiKeyOf,
} from "../../accounts/own-api-key.js";
import { HostedEnvironment } from "../../environment.js";
import { LaunchRefused, type RunnerCredential } from "../machine/agent-machine.js";
import type { SandboxedAgent } from "../machine/in-sandbox.js";
import { KEY_REFUSAL } from "../sessions/agent-sessions.js";
import { keyReachOf, launchPayerOf, type TurnPayer } from "./agent-runtime-choice.js";
import type { PaidLaunch } from "./runner-sessions.js";

const usableApiKey = <Key>(
  key: Key | ProviderKeyUnreadable | typeof GATEWAY_UNREACHED | undefined,
): Effect.Effect<Key, LaunchRefused> => {
  if (key === undefined) {
    return Effect.fail(
      new LaunchRefused({ reason: "no API key", keyRefusal: KEY_REFUSAL.MISSING }),
    );
  }

  if (key === PROVIDER_KEY_UNREADABLE) {
    return Effect.fail(
      new LaunchRefused({ reason: "API key unreadable", keyRefusal: KEY_REFUSAL.UNREADABLE }),
    );
  }

  if (key === GATEWAY_UNREACHED) {
    return Effect.fail(
      new LaunchRefused({
        reason: "API key's gateway unreached",
        keyRefusal: KEY_REFUSAL.GATEWAY_UNREACHED,
      }),
    );
  }

  return Effect.succeed(key);
};

export const usableAgentKey = (
  userId: string,
  agent: Pick<Agent, "deviceId" | "organizationId" | "kind" | "credentialSource"> & SandboxedAgent,
  provider: Parameters<typeof agentApiKeyOf>[2],
  keyId: string | undefined,
) =>
  Effect.gen(function* () {
    const environment = keyEnvironmentOn(agent, yield* HostedEnvironment);

    return yield* usableApiKey(
      yield* agentApiKeyOf(
        userId,
        agent.organizationId,
        provider,
        environment,
        yield* keyReachOf(userId, agent),
        keyId,
        apiKeyLookupOf(agent),
      ),
    );
  });

export const apiKeyLaunchOn = (
  userId: string,
  turn: TurnPayer,
  provider: ModelProvider,
  wire: (key: Redacted.Redacted<string>) => RunnerCredential,
  agent: Pick<Agent, "organizationId"> &
    Partial<Pick<Agent, "kind" | "credentialSource">> &
    SandboxedAgent,
) =>
  Effect.gen(function* () {
    if (turn.payer === AGENT_PAYER.MAC_SIGN_IN) {
      const onMachineLogin: PaidLaunch = { env: {}, paidBy: turn };

      return onMachineLogin;
    }

    const environment = keyEnvironmentOn(agent, yield* HostedEnvironment);

    const key = yield* usableApiKey(
      yield* ownApiKeyOf(
        userId,
        agent.organizationId,
        provider,
        environment,
        turn.subscriptionId,
        apiKeyLookupOf(agent),
      ),
    );

    const launched: PaidLaunch = { env: {}, credentials: [wire(key)], paidBy: turn };

    return launched;
  });

export const apiKeyLaunch = (
  userId: string,
  agent: Agent,
  provider: ModelProvider,
  wire: (key: Redacted.Redacted<string>) => RunnerCredential,
) =>
  Effect.flatMap(launchPayerOf(userId, agent, provider), (turn) =>
    apiKeyLaunchOn(userId, turn, provider, wire, agent),
  );
