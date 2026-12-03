import { randomUUID } from "node:crypto";
import {
  CURSOR_AGENT_PREFIX,
  type CursorConfig,
  INPUT_LINE,
  type InputLine,
  PERMISSION_MODE,
  RUNNER_ENV,
  RUNNER_HARNESS,
} from "@repo/agent-runner/protocol";
import type { Agent } from "@repo/database/models/agent-store";
import { MODEL_PROVIDER } from "@repo/features/models-wire";
import { Effect, type Redacted } from "effect";
import { CursorModelCatalog, cursorModelSelectionOf } from "../../providers/cursor-models.js";
import {
  LaunchRefused,
  type MachineLayout,
  type RunnerCredential,
} from "../machine/agent-machine.js";
import { LAUNCH_SWAP } from "../sandbox-firewall.js";
import type { SessionTurn } from "../sessions/agent-sessions.js";
import { apiKeyLaunch } from "./api-key-launch.js";
import type { LaunchAdapter } from "./harness-adapter.js";
import { cursorCommandRoute } from "./harness-commands.js";
import { launchModeOn } from "./permission-mode.js";
import {
  type RunnerServices,
  type RunnerSessionsOptions,
  runnerSessions,
} from "./runner-sessions.js";
import type { NativeSessions } from "./runtime-sessions.js";

const BEARER_HEADER = "authorization";
const BEARER_SCHEME = "Bearer ";

const CURSOR_API = {
  EXCHANGE: { domain: "api2.cursor.sh", path: { startsWith: "/auth/exchange_user_api_key" } },
  API: { domain: "api.cursor.com" },
} as const;

function apiKeyCredential(key: Redacted.Redacted<string>): RunnerCredential {
  return {
    variable: RUNNER_ENV.CURSOR_API_KEY,
    value: key,
    target: { ...CURSOR_API.EXCHANGE, alsoOn: [CURSOR_API.API] },
    header: BEARER_HEADER,
    scheme: BEARER_SCHEME,
    slot: LAUNCH_SWAP.CURSOR_KEY,
  };
}

const selectionOf = Effect.fnUntraced(function* (agent: Agent) {
  const cursorModels = yield* (yield* CursorModelCatalog).forAccount(agent.userId);

  const selection = cursorModelSelectionOf(
    cursorModels,
    agent.model,
    agent.effort,
    agent.contextWindow,
  );

  if (selection === undefined) return yield* new LaunchRefused({ reason: "model" });

  return selection;
});

export function cursorAdapter(options: RunnerSessionsOptions): LaunchAdapter {
  const { userId } = options;

  const launch = (agent: Agent, _layout: MachineLayout) =>
    apiKeyLaunch(userId, agent, MODEL_PROVIDER.CURSOR, apiKeyCredential);

  const config = (
    agent: Agent,
    layout: MachineLayout,
    resume: string | undefined,
    firstSequence: number,
    rewindBefore: string | undefined,
  ) =>
    Effect.gen(function* () {
      const model = yield* selectionOf(agent);

      if (layout.cursorSdk === undefined) return yield* new LaunchRefused({ reason: "no cursor" });

      const mode = yield* launchModeOn(agent, layout, RUNNER_HARNESS.CURSOR);

      const written: CursorConfig = {
        harness: RUNNER_HARNESS.CURSOR,
        cwd: layout.checkoutPath,
        agentId: agent.id,
        sdk: layout.cursorSdk,
        session: resume ?? `${CURSOR_AGENT_PREFIX}${randomUUID()}`,
        ...(rewindBefore === undefined ? undefined : { rewindBefore }),
        model,
        instructions: yield* options.instructions(agent, layout),
        firstSequence,
        eventsUrl: options.eventsUrl,
        mcpUrl: options.mcpUrl,
        mcpToolTimeoutSeconds: options.mcpToolTimeoutSeconds,
        integrations: yield* options.integrations(agent),
        ...(layout.installedSkills === undefined
          ? undefined
          : { installedSkills: layout.installedSkills }),
        ...(mode?.permissionMode === PERMISSION_MODE.AUTO
          ? { permissionMode: PERMISSION_MODE.AUTO }
          : undefined),
      };

      return written;
    });

  const ahead = (agent: Agent) =>
    Effect.map(selectionOf(agent), (selection) => {
      const choice: InputLine = { type: INPUT_LINE.MODEL, selection };

      return { lines: [choice] };
    });

  return {
    harness: RUNNER_HARNESS.CURSOR,
    sessionsOnDisk: false,
    launch,
    config,
    ahead,
    commandRoute: cursorCommandRoute,
  };
}

export const cursorSessions = <Turn extends SessionTurn = SessionTurn>(
  options: RunnerSessionsOptions,
): Effect.Effect<NativeSessions<Turn>, never, RunnerServices> =>
  runnerSessions<Turn>(cursorAdapter(options), options);
