import { AGENT_PERMISSION_MODE, type AgentPermissionMode } from "./agent-approval-wire.js";
import { AGENT_KIND, AGENT_RUNTIME, type AgentKind, type AgentRuntime } from "./agent-wire.js";
import { HARNESS_SPEC } from "./harness-spec.js";

const RETIRED_MODES = [AGENT_PERMISSION_MODE.FULL_ACCESS] as const;

const STRICTEST_FIRST = [
  AGENT_PERMISSION_MODE.ASK,
  AGENT_PERMISSION_MODE.AUTO,
  AGENT_PERMISSION_MODE.FULL_ACCESS,
] as const satisfies readonly AgentPermissionMode[];

export function modesOf(runtime: AgentRuntime | undefined): readonly AgentPermissionMode[] {
  return runtime === undefined || runtime === AGENT_RUNTIME.RETIRED
    ? RETIRED_MODES
    : HARNESS_SPEC[runtime].modes;
}

export function runtimeTakesMode(
  runtime: AgentRuntime | undefined,
  mode: AgentPermissionMode,
): boolean {
  return modesOf(runtime).includes(mode);
}

export function modeTakenOn(
  runtime: AgentRuntime | undefined,
  mode: AgentPermissionMode,
): AgentPermissionMode | undefined {
  if (runtimeTakesMode(runtime, mode)) return mode;

  return STRICTEST_FIRST.find(
    (each) => each !== AGENT_PERMISSION_MODE.FULL_ACCESS && runtimeTakesMode(runtime, each),
  );
}

export interface AgentModeSelection {
  readonly mode: AgentPermissionMode;
  readonly modes: readonly AgentPermissionMode[];
}

export function agentModeSelection(
  agent:
    | {
        readonly kind?: AgentKind | undefined;
        readonly runtime?: AgentRuntime | undefined;
        readonly permissionMode?: AgentPermissionMode | undefined;
      }
    | undefined,
): AgentModeSelection | undefined {
  if (agent === undefined || agent.kind === AGENT_KIND.MANAGER) return undefined;
  const modes = modesOf(agent.runtime);

  if (modes.length < 2) return undefined;

  return {
    mode: agent.permissionMode ?? AGENT_PERMISSION_MODE.FULL_ACCESS,
    modes,
  };
}

export function agentSwitchPermissionMode(
  agent:
    | {
        readonly kind?: AgentKind | undefined;
        readonly permissionMode?: AgentPermissionMode | undefined;
      }
    | undefined,
): AgentPermissionMode | undefined {
  return agent?.kind === AGENT_KIND.MANAGER ? undefined : agent?.permissionMode;
}
