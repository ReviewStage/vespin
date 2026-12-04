import type { AgentSummary } from "@repo/features/agent-wire";
import { useRef } from "react";
import type { AgentActAnswer } from "../act.js";
import type { AgentServersControl } from "./agent-servers.js";

export type ServersWriter = (
  agentId: string,
  disabledServers: readonly string[],
) => Promise<AgentActAnswer>;

const NONE_OFF: readonly string[] = [];

export function useAgentServers(input: {
  agent: Pick<AgentSummary, "id" | "disabledServers">;
  workspaceId: string | undefined;
  write: ServersWriter;
  onOpenSettings: () => void;
}): AgentServersControl {
  const { agent } = input;
  const latest = useRef(input);
  latest.current = input;

  return {
    workspaceId: input.workspaceId,
    disabled: agent.disabledServers ?? NONE_OFF,
    onSwitch: (next) => void latest.current.write(agent.id, next),
    onOpenSettings: () => latest.current.onOpenSettings(),
  };
}
