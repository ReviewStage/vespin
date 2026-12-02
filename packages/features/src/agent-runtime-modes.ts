import { AGENT_PERMISSION_MODE, type AgentPermissionMode } from "./agent-approval-wire.js";
import { AGENT_RUNTIME, type AgentRuntime } from "./agent-wire.js";
import { HARNESS_SPEC } from "./harness-spec.js";

const RETIRED_MODES = [AGENT_PERMISSION_MODE.FULL_ACCESS] as const;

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
): AgentPermissionMode {
  return runtimeTakesMode(runtime, mode) ? mode : AGENT_PERMISSION_MODE.FULL_ACCESS;
}
