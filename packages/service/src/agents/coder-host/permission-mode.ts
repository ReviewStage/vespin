import { type Harness, PERMISSION_MODE, type PermissionMode } from "@repo/agent-runner/protocol";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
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
import { RUNTIME_REFUSAL } from "../sessions/agent-sessions.js";

const RUNNER_MODE_OF = {
  [AGENT_PERMISSION_MODE.FULL_ACCESS]: PERMISSION_MODE.FULL_ACCESS,
  [AGENT_PERMISSION_MODE.ASK]: PERMISSION_MODE.ASK,
  [AGENT_PERMISSION_MODE.AUTO]: PERMISSION_MODE.AUTO,
} as const satisfies Record<AgentPermissionMode, PermissionMode>;

export function permissionModeOf(agent: Pick<Agent, "permissionMode">): AgentPermissionMode {
  return agent.permissionMode ?? AGENT_PERMISSION_MODE.FULL_ACCESS;
}

export function launchModeOn(
  agent: Pick<Agent, "permissionMode">,
  layout: Pick<MachineLayout, "permissionModes">,
  harness: Harness,
): Effect.Effect<{ readonly permissionMode: PermissionMode } | undefined, LaunchRefused> {
  const mode = permissionModeOf(agent);

  if (mode === AGENT_PERMISSION_MODE.FULL_ACCESS) return Effect.succeed(undefined);

  if (!runtimeTakesMode(harness, mode)) {
    return Effect.fail(
      new LaunchRefused({
        reason: "permission mode",
        runtimeRefusal: RUNTIME_REFUSAL.MODE_REFUSED,
      }),
    );
  }

  return layout.permissionModes
    ? Effect.succeed({ permissionMode: RUNNER_MODE_OF[mode] })
    : Effect.fail(
        new LaunchRefused({
          reason: "permission mode",
          runtimeRefusal: RUNTIME_REFUSAL.MODES_UNSUPPORTED,
        }),
      );
}

export function launchAllowedCommands(
  agent: Pick<Agent, "userId">,
  mode: { readonly permissionMode: PermissionMode } | undefined,
): Effect.Effect<
  { readonly allowedCommands: readonly (readonly string[])[] } | undefined,
  StoreFailure,
  DatabaseServices
> {
  if (mode === undefined) return Effect.succeed(undefined);

  return Effect.map(Effect.flatMap(memberDb(agent.userId), listAllowedCommands), (rows) =>
    rows.length === 0 ? undefined : { allowedCommands: rows.map((row) => row.prefix) },
  );
}

export function startingPermissionMode(
  runtime: ConversationRuntime,
  chosen: AgentPermissionMode | undefined,
  automated: boolean,
): AgentPermissionMode | undefined {
  const mode = automated ? undefined : chosen;

  return mode === undefined ? AGENT_PERMISSION_MODE.FULL_ACCESS : modeTakenOn(runtime, mode);
}

export function harnessTakesMode(
  runtime: ConversationRuntime | undefined,
  mode: AgentPermissionMode,
): boolean {
  return runtimeTakesMode(runtime, mode);
}
