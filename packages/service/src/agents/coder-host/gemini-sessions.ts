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
import { AGENT_PAYER } from "@repo/features/agent-wire";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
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
import { runsInSandbox } from "../machine/in-sandbox.js";
import { AGY_SIGN_IN } from "../sandbox-credentials.js";
import { PLAN_REFUSAL, type SessionTurn } from "../sessions/agent-sessions.js";
import {
  deploymentKeyRing,
  launchPayerOf,
  planStandsAhead,
  recordedPayer,
  subscriptionStanding,
} from "./agent-runtime-choice.js";
import { apiKeyLaunchOn } from "./api-key-launch.js";
import type { LaunchAdapter } from "./harness-adapter.js";
import { HARNESS_COMMANDS } from "./harness-commands.js";
import { launchAllowedCommands, launchModeOn } from "./permission-mode.js";
import {
  type HarnessLaunch,
  type LaunchConfig,
  type RunnerServices,
  type RunnerSessionsOptions,
  runnerSessions,
} from "./runner-sessions.js";
import type { NativeSessions } from "./runtime-sessions.js";

function apiKeyCredential(key: Redacted.Redacted<string>): RunnerCredential {
  return { variable: RUNNER_ENV.GEMINI_API_KEY, value: key };
}

const ON_MACHINE_LOGIN: HarnessLaunch = { env: {} };

function geminiModelOf(agent: Agent): string | undefined {
  const model = providerModelOf(agent.model);

  return model?.provider === MODEL_PROVIDER.GOOGLE ? model.modelId : undefined;
}

function effortOf(model: string | undefined, effort: string): GeminiEffort {
  const level = model === undefined ? undefined : geminiLaunchEffort(model, effort);

  return Object.values(GEMINI_EFFORT).find((known) => known === level) ?? GEMINI_EFFORT.HIGH;
}

export function geminiAdapter(options: RunnerSessionsOptions): LaunchAdapter {
  const { userId } = options;

  const planSignIn = Effect.fnUntraced(function* (
    workspaceId: string,
    subscriptionId: string | undefined,
  ) {
    const ring = yield* deploymentKeyRing;

    const row = yield* subscriptionStanding(
      userId,
      workspaceId,
      RUNNER_HARNESS.GEMINI,
      subscriptionId,
    );

    const files = openGeminiPlan(ring, userId, row);

    if (Option.isNone(files)) {
      return yield* new LaunchRefused({
        reason: "Google AI plan unreadable",
        planRefusal: PLAN_REFUSAL.UNREADABLE,
      });
    }

    return files.value;
  });

  const planCredentials = (workspaceId: string, subscriptionId: string | undefined) =>
    Effect.map(planSignIn(workspaceId, subscriptionId), ({ token, authState }) => {
      const launched: HarnessLaunch = {
        env: {},
        credentials: [
          { variable: RUNNER_ENV.AGY_TOKEN, value: token },
          ...(authState === undefined
            ? []
            : [{ variable: RUNNER_ENV.AGY_AUTH_STATE, value: authState }]),
        ],
      };

      return launched;
    });

  const launch = (agent: Agent, _layout: MachineLayout) =>
    Effect.gen(function* () {
      const turn = yield* launchPayerOf(userId, agent, MODEL_PROVIDER.GOOGLE);

      if (turn.payer === AGENT_PAYER.MAC_SIGN_IN) return { ...ON_MACHINE_LOGIN, paidBy: turn };

      if (turn.payer !== AGENT_PAYER.GEMINI_SUBSCRIPTION) {
        return yield* apiKeyLaunchOn(userId, turn, MODEL_PROVIDER.GOOGLE, apiKeyCredential, agent);
      }

      return {
        ...(yield* planCredentials(agent.organizationId, turn.subscriptionId)),
        paidBy: turn,
      };
    });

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

      const executable = layout.agyExecutable;

      if (!runsInSandbox(agent) && executable === undefined) {
        return yield* new LaunchRefused({ reason: "no agy" });
      }

      const mode = yield* launchModeOn(agent, layout, RUNNER_HARNESS.GEMINI);
      const allowed = yield* launchAllowedCommands(agent, mode);
      const { payer } = yield* recordedPayer(userId, agent.id);
      const onPlan = payer === AGENT_PAYER.GEMINI_SUBSCRIPTION;
      const integrations = yield* options.integrations(agent);

      const instructions = yield* options.instructions(agent, layout);

      const written: GeminiConfig = {
        harness: RUNNER_HARNESS.GEMINI,
        cwd: layout.checkoutPath,
        agentId: agent.id,
        ...(executable === undefined ? undefined : { executable }),
        ...(resume === undefined ? undefined : { session: resume }),
        model,
        effort: effortOf(model, agent.effort),
        instructions: instructions.text,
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

      const launched: LaunchConfig = { config: written, held: instructions.held };

      return launched;
    });

  const ahead = (agent: Agent) => {
    const model = geminiModelOf(agent);

    const choice: InputLine = {
      type: INPUT_LINE.MODEL,
      ...(model === undefined ? undefined : { model }),
      effort: effortOf(model, agent.effort),
    };

    const asked = planStandsAhead(userId, agent, MODEL_PROVIDER.GOOGLE, (subscriptionId) =>
      subscriptionStanding(userId, agent.organizationId, RUNNER_HARNESS.GEMINI, subscriptionId),
    );

    return Effect.as(asked, { lines: [choice] });
  };

  const signInFiles = (agent: Agent) =>
    Effect.flatMap(recordedPayer(userId, agent.id), (recorded) =>
      recorded.payer === AGENT_PAYER.GEMINI_SUBSCRIPTION
        ? Effect.map(
            planSignIn(agent.organizationId, recorded.subscriptionId),
            ({ token, authState }): readonly HomeFile[] => [
              { path: AGY_SIGN_IN.TOKEN, contents: token },
              { path: AGY_SIGN_IN.AUTH_STATE, contents: authState },
            ],
          )
        : Effect.succeed<readonly HomeFile[]>([]),
    );

  return {
    harness: RUNNER_HARNESS.GEMINI,
    sessionsOnDisk: true,
    sessionsInPlace: true,
    cutsSession: false,
    launch,
    config,
    ahead,
    signInFiles,
    ...HARNESS_COMMANDS[RUNNER_HARNESS.GEMINI],
  };
}

export const geminiSessions = <Turn extends SessionTurn = SessionTurn>(
  options: RunnerSessionsOptions,
): Effect.Effect<NativeSessions<Turn>, never, RunnerServices> =>
  runnerSessions<Turn>(geminiAdapter(options), options);
