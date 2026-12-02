import { LIVE_READ } from "@repo/features/live-wire";
import type { DefaultMachine } from "@repo/features/workspace-tools-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { BUZZ } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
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
  useLiveFollow(agentId === "" ? undefined : agentId, (key) =>
    acts[ACT_KIND.AGENTS_WORKSPACE_TOOLS_FOLLOW]({ agentId: key }),
  );

  const select = useMemo(
    () => (state: AppStateSnapshot) => state[LIVE_READ.WORKSPACE_TOOLS][agentId]?.rows,
    [agentId],
  );

  const tools = useQuery({ ...appStateQuery, select }).data;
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
