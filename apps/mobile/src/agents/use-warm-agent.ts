import { AGENT_WARM_EVERY_MS, agentWarmable, agentWarmSayer } from "@repo/features/agent-warm";
import { AGENT_CHAT, type AgentChat } from "@repo/features/agent-wire";
import { ACT_KIND } from "@repo/host/acts";
import { everyForeground } from "@repo/runtime/effect";
import { randomUUID } from "expo-crypto";
import { useFocusEffect } from "expo-router";
import { useCallback, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { useHostActs } from "../host/host-provider.js";
import { foregroundClock } from "../launch-state.js";
import { useFollowedAgent } from "./use-agent.js";

const HOLDER = randomUUID();

/** The app's warm words, each said once the one before it was answered (`agentWarmSayer`). */
const say = agentWarmSayer();

function onAppStateChanged(listener: () => void): () => void {
  const subscription = AppState.addEventListener("change", listener);

  return () => subscription.remove();
}

function appActive(): boolean {
  return AppState.currentState === "active";
}

export function useWarmAgent(agentId: string): void {
  const acts = useHostActs();
  const active = useSyncExternalStore(onAppStateChanged, appActive);
  const agent = useFollowedAgent(agentId);
  const warmId = active && agent !== undefined && agentWarmable(agent) ? agentId : undefined;

  useFocusEffect(
    useCallback(() => {
      if (warmId === undefined) return undefined;

      const said = (chat: AgentChat) =>
        say(() =>
          acts[ACT_KIND.AGENTS_WARM]({ agentId: warmId, chat, holder: HOLDER }).catch(
            (cause: unknown) => {
              console.warn("The agent's chat was not said to the service.", cause);
            },
          ),
        );

      said(AGENT_CHAT.SHOWN);

      const beating = everyForeground(foregroundClock, AGENT_WARM_EVERY_MS, () =>
        said(AGENT_CHAT.SHOWN),
      );

      return () => {
        beating();
        said(AGENT_CHAT.HIDDEN);
      };
    }, [warmId, acts]),
  );
}
