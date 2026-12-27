import {
  AGENT_FOLLOWER_FAILURE,
  type AgentFollowersAnswerView,
  managerFollowerRefusedNote,
} from "@repo/features/agent-followers-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { machineLetsAgents } from "@repo/features/machine-live";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccountId } from "@repo/host/app-state-reads";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { BUZZ } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";
import { useHeld } from "../host/use-held.js";
import { logRefused } from "../log-refused.js";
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
  const { data: readerId } = useQuery({ ...appStateQuery, select: selectAccountId });

  useLiveFollow(workspaceId, (id) =>
    acts[ACT_KIND.AGENTS_FOLLOWERS_FOLLOW]({ workspaceId: id, agentId }),
  );
  useLiveFollow(readerId, () => acts[ACT_KIND.MACHINES_FOLLOW]());

  const held = useHeld(
    useCallback(
      (state: AppStateSnapshot) =>
        workspaceId === undefined
          ? undefined
          : state[LIVE_READ.AGENT_FOLLOWERS][workspaceId]?.[agentId],
      [workspaceId, agentId],
    ),
  );

  const { data: noneSetUp = false } = useQuery({
    ...appStateQuery,
    select: (state: AppStateSnapshot) => {
      const machines =
        readerId === undefined ? undefined : state[LIVE_READ.MACHINES][readerId]?.rows;

      return machines !== undefined && !machines.some(machineLetsAgents);
    },
  });

  const followers = heldValue(held);
  const reader = followers?.find(({ userId }) => userId === readerId);

  const setMachines = (machines: boolean) =>
    write(() => acts[ACT_KIND.AGENTS_SET_FOLLOWER_MACHINES]({ agentId, machines }), {
      ...SAYING,
      went: BUZZ.SELECTION,
    });

  return {
    shared: followers === undefined ? undefined : reader?.machines === true,
    owner: reader?.owner === true,
    noneSetUp,
    failed: held.standing === HELD_STANDING.NEVER_FAILED,
    retry: () => {
      if (workspaceId === undefined) return;
      acts[ACT_KIND.AGENTS_FOLLOWERS_RETRY]({ workspaceId, agentId }).catch(
        logRefused("Reading the Manager's followers again"),
      );
    },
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
