/**
 * gemini-sessions.ts -- a coding agent's sessions on Gemini: the runner in its Gemini mode, which runs Google's Antigravity CLI (`agy acp`) in the cloud's sandbox on the account's Gemini API key, behind its workspace's `EXPERIMENT.GEMINI`.
 *
 * The `gemini` implementation of `AgentSessions`
 * (`sessions/agent-sessions.ts`), on the launch machinery every native
 * harness shares (`runner-sessions.ts`). What is Gemini's own:
 *
 * - Gemini runs only where the agent's workspace has `EXPERIMENT.GEMINI`
 *   on: every launch, and every message to a runner already running, reads
 *   it afresh, and a read that fails counts as off, so with it off no
 *   Gemini agent runs and nothing else changes.
 * - Every turn is paid by the account's Gemini API key (no plan yet),
 *   declared as `GEMINI_API_KEY` (`apiKeyLaunch`): a placeholder minted for
 *   the launch, swapped for the key at the sandbox's firewall in the
 *   `x-goog-api-key` header `agy` sends it in, on Google's Gemini API
 *   (`LAUNCH_SWAP.GEMINI_KEY`). A key gone or unreadable refuses the launch.
 *   The runner fetches the pinned `agy` from Google's own address on a
 *   sandbox's first launch, which the open firewall lets through.
 * - Gemini runs in the cloud's sandbox alone: an agent on a Mac is refused.
 * - The runner's config names the agent's model as `agy` takes it
 *   (`gemini-4-neon`) and its effort as `agy`'s thinking level, high where
 *   the agent's effort is none Gemini takes, with our coder instructions,
 *   which the runner sends ahead of the conversation's first message
 *   (`@repo/agent-runner`'s `gemini.ts`), the agent's mode, and the
 *   commands its starter always allows where it asks.
 * - `agy`'s session id is its own: a relaunch names the conversation's
 *   `native_session`, which the events route records from the runner's
 *   `GEMINI_EVENT.SESSION`. `agy` keeps its sessions on the agent's own
 *   drive alone (`sessionsInPlace`), its session folders linked there from
 *   its home (`sandbox-machine.ts`'s `LINK_AGY_SESSIONS`), so a launch
 *   resumes one wherever a sandbox is found, after a stop too, and none
 *   found opens a fresh one handed the agent's steps so far
 *   (`restartReplayOf`). A session the runner finds gone, as on a sandbox
 *   made anew on an empty drive, the runner reports lost at its first message
 *   (`GEMINI_SESSION_LOST_DETAIL`), and the turn goes on in a fresh session
 *   handed those steps (`gemini-moments.ts`). `agy`
 *   cannot cut its session before a line, so a rewind opens a fresh one
 *   handed the conversation as the rewind cut it (`cutsSession`).
 * - A `model` line with the agent's model and effort as they stand goes
 *   ahead of every message, as the other harnesses' lines do.
 * - `agy` runs no command from a message but `/compact`, which the runner
 *   sends it as its own; it keeps no goal, so a `/goal` line is refused
 *   before it is written (`steer.ts`).
 */

import {
  GEMINI_EFFORT,
  type GeminiConfig,
  type GeminiEffort,
  INPUT_LINE,
  type InputLine,
  RUNNER_ENV,
  RUNNER_HARNESS,
} from "@repo/agent-runner/protocol";
import type { Agent } from "@repo/database/models/agent-store";
import { AGENT_MACHINE } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { EXPERIMENT } from "@repo/settings";
import { Effect, type Redacted } from "effect";
import { providerModelOf } from "../../providers/model-catalog.js";
import {
  LaunchRefused,
  type MachineLayout,
  type RunnerCredential,
} from "../machine/agent-machine.js";
import { LAUNCH_SWAP } from "../sandbox-firewall.js";
import type { SessionTurn } from "../sessions/agent-sessions.js";
import { experimentOnIn } from "../workspace-experiment-on.js";
import { apiKeyLaunch } from "./api-key-launch.js";
import type { LaunchAdapter } from "./harness-adapter.js";
import { geminiCommandRoute } from "./harness-commands.js";
import { launchAllowedCommands, launchPermissionMode } from "./permission-mode.js";
import {
  type RunnerServices,
  type RunnerSessionsOptions,
  runnerSessions,
} from "./runner-sessions.js";
import type { NativeSessions } from "./runtime-sessions.js";

/** The header `agy` sends its key in, named in lower case as the firewall matches it; no scheme goes ahead of the key there. */
const GOOGLE_KEY_HEADER = "x-goog-api-key";

/** Google's Gemini API, the one host `agy` sends the key to (STAG-7965). */
const GEMINI_API = { domain: "generativelanguage.googleapis.com" } as const;

/** The thinking level a launch runs on where the agent's effort is none Gemini takes, as Gemini's default model is offered (`DEFAULT_MODEL`). */
const FALLBACK_EFFORT: GeminiEffort = GEMINI_EFFORT.HIGH;

/** Why a launch of a workspace with Gemini off is refused. */
const EXPERIMENT_OFF = "gemini off in the workspace";

/** The account's Gemini API key as a launch declares it: sent to Google's Gemini API, fixed for the launch. */
function apiKeyCredential(key: Redacted.Redacted<string>): RunnerCredential {
  return {
    variable: RUNNER_ENV.GEMINI_API_KEY,
    value: key,
    target: GEMINI_API,
    header: GOOGLE_KEY_HEADER,
    scheme: "",
    slot: LAUNCH_SWAP.GEMINI_KEY,
  };
}

/** The model `agy` is asked for: the agent's own, where it is one of Google's. */
function geminiModelOf(agent: Agent): string | undefined {
  const model = providerModelOf(agent.model);

  return model?.provider === MODEL_PROVIDER.GOOGLE ? model.modelId : undefined;
}

/** The thinking level `agy` is asked for: the agent's effort where Gemini takes it, else the fallback. */
function effortOf(effort: string): GeminiEffort {
  return Object.values(GEMINI_EFFORT).find((level) => level === effort) ?? FALLBACK_EFFORT;
}

/** Refused where the agent's workspace has Gemini off, or its read failed. */
const experimentHeld = (agent: Agent) =>
  Effect.flatMap(experimentOnIn(agent.organizationId, EXPERIMENT.GEMINI), (on) =>
    on ? Effect.void : Effect.fail(new LaunchRefused({ reason: EXPERIMENT_OFF })),
  );

/** Gemini as the shared launch drives it, for one account (`HARNESS_ADAPTERS`). */
export function geminiAdapter(options: RunnerSessionsOptions): LaunchAdapter {
  const { userId } = options;

  // The account's Gemini API key, declared as `GEMINI_API_KEY`, once the workspace is read to have Gemini on.
  const launch = (agent: Agent, _layout: MachineLayout) =>
    Effect.andThen(
      experimentHeld(agent),
      apiKeyLaunch(userId, agent, MODEL_PROVIDER.GOOGLE, apiKeyCredential),
    );

  const config = (
    agent: Agent,
    layout: MachineLayout,
    resume: string | undefined,
    firstSequence: number,
    _rewindBefore: string | undefined,
  ) =>
    Effect.gen(function* () {
      const model = geminiModelOf(agent);

      if (model === undefined) return yield* new LaunchRefused({ reason: "model" });

      // Note that `agy` runs in the cloud's sandbox alone, so an agent on a Mac is refused rather than launched to fail there.
      if (agent.machine === AGENT_MACHINE.DEVICE) {
        return yield* new LaunchRefused({ reason: "no gemini" });
      }

      const mode = launchPermissionMode(agent);
      const allowed = yield* launchAllowedCommands(agent, mode);

      const written: GeminiConfig = {
        harness: RUNNER_HARNESS.GEMINI,
        cwd: layout.checkoutPath,
        agentId: agent.id,
        ...(resume === undefined ? undefined : { session: resume }),
        model,
        effort: effortOf(agent.effort),
        instructions: yield* options.instructions(agent, layout),
        firstSequence,
        eventsUrl: options.eventsUrl,
        mcpUrl: options.mcpUrl,
        integrations: yield* options.integrations(agent),
        ...mode,
        ...allowed,
      };

      return written;
    });

  // The agent's model and effort as they stand, once the workspace is read to have Gemini on.
  const ahead = (agent: Agent) => {
    const model = geminiModelOf(agent);

    const choice: InputLine = {
      type: INPUT_LINE.MODEL,
      ...(model === undefined ? undefined : { model }),
      effort: effortOf(agent.effort),
    };

    return Effect.as(experimentHeld(agent), { lines: [choice] });
  };

  return {
    harness: RUNNER_HARNESS.GEMINI,
    sessionsOnDisk: true,
    sessionsInPlace: true,
    cutsSession: false,
    launch,
    config,
    ahead,
    commandRoute: geminiCommandRoute,
  };
}

/** The sessions for one account, over the calling fiber's services: what `HARNESS_ADAPTERS` builds in production, as tests reach it. */
export const geminiSessions = <Turn extends SessionTurn = SessionTurn>(
  options: RunnerSessionsOptions,
): Effect.Effect<NativeSessions<Turn>, never, RunnerServices> =>
  runnerSessions<Turn>(geminiAdapter(options), options);
