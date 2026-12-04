import { AGY_FOLDER, AGY_PIN } from "@repo/agent-runner/pins";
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
import { AGENT_MACHINE, AGENT_PAYER } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { EXPERIMENT } from "@repo/settings";
import { Effect, Option, type Redacted } from "effect";
import { openGeminiPlan } from "../../accounts/gemini-plan-credential.js";
import { geminiLaunchEffort } from "../../providers/gemini-models.js";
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
import {
  deploymentKeyRing,
  launchPayerOf,
  planStandsAhead,
  recordedPayer,
  subscriptionStanding,
} from "./agent-runtime-choice.js";
import { apiKeyLaunchOn } from "./api-key-launch.js";
import type { LaunchAdapter } from "./harness-adapter.js";
import { geminiCommandRoute } from "./harness-commands.js";
import { launchAllowedCommands, launchModeOn } from "./permission-mode.js";
import {
  type HarnessLaunch,
  type RunnerServices,
  type RunnerSessionsOptions,
  runnerSessions,
} from "./runner-sessions.js";
import type { NativeSessions } from "./runtime-sessions.js";

const GOOGLE_KEY_HEADER = "x-goog-api-key";

const GEMINI_API = { domain: "generativelanguage.googleapis.com" } as const;

const AGY_SIGN_IN = {
  TOKEN: `${AGY_FOLDER.IN_HOME}/${AGY_PIN.LOGIN_FILES.TOKEN}`,
  AUTH_STATE: `${AGY_FOLDER.IN_HOME}/${AGY_PIN.LOGIN_FILES.AUTH_STATE}`,
} as const;

const EXPERIMENT_OFF = "gemini off in the workspace";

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

function geminiModelOf(agent: Agent): string | undefined {
  const model = providerModelOf(agent.model);

  return model?.provider === MODEL_PROVIDER.GOOGLE ? model.modelId : undefined;
}

function effortOf(model: string | undefined, effort: string): GeminiEffort {
  const level = model === undefined ? undefined : geminiLaunchEffort(model, effort);

  return Object.values(GEMINI_EFFORT).find((known) => known === level) ?? GEMINI_EFFORT.HIGH;
}

const experimentHeld = (agent: Agent) =>
  Effect.flatMap(experimentOnIn(agent.organizationId, EXPERIMENT.GEMINI), (on) =>
    on ? Effect.void : Effect.fail(new LaunchRefused({ reason: EXPERIMENT_OFF })),
  );

export function geminiAdapter(options: RunnerSessionsOptions): LaunchAdapter {
  const { userId } = options;

  const planLaunch = Effect.fnUntraced(function* (subscriptionId: string | undefined) {
    const ring = yield* deploymentKeyRing;
    const row = yield* subscriptionStanding(userId, RUNNER_HARNESS.GEMINI, subscriptionId);
    const files = openGeminiPlan(ring, userId, row);

    if (Option.isNone(files)) {
      return yield* new LaunchRefused({
        reason: "Google AI plan unreadable",
        planRefusal: PLAN_REFUSAL.UNREADABLE,
      });
    }

    const { token, authState } = files.value;

    const homeFiles: readonly HomeFile[] = [
      { path: AGY_SIGN_IN.TOKEN, contents: token },
      { path: AGY_SIGN_IN.AUTH_STATE, contents: authState },
    ];

    const launched: HarnessLaunch = { env: {}, homeFiles };

    return launched;
  });

  const launch = (agent: Agent, _layout: MachineLayout) =>
    Effect.andThen(
      experimentHeld(agent),
      Effect.flatMap(launchPayerOf(userId, agent, MODEL_PROVIDER.GOOGLE), (turn) =>
        turn.payer === AGENT_PAYER.GEMINI_SUBSCRIPTION
          ? planLaunch(turn.subscriptionId)
          : apiKeyLaunchOn(userId, turn, MODEL_PROVIDER.GOOGLE, apiKeyCredential, agent.machine),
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

      if (agent.machine === AGENT_MACHINE.DEVICE) {
        return yield* new LaunchRefused({ reason: "no gemini" });
      }

      const mode = yield* launchModeOn(agent, layout, RUNNER_HARNESS.GEMINI);
      const allowed = yield* launchAllowedCommands(agent, mode);
      const { payer } = yield* recordedPayer(userId, agent.id);
      const onPlan = payer === AGENT_PAYER.GEMINI_SUBSCRIPTION;
      const integrations = yield* options.integrations(agent);

      const written: GeminiConfig = {
        harness: RUNNER_HARNESS.GEMINI,
        cwd: layout.checkoutPath,
        agentId: agent.id,
        ...(resume === undefined ? undefined : { session: resume }),
        model,
        effort: effortOf(model, agent.effort),
        instructions: yield* options.instructions(agent, layout),
        firstSequence,
        eventsUrl: options.eventsUrl,
        mcpUrl: options.mcpUrl,
        mcpToolTimeoutSeconds: options.mcpToolTimeoutSeconds,
        integrations,
        toolLists: yield* options.agyToolLists(agent, integrations),
        ...mode,
        ...allowed,
        ...(onPlan ? { plan: true } : undefined),
      };

      return written;
    });

  const ahead = (agent: Agent) => {
    const model = geminiModelOf(agent);

    const choice: InputLine = {
      type: INPUT_LINE.MODEL,
      ...(model === undefined ? undefined : { model }),
      effort: effortOf(model, agent.effort),
    };

    const asked = planStandsAhead(userId, agent, MODEL_PROVIDER.GOOGLE, (subscriptionId) =>
      subscriptionStanding(userId, RUNNER_HARNESS.GEMINI, subscriptionId),
    );

    return Effect.as(Effect.andThen(experimentHeld(agent), asked), { lines: [choice] });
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

export const geminiSessions = <Turn extends SessionTurn = SessionTurn>(
  options: RunnerSessionsOptions,
): Effect.Effect<NativeSessions<Turn>, never, RunnerServices> =>
  runnerSessions<Turn>(geminiAdapter(options), options);
