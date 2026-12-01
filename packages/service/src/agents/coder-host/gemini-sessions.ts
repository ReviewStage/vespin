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
 * - Each launch chooses who pays for the agent's turns and records it on
 *   its row (`launchPayerOf`), as Claude's and Codex's do: the first of the
 *   account's Google AI plan and its Gemini API keys, in the account's
 *   order, with room, so a plan at its limit rolls over to the key, and the
 *   turn the limit cut short goes on there (`roomAfterLimit`).
 * - A turn its Gemini API key pays for is declared as `GEMINI_API_KEY`
 *   (`apiKeyLaunchOn`): a placeholder minted for the launch, swapped for the
 *   key at the sandbox's firewall in the `x-goog-api-key` header `agy` sends
 *   it in, on Google's Gemini API (`LAUNCH_SWAP.GEMINI_KEY`). A key gone or
 *   unreadable refuses the launch.
 * - A turn its Google AI plan pays for is launched on the sign-in `agy`'s own
 *   login wrote, which the account's `gemini_plan` row seals
 *   (`accounts/gemini-plan-credential.ts`): opened and written whole into
 *   the agent's own home in its sandbox before the runner reads its config
 *   (`HarnessLaunch`'s `homeFiles`), readable by the agent's user alone and
 *   never in its checkout or on its drive, with no key and no swap, and the
 *   config says so (`plan`). A plan's launch into a running sandbox whose
 *   run never held the sign-in stops it first (`writesSignIn`), so nothing a
 *   teammate ran there before the plan was connected, when they could still
 *   reach its shells, sees the sign-in; from then on its sandbox is its
 *   starter's alone (`../agent-reach.ts`'s `reachesAgentSandbox`). Google's terms let `agy` alone use the sign-in,
 *   so the service never calls Google with it nor refreshes it: `agy`
 *   refreshes it in place, and nothing of it is read back. A launch where
 *   `agy` could not sign in on it ends in words that ask for a new sign-in,
 *   which the reader marks on the row as refused (`gemini-moments.ts`), so
 *   the next launch turns to the key, or is refused as signed out, as a
 *   plan gone, refused, or at a limit whose reset is still ahead is, and
 *   one whose seal does not open as unreadable. A message to a live runner
 *   asks the plan so too, unless another payer has room.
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

import { AGY_FOLDER } from "@repo/agent-runner/pins";
import {
  GEMINI_EFFORT,
  type GeminiConfig,
  type GeminiEffort,
  INPUT_LINE,
  type InputLine,
  RUNNER_ENV,
  RUNNER_HARNESS,
} from "@repo/agent-runner/protocol";
import { type Agent, readAgentRouting } from "@repo/database/models/agent-store";
import { parseKeyRing } from "@repo/database/models/provider-key-seal";
import { listProviderKeyRows } from "@repo/database/models/provider-key-store";
import { AGENT_MACHINE, AGENT_PAYER } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import {
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_STATUS,
  planLimitResetsAt,
} from "@repo/features/provider-key-wire";
import { EXPERIMENT } from "@repo/settings";
import { Clock, Effect, Option, type Redacted, Result } from "effect";
import { openGeminiPlan } from "../../accounts/gemini-plan-credential.js";
import { HostedEnvironment } from "../../environment.js";
import { providerModelOf } from "../../providers/model-catalog.js";
import {
  type HomeFile,
  LaunchRefused,
  type MachineLayout,
  type RunnerCredential,
} from "../machine/agent-machine.js";
import { LAUNCH_SWAP } from "../sandbox-firewall.js";
import { PLAN_REFUSAL, type SessionTurn } from "../sessions/agent-sessions.js";
import { experimentOnIn } from "../workspace-experiment-on.js";
import { launchPayerOf, nextTurnPayerOf, roomAfterLimit } from "./agent-runtime-choice.js";
import { apiKeyLaunchOn } from "./api-key-launch.js";
import type { LaunchAdapter } from "./harness-adapter.js";
import { geminiCommandRoute } from "./harness-commands.js";
import { launchAllowedCommands, launchPermissionMode } from "./permission-mode.js";
import {
  type HarnessLaunch,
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

/**
 * Where `agy` keeps the sign-in its login wrote, under the agent's home: its
 * OAuth token file, and the auth state beside it (STAG-7965), which a plan's
 * launch writes there whole.
 */
const AGY_SIGN_IN = {
  TOKEN: `${AGY_FOLDER.IN_HOME}/antigravity-oauth-token`,
  AUTH_STATE: `${AGY_FOLDER.IN_HOME}/cache/acp-auth-state.json`,
} as const;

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

  /**
   * The Google AI plan's row of the subscription named, the account's first
   * where none is, where it may pay: refused in the plan's words where it
   * is gone, refused, or at a limit whose named reset is still ahead. A
   * launch and every message to a live runner ask it.
   */
  const standingPlan = Effect.fnUntraced(function* (subscriptionId: string | undefined) {
    const rows = (yield* listProviderKeyRows(userId, PROVIDER_KEY_KIND.GEMINI_PLAN)).filter(
      (each) => each.provider === PROVIDER_KEY_PROVIDER.GOOGLE,
    );

    const row =
      subscriptionId === undefined ? rows[0] : rows.find((each) => each.id === subscriptionId);

    if (row === undefined) {
      return yield* new LaunchRefused({
        reason: "no Google AI plan",
        planRefusal: PLAN_REFUSAL.SIGNED_OUT,
      });
    }

    if (row.status === PROVIDER_KEY_STATUS.INVALID) {
      return yield* new LaunchRefused({
        reason: "Google AI plan refused",
        planRefusal: PLAN_REFUSAL.SIGNED_OUT,
      });
    }

    const planResetsAt = planLimitResetsAt(row, yield* Clock.currentTimeMillis);

    if (planResetsAt !== undefined) {
      return yield* new LaunchRefused({
        reason: "plan limit reached",
        planRefusal: PLAN_REFUSAL.LIMIT_REACHED,
        planResetsAt,
      });
    }

    return row;
  });

  /** The plan's sign-in the launch chose, opened to `agy`'s files, which the launch writes under the agent's home; refused as unreadable where its seal does not open. */
  const planLaunch = Effect.fnUntraced(function* (subscriptionId: string | undefined) {
    const row = yield* standingPlan(subscriptionId);
    const ring = (yield* HostedEnvironment).providerKeyEncryptionKeys;
    const parsed = ring === undefined ? undefined : parseKeyRing(ring);

    const files =
      parsed === undefined || Result.isFailure(parsed)
        ? Option.none()
        : openGeminiPlan(parsed.success, userId, row);

    if (Option.isNone(files)) {
      return yield* new LaunchRefused({
        reason: "Google AI plan unreadable",
        planRefusal: PLAN_REFUSAL.UNREADABLE,
      });
    }

    const { token, authState } = files.value;

    // Note that an auth state the plan holds none of is removed, so none an earlier sign-in left stands beside this one's token.
    const homeFiles: readonly HomeFile[] = [
      { path: AGY_SIGN_IN.TOKEN, contents: token },
      { path: AGY_SIGN_IN.AUTH_STATE, contents: authState },
    ];

    const launched: HarnessLaunch = { env: {}, homeFiles };

    return launched;
  });

  /** Who pays for the agent's turns and on which subscription, as its latest launch chose them; none for an agent from before payers were. */
  const recordedPayer = (agent: Agent) =>
    Effect.map(readAgentRouting(userId, agent.id), (routing) => ({
      payer: Option.getOrUndefined(Option.flatMapNullishOr(routing, (row) => row.payer)),
      subscriptionId: Option.getOrUndefined(
        Option.flatMapNullishOr(routing, (row) => row.subscriptionId),
      ),
    }));

  // Once the workspace is read to have Gemini on: the plan's sign-in where the launch chose the plan, and the key declared as `GEMINI_API_KEY` otherwise.
  const launch = (agent: Agent, _layout: MachineLayout) =>
    Effect.andThen(
      experimentHeld(agent),
      Effect.flatMap(launchPayerOf(userId, agent, MODEL_PROVIDER.GOOGLE), (turn) =>
        turn.payer === AGENT_PAYER.GEMINI_SUBSCRIPTION
          ? planLaunch(turn.subscriptionId)
          : apiKeyLaunchOn(userId, turn, MODEL_PROVIDER.GOOGLE, apiKeyCredential),
      ),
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
      // Note that the launch chose and recorded its payer before its config is read, so the plan's sign-in it wrote is the one this config names.
      const onPlan = (yield* recordedPayer(agent)).payer === AGENT_PAYER.GEMINI_SUBSCRIPTION;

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
        ...(onPlan ? { plan: true } : undefined),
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

    // Note that an agent on its API key has no plan to ask, and its runner holds what it launched with;
    // a plan that refuses stands aside where another payer has room (`roomAfterLimit`), as the turn's relaunch on that payer chooses it.
    const asked = Effect.gen(function* () {
      const recorded = yield* recordedPayer(agent);

      if (recorded.payer !== AGENT_PAYER.GEMINI_SUBSCRIPTION) return;
      yield* standingPlan(recorded.subscriptionId).pipe(
        Effect.catchTag("LaunchRefused", (refused) =>
          Effect.flatMap(
            roomAfterLimit(userId, MODEL_PROVIDER.GOOGLE, recorded.subscriptionId),
            (room) => (room ? Effect.void : Effect.fail(refused)),
          ),
        ),
      );
    });

    return Effect.as(Effect.andThen(experimentHeld(agent), asked), { lines: [choice] });
  };

  // Whether the next launch runs on its starter's plan, whose sign-in it writes into the sandbox, chosen as the launch will choose it but recorded nowhere.
  const writesSignIn = (agent: Agent) =>
    agent.machine === AGENT_MACHINE.DEVICE
      ? Effect.succeed(false)
      : Effect.map(
          nextTurnPayerOf(userId, MODEL_PROVIDER.GOOGLE),
          (next) => next.payer === AGENT_PAYER.GEMINI_SUBSCRIPTION,
        );

  return {
    harness: RUNNER_HARNESS.GEMINI,
    sessionsOnDisk: true,
    writesSignIn,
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
