import {
  AGENT_PERMISSION_MODE,
  type AgentPermissionMode,
} from "@repo/features/agent-approval-wire";
import { modesOf } from "@repo/features/agent-runtime-modes";
import { AGENT_KIND } from "@repo/features/agent-wire";
import type { FollowedAgent } from "@repo/host/app-state-reads";

export interface AgentModeSelection {
  readonly mode: AgentPermissionMode;
  readonly modes: readonly AgentPermissionMode[];
}

export function agentModeSelection(
  agent: Pick<FollowedAgent, "kind" | "runtime" | "permissionMode"> | undefined,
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
  agent: Pick<FollowedAgent, "kind" | "permissionMode"> | undefined,
): AgentPermissionMode | undefined {
  return agent?.kind === AGENT_KIND.MANAGER ? undefined : agent?.permissionMode;
}
