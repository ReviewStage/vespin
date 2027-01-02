import type { AgentOrigin } from "@repo/features/agent-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { agentOriginQuery, useTransportLiveRead } from "@repo/host/react";

import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback, useEffect, useEffectEvent } from "react";
import { AppState } from "react-native";

export function useAgentOrigin(agentId: string, automated: boolean): AgentOrigin | undefined {
  const followed = automated && agentId !== "" ? agentId : undefined;
  const { held, retry } = useTransportLiveRead(agentOriginQuery(followed));

  const retryFailed = useEffectEvent(() => {
    if (held.standing === HELD_STANDING.NEVER_FAILED) void retry();
  });

  useFocusEffect(useCallback(() => retryFailed(), []));
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") retryFailed();
    });

    return () => subscription.remove();
  }, []);

  return heldValue(held) ?? undefined;
}
