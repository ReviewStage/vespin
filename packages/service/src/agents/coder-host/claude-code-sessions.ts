/**
 * claude-code-sessions.ts -- a coding agent's sessions on Claude Code: the runner in its Claude Code mode, launched on the account's setup-token.
 *
 * The `claude_code` implementation of `AgentSessions`
 * (`sessions/agent-sessions.ts`), on the launch machinery every native
 * harness shares (`runner-sessions.ts`). What is Claude Code's own: the
 * runner's config names the image's `claude` and appends our coder
 * instructions to Claude Code's prompt; each launch chooses who pays for
 * the agent's turns and records it on its row (`launchPayerOf`): a local
 * agent's machine's own login first, which carries no credential
 * (`AGENT_PAYER.MAC_SIGN_IN`), and past it, as a cloud agent's: the first of
 * the account's subscriptions with room, whose token, opened from its sealed
 * `claude_setup_token` row, is the launch's credential, or, where none has
 * room, the account's API key opened as `ANTHROPIC_API_KEY`, never both, since
 * the CLI prefers the key and bills it without a word where both are set;
 * where neither pays, the plan is refused in its own words, the row gone,
 * refused, unreadable, or at a limit whose named reset is still ahead; the
 * launch declares the credential, which the agent's machine
 * hands over (`launchCredential`): held at a sandbox's firewall, the CLI's
 * variable carrying a placeholder minted for the launch, and on a machine
 * handed to its runner for that launch alone, sealed in its launch line
 * (`device-machine.ts`); and every message to a running runner
 * goes behind a `model` line with the agent's model, effort, and fast mode
 * as they stand: a fast version runs its base model with Claude Code's own
 * fast mode on, which Anthropic bills to the account's usage credits. The
 * CLI's own session id is the conversation's `native_session`, which the
 * events route records from the runner's `init`, and a relaunch resumes.
 */

import { CLAUDE_EXECUTABLE } from "@repo/agent-runner/pins";
import {
  type ClaudeCodeConfig,
  EFFORT,
  type Effort,
  INPUT_LINE,
  RUNNER_ENV,
  RUNNER_HARNESS,
} from "@repo/agent-runner/protocol";
import type { Agent } from "@repo/database/models/agent-store";
import { openProviderKey, PROVIDER_KEY_UNREADABLE } from "@repo/database/models/provider-key-seal";
import { AGENT_PAYER, type AgentMachineKind } from "@repo/features/agent-wire";
import { MODEL_PROVIDER, MODEL_SPEED } from "@repo/features/models-wire";
import { PROVIDER_KEY_KIND, PROVIDER_KEY_PROVIDER } from "@repo/features/provider-key-wire";
import { Effect, type Redacted, Result } from "effect";
import { keyEnvironmentOn, ownApiKeyOf } from "../../accounts/own-api-key.js";
import { HostedEnvironment } from "../../environment.js";
import { providerModelOf } from "../../providers/model-catalog.js";
import { LaunchRefused, type MachineLayout } from "../machine/agent-machine.js";
import { LAUNCH_SWAP } from "../sandbox-firewall.js";
import { KEY_REFUSAL, PLAN_REFUSAL, type SessionTurn } from "../sessions/agent-sessions.js";
import { BEARER_PREFIX } from "../workspace-mcp/bearer.js";
import {
  deploymentKeyRing,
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

/** Anthropic's API: the one host the CLI sends its credential to, in either mode (CLI 2.1.304, as its requests were recorded). */
const ANTHROPIC_API = "api.anthropic.com";

/**
 * How the CLI sends each credential: the variable it reads it from, the
 * header it sends it in, named in lower case, and what goes ahead of it
 * there, as CLI 2.1.304's requests were recorded: the setup-token as a
 * bearer, and an API key in Anthropic's own `x-api-key`, each sent whole,
 * whatever its shape, so a placeholder keeps the CLI in its mode.
 */
const CLI_CREDENTIAL = {
  PLAN: { variable: RUNNER_ENV.CLAUDE_TOKEN, header: "authorization", scheme: BEARER_PREFIX },
  API_KEY: { variable: RUNNER_ENV.API_KEY, header: "x-api-key", scheme: "" },
} as const;

type CliCredential = (typeof CLI_CREDENTIAL)[keyof typeof CLI_CREDENTIAL];

/**
 * The credential as a launch declares it: read from the CLI's variable, sent
 * to Anthropic's API in the CLI's header, and fixed for the launch. The
 * agent's machine hands it over (`AgentMachineService`'s
 * `deliverCredentials`): a host, which has no firewall of ours, puts it in
 * the variable itself; a sandbox puts a placeholder minted for the launch
 * there, which keeps the CLI in the same mode, and its firewall sets the
 * real value in its place on requests to Anthropic's API that carry the
 * placeholder in the CLI's header, so the credential never enters the
 * sandbox.
 */
function launchCredential(
  sent: CliCredential,
  credential: Redacted.Redacted<string>,
): HarnessLaunch {
  return {
    env: {},
    credentials: [
      {
        variable: sent.variable,
        value: credential,
        target: { domain: ANTHROPIC_API },
        header: sent.header,
        scheme: sent.scheme,
        slot: LAUNCH_SWAP.CLAUDE,
      },
    ],
  };
}

/** A local agent's launch, on its machine's own Claude Code login: no credential of the account's. */
const ON_MACHINE_LOGIN: HarnessLaunch = { env: {} };

/** The effort the CLI takes for the agent's own, where it names one of the SDK's. */
function effortOf(effort: string): Effort | undefined {
  return Object.values(EFFORT).find((level) => level === effort);
}

/** Claude Code as the shared launch drives it, for one account (`HARNESS_ADAPTERS`). */
export function claudeCodeAdapter(options: RunnerSessionsOptions): LaunchAdapter {
  const { userId } = options;

  /**
   * The account's Anthropic API key the launch chose opened, as the CLI's documented
   * `ANTHROPIC_API_KEY` (https://code.claude.com/docs/en/agent-sdk/quickstart),
   * for a launch the starter's key pays for, or a Preview's stand-in where
   * that key is gone or unreadable (`accounts/own-api-key.ts`), never on a
   * member's machine (`keyEnvironmentOn`); refused where neither is.
   */
  const apiKeyCredential = Effect.fnUntraced(function* (
    keyId: string | undefined,
    machine: AgentMachineKind | undefined,
  ) {
    const environment = keyEnvironmentOn(machine, yield* HostedEnvironment);
    const key = yield* ownApiKeyOf(userId, PROVIDER_KEY_PROVIDER.ANTHROPIC, environment, keyId);

    if (key === undefined) {
      return yield* new LaunchRefused({ reason: "no API key", keyRefusal: KEY_REFUSAL.MISSING });
    }

    if (key === PROVIDER_KEY_UNREADABLE) {
      return yield* new LaunchRefused({
        reason: "API key unreadable",
        keyRefusal: KEY_REFUSAL.UNREADABLE,
      });
    }

    return launchCredential(CLI_CREDENTIAL.API_KEY, key);
  });

  /** The CLI's credential and the variable it is read from: the plan token opened of the subscription the launch chose. */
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
      // Note that the launch chose and recorded who pays before its config is written.
      const { payer } = yield* recordedPayer(userId, agent.id);

      // Note that an agent paid by an API key keeps the main conversation's prompt cache for an hour rather than the
      // CLI's default five minutes, its subagents left on that default, because a turn resumed within the hour then
      // reads its prefix rather than writing it again; a Claude subscription already caches for an hour there.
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
        // Note that the agent's mode and its starter's always-allowed commands are read at each launch, so a change reaches it from its next turn.
        ...mode,
        ...(yield* launchAllowedCommands(agent, mode)),
      };

      return written;
    });

  // The agent's model, effort, and fast mode as they stand go ahead of every message, which a change since the launch takes effect from,
  // once its plan is asked as every harness asks it (`planStandsAhead`).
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
    // Note that a launch carries one credential alone, the key or the plan's token, because the CLI prefers the key where both are set.
    launch: (agent) =>
      Effect.gen(function* () {
        const turn = yield* launchPayerOf(userId, agent, MODEL_PROVIDER.ANTHROPIC);

        if (turn.payer === AGENT_PAYER.MAC_SIGN_IN) return ON_MACHINE_LOGIN;

        return yield* turn.payer === AGENT_PAYER.API_KEY
          ? apiKeyCredential(turn.subscriptionId, agent.machine)
          : planCredential(turn.subscriptionId);
      }),
    config,
    commandRoute: claudeCodeCommandRoute,
    heldAsWords: claudeCodeHeldAsWords,
    ahead,
  };
}

/** The sessions for one account, over the calling fiber's services: what `HARNESS_ADAPTERS` builds in production, as tests and `local-agent.ts` reach it. */
export const claudeCodeSessions = <Turn extends SessionTurn = SessionTurn>(
  options: RunnerSessionsOptions,
): Effect.Effect<NativeSessions<Turn>, never, RunnerServices> =>
  runnerSessions<Turn>(claudeCodeAdapter(options), options);
