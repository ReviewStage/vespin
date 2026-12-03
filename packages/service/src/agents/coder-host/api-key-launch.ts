/**
 * api-key-launch.ts -- the credential a launch on an API key starts with: the account's key for the provider, declared as the harness takes it, or none on a Mac's own sign-in.
 *
 * Cursor's and Gemini's launches share it (`cursor-sessions.ts`,
 * `gemini-sessions.ts`). Every turn of a cloud agent on Cursor is paid by
 * the account's key for the provider, and so is every turn of one on
 * Gemini that the member's plan does not pay for. The launch declares that
 * key as a fixed credential (`RunnerCredential`), a placeholder in the runner's
 * environment and the key swapped in at the sandbox's firewall. Which
 * variable, host, header, and slot carry it is the harness's own (`wire`).
 * A key gone or unreadable refuses the launch, saying which, but on a
 * Preview whose admin set a stand-in key (`accounts/own-api-key.ts`), never
 * handed to a member's machine (`keyEnvironmentOn`). A local agent runs on
 * its Mac's own sign-in (`AGENT_PAYER.MAC_SIGN_IN`) first, whose launch
 * declares none, and on the account's key once that sign-in is at its limit
 * (`launchPayerOf`).
 */

import type { Agent } from "@repo/database/models/agent-store";
import { PROVIDER_KEY_UNREADABLE } from "@repo/database/models/provider-key-seal";
import { AGENT_PAYER, type AgentMachineKind } from "@repo/features/agent-wire";
import type { ModelProvider } from "@repo/features/models-wire";
import { Effect, type Redacted } from "effect";
import { keyEnvironmentOn, ownApiKeyOf } from "../../accounts/own-api-key.js";
import { HostedEnvironment } from "../../environment.js";
import { LaunchRefused, type RunnerCredential } from "../machine/agent-machine.js";
import { KEY_REFUSAL } from "../sessions/agent-sessions.js";
import { launchPayerOf, type TurnPayer } from "./agent-runtime-choice.js";
import type { HarnessLaunch } from "./runner-sessions.js";

/**
 * The account's key for the provider as a launch the key pays for starts
 * with it, for the turn's payer chosen (`launchPayerOf`) on the machine
 * given: none on a device's own sign-in; else the key that payer names,
 * declared by `wire`; a Preview's stand-in where the key is gone or
 * unreadable, but on a member's machine (`keyEnvironmentOn`); refused where
 * neither is.
 */
export const apiKeyLaunchOn = (
  userId: string,
  turn: TurnPayer,
  provider: ModelProvider,
  wire: (key: Redacted.Redacted<string>) => RunnerCredential,
  machine: AgentMachineKind | undefined,
) =>
  Effect.gen(function* () {
    if (turn.payer === AGENT_PAYER.MAC_SIGN_IN) {
      const onMachineLogin: HarnessLaunch = { env: {} };

      return onMachineLogin;
    }

    const environment = keyEnvironmentOn(machine, yield* HostedEnvironment);
    const key = yield* ownApiKeyOf(userId, provider, environment, turn.subscriptionId);

    if (key === undefined) {
      return yield* new LaunchRefused({ reason: "no API key", keyRefusal: KEY_REFUSAL.MISSING });
    }

    if (key === PROVIDER_KEY_UNREADABLE) {
      return yield* new LaunchRefused({
        reason: "API key unreadable",
        keyRefusal: KEY_REFUSAL.UNREADABLE,
      });
    }

    const launched: HarnessLaunch = { env: {}, credentials: [wire(key)] };

    return launched;
  });

/** The account's key for the provider as the agent's launch starts with it, as `apiKeyLaunchOn` says, on the payer the launch chooses now (`launchPayerOf`). */
export const apiKeyLaunch = (
  userId: string,
  agent: Agent,
  provider: ModelProvider,
  wire: (key: Redacted.Redacted<string>) => RunnerCredential,
) =>
  Effect.flatMap(launchPayerOf(userId, agent, provider), (turn) =>
    apiKeyLaunchOn(userId, turn, provider, wire, agent.machine),
  );
