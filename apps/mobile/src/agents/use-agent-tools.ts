import type { DefaultMachine } from "@repo/features/workspace-tools-wire";
import { ACT_KIND } from "@repo/host/acts";
import { heldValue } from "@repo/host/held-read";
import { agentWorkspaceToolsQuery, useHeld, useHostActs } from "@repo/host/react";
import { BUZZ } from "@repo/ui-native";

import { useWrite, WRITE_SUBJECT } from "../use-write.js";

const DEFAULT_MACHINE_REFUSED = "The default machine could not be changed.";

export interface AgentCommandsPlace {
  readonly machine: { readonly id: string; readonly name: string } | undefined;
  readonly machines: readonly DefaultMachine[];
  readonly choose: (machineId: string) => void;
}

const NO_MACHINES: readonly DefaultMachine[] = [];

export function useAgentCommandsPlace(agentId: string): AgentCommandsPlace | undefined {
  const acts = useHostActs();
  const write = useWrite();
  const tools = heldValue(useHeld(agentWorkspaceToolsQuery(agentId === "" ? undefined : agentId)));
  const standing = tools?.runOnMac;

  if (standing === undefined) return undefined;

  return {
    machine: standing.machine,
    machines: tools?.machines ?? NO_MACHINES,
    choose: (machineId) => {
      if (machineId === standing.machine?.id) return;
      void write(() => acts[ACT_KIND.AGENTS_SET_DEFAULT_MACHINE]({ agentId, machineId }), {
        refused: (answer) => ("failure" in answer ? DEFAULT_MACHINE_REFUSED : undefined),
        unanswered: DEFAULT_MACHINE_REFUSED,
        subject: { kind: WRITE_SUBJECT.AGENT_DEFAULT_MACHINE, id: agentId },
        retry: true,
        went: BUZZ.SELECTION,
      });
    },
  };
}
