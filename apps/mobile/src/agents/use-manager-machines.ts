import {
  AGENT_FOLLOWER_FAILURE,
  type AgentFollowersAnswerView,
  managerFollowerRefusedNote,
} from "@repo/features/agent-followers-view";
import { machineLetsAgents } from "@repo/features/machine-live";
import { ACT_KIND } from "@repo/host/acts";
import { selectAccountId } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  agentFollowersQuery,
  machinesQuery,
  useAppState,
  useHostActs,
  useRead,
  useTransportLiveRead,
} from "@repo/host/react";
import { BUZZ } from "@repo/ui-native";

import { useWrite } from "../use-write.js";

export interface ManagerMachines {
  readonly shared: boolean | undefined;
  readonly owner: boolean;
  readonly noneSetUp: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
  readonly share: (on: boolean) => void;
}

const SAYING = {
  refused: (answer: AgentFollowersAnswerView) =>
    "failure" in answer ? managerFollowerRefusedNote(answer.failure) : undefined,
  unanswered: managerFollowerRefusedNote(AGENT_FOLLOWER_FAILURE.UNANSWERED),
} as const;

export function useManagerMachines(
  agentId: string,
  workspaceId: string | undefined,
): ManagerMachines {
  const acts = useHostActs();
  const write = useWrite();
  const readerId = useAppState(selectAccountId);

  const { held, retry } = useTransportLiveRead(agentFollowersQuery(workspaceId, agentId));
  const machines = heldValue(useRead(machinesQuery(readerId)));
  const followers = heldValue(held);
  const reader = followers?.find(({ userId }) => userId === readerId);

  const setMachines = (on: boolean) =>
    write(() => acts[ACT_KIND.AGENTS_SET_FOLLOWER_MACHINES]({ agentId, machines: on }), {
      ...SAYING,
      went: BUZZ.SELECTION,
    });

  return {
    shared: followers === undefined ? undefined : reader?.machines === true,
    owner: reader?.owner === true,
    noneSetUp: machines !== undefined && !machines.some(machineLetsAgents),
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    retry,
    share: (on) => {
      if (reader !== undefined) {
        void setMachines(on);

        return;
      }

      if (!on) return;
      void write(() => acts[ACT_KIND.AGENTS_FOLLOW]({ agentId }), SAYING).then((followed) =>
        followed ? setMachines(true) : undefined,
      );
    },
  };
}
