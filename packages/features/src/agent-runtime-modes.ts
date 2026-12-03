import { AGENT_PERMISSION_MODE, type AgentPermissionMode } from "./agent-approval-wire.js";
import { AGENT_RUNTIME, type AgentRuntime } from "./agent-wire.js";
import { HARNESS_SPEC } from "./harness-spec.js";

const RETIRED_MODES = [AGENT_PERMISSION_MODE.FULL_ACCESS] as const;

/** Every mode, the one that lets an agent do least unasked first. */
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

/**
 * The mode an agent asking for `mode` runs on: that mode where its runtime
 * takes it, else the strictest the runtime takes short of full access (Ask
 * becomes Auto on Cursor), so an ask is never widened to full access; none
 * where the runtime takes no such mode, which is refused rather than run.
 */
export function modeTakenOn(
  runtime: AgentRuntime | undefined,
  mode: AgentPermissionMode,
): AgentPermissionMode | undefined {
  if (runtimeTakesMode(runtime, mode)) return mode;

  return STRICTEST_FIRST.find(
    (each) => each !== AGENT_PERMISSION_MODE.FULL_ACCESS && runtimeTakesMode(runtime, each),
  );
}
