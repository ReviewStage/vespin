import type { AgentOrigin } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback, useEffect, useEffectEvent, useMemo } from "react";
import { AppState } from "react-native";
import { appStateQuery } from "../host/app-state-query.js";
import { useHostActs } from "../host/host-provider.js";
import { useLiveFollow } from "../host/live-follow.js";

function selectOrigin(agentId: string) {
  return (state: AppStateSnapshot) => state[LIVE_READ.AGENT_ORIGINS][agentId];
}

export function useAgentOrigin(agentId: string, automated: boolean): AgentOrigin | undefined {
  const acts = useHostActs();
  const followed = automated && agentId !== "" ? agentId : undefined;
  useLiveFollow(followed, (id) => acts[ACT_KIND.AGENTS_ORIGIN_FOLLOW]({ agentId: id }));
  const select = useMemo(() => selectOrigin(agentId), [agentId]);
  const read = useQuery({ ...appStateQuery, select }).data;
  const failed = followed !== undefined && read?.failed === true;

  const retry = useEffectEvent(() => {
    if (!failed || followed === undefined) return;

    void acts[ACT_KIND.AGENTS_ORIGIN_RETRY]({ agentId: followed }).catch((cause: unknown) =>
      console.error("Failed to refetch the agent's origin run.", cause),
    );
  });

  useFocusEffect(useCallback(() => retry(), []));
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") retry();
    });

    return () => subscription.remove();
  }, []);

  return read?.rows ?? undefined;
}
