/**
 * agent-runtime-modes.ts -- the permission modes a coding agent may run on, by the harness it runs on: the one rule the service's launches and Starts, the panel's mode menus, and the iOS app's all read.
 *
 * Full access runs on every harness. Claude Code and Codex each ask in their
 * own terms, so they take Ask and Auto too; Cursor takes Auto, as its own
 * Auto-review, but never Ask, since its SDK has no one to ask. A harness's
 * modes are its `HARNESS_SPEC` row's, so a new harness says which it takes
 * before it builds. An agent whose chosen mode its harness does not take
 * starts on Full access (`modeTakenOn`).
 */

import { AGENT_PERMISSION_MODE, type AgentPermissionMode } from "./agent-approval-wire.js";
import { AGENT_RUNTIME, type AgentRuntime } from "./agent-wire.js";
import { HARNESS_SPEC } from "./harness-spec.js";

/** The modes of the retired runtime, which runs nothing any more, so asks nothing. */
const RETIRED_MODES = [AGENT_PERMISSION_MODE.FULL_ACCESS] as const;

/** The modes an agent on the runtime may run on, in the menus' order; Full access alone where the runtime is not known. */
export function modesOf(runtime: AgentRuntime | undefined): readonly AgentPermissionMode[] {
  return runtime === undefined || runtime === AGENT_RUNTIME.RETIRED
    ? RETIRED_MODES
    : HARNESS_SPEC[runtime].modes;
}

/** Whether an agent on the runtime may run on the mode. */
export function runtimeTakesMode(
  runtime: AgentRuntime | undefined,
  mode: AgentPermissionMode,
): boolean {
  return modesOf(runtime).includes(mode);
}

/** The mode an agent on the runtime runs on where the mode given was chosen for it: that one where the runtime takes it, Full access otherwise. */
export function modeTakenOn(
  runtime: AgentRuntime | undefined,
  mode: AgentPermissionMode,
): AgentPermissionMode {
  return runtimeTakesMode(runtime, mode) ? mode : AGENT_PERMISSION_MODE.FULL_ACCESS;
}
