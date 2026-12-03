/**
 * permission-mode.ts -- an agent's permission mode as its launches read it: what its runner is handed, and which harness takes a mode that asks.
 *
 * The mode is kept on the agent's row and read by each launch, so a change
 * reaches the agent from its next turn: a turn under way runs on the mode
 * it launched with, and a warm runner idle on another mode is launched
 * again as the next message reaches it (`runner-sessions.ts`'s
 * `launchFingerprint`). Claude Code and Codex each ask in their own terms
 * (`@repo/agent-runner`'s `PERMISSION_MODE`), and Cursor takes Auto alone of
 * the two. Every harness's launch reads its mode through `launchModeOn`, which
 * refuses a mode the harness does not take or the machine's runner cannot
 * enforce, rather than run it with full access. A new agent starts
 * on the mode its Start names, as a new-agent menu picked it, else on its
 * starter's Default permissions, where its harness takes that mode
 * (`startingPermissionMode`).
 *
 * A Claude Code launch in a mode that asks is also handed the commands its starter
 * always allows (`launchAllowedCommands`), read as it launches, so a
 * command added or removed since reaches the agent from its next launch.
 */

import { type Harness, PERMISSION_MODE, type PermissionMode } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { listAllowedCommands } from "@repo/database/models/account-allowed-commands";
import type { Agent } from "@repo/database/models/agent-store";
import type { ConversationRuntime } from "@repo/database/storage-vocabulary";
import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import { modeTakenOn, runtimeTakesMode } from "@repo/features/agent-runtime-modes";
import { Effect } from "effect";
import { LaunchRefused, type MachineLayout } from "../machine/agent-machine.js";

/** The agent's modes as a runner's config names them, one for one. */
const RUNNER_MODE_OF = {
  [AGENT_PERMISSION_MODE.FULL_ACCESS]: PERMISSION_MODE.FULL_ACCESS,
  [AGENT_PERMISSION_MODE.ASK]: PERMISSION_MODE.ASK,
  [AGENT_PERMISSION_MODE.AUTO]: PERMISSION_MODE.AUTO,
} as const satisfies Record<AgentPermissionMode, PermissionMode>;

/** The agent's mode, full access where its row named none. */
export function permissionModeOf(agent: Pick<Agent, "permissionMode">): AgentPermissionMode {
  return agent.permissionMode ?? AGENT_PERMISSION_MODE.FULL_ACCESS;
}

/**
 * The mode a launch on the harness and machine given is handed: none for full
 * access, which a config without one means, so a launch on it writes the
 * config it wrote before modes. Any other mode is refused by name where the
 * harness does not take it (`HARNESS_SPEC`'s `modes`, as Cursor takes no Ask,
 * having nobody to ask), or where the machine's runner reads no mode (a Mac
 * whose host never said it does, which an update mends), since either would
 * run it with full access.
 */
export function launchModeOn(
  agent: Pick<Agent, "permissionMode">,
  layout: Pick<MachineLayout, "permissionModes">,
  harness: Harness,
): Effect.Effect<{ readonly permissionMode: PermissionMode } | undefined, LaunchRefused> {
  const mode = permissionModeOf(agent);

  if (mode === AGENT_PERMISSION_MODE.FULL_ACCESS) return Effect.succeed(undefined);

  if (!runtimeTakesMode(harness, mode)) {
    return Effect.fail(new LaunchRefused({ reason: "permission mode", modeRefused: true }));
  }

  return layout.permissionModes
    ? Effect.succeed({ permissionMode: RUNNER_MODE_OF[mode] })
    : Effect.fail(new LaunchRefused({ reason: "permission mode", modesUnsupported: true }));
}

/**
 * The commands a launch in a mode that asks runs unasked: its starter's
 * list as it stands, none where it is empty or the launch asks nothing.
 */
export function launchAllowedCommands(
  agent: Pick<Agent, "userId">,
  mode: { readonly permissionMode: PermissionMode } | undefined,
): Effect.Effect<
  { readonly allowedCommands: readonly (readonly string[])[] } | undefined,
  StoreFailure,
  DatabaseServices
> {
  if (mode === undefined) return Effect.succeed(undefined);

  return Effect.map(listAllowedCommands(agent.userId), (rows) =>
    rows.length === 0 ? undefined : { allowedCommands: rows.map((row) => row.prefix) },
  );
}

/**
 * The mode a new agent starts on: the one its Start names, else its
 * starter's default, as its harness takes it (`modeTakenOn`: a mode it lacks
 * becomes its strictest short of full access, never full access); none
 * where it has no such mode, which the Start refuses. Full access where
 * neither names a mode, and on an automation's agent, whose turns no member
 * watches to answer an ask.
 */
export function startingPermissionMode(
  runtime: ConversationRuntime,
  chosen: AgentPermissionMode | undefined,
  automated: boolean,
): AgentPermissionMode | undefined {
  const mode = automated ? undefined : chosen;

  return mode === undefined ? AGENT_PERMISSION_MODE.FULL_ACCESS : modeTakenOn(runtime, mode);
}

/**
 * Whether the agent's harness takes the mode, by the one table every client
 * offers modes from (`@repo/features`'s `modesOf`): full access on any; Ask
 * and Auto on Claude Code and Codex; and Auto on Cursor, as its own
 * Auto-review, whose SDK asks nobody, so Ask has no one to ask there.
 */
export function harnessTakesMode(
  runtime: ConversationRuntime | undefined,
  mode: AgentPermissionMode,
): boolean {
  return runtimeTakesMode(runtime, mode);
}
