import { AGENT_WARM_EVERY_MS, agentWarmable, agentWarmSayer } from "@repo/features/agent-warm";
import { AGENT_CHAT, type AgentChat } from "@repo/features/agent-wire";
import { ACT_KIND } from "@repo/host/acts";
import { everyForeground } from "@repo/runtime/effect";
import { randomUUID } from "expo-crypto";
import { useFocusEffect } from "expo-router/react-navigation";
import { useCallback, useSyncExternalStore } from "react";
import { useHostActs } from "../host/host-provider.js";
import { foregroundClock } from "../launch-state.js";
import { useAgentRow } from "../tasks/task-windows.js";
import { appActive, hearAppState } from "../use-on-screen.js";

const HOLDER = randomUUID();

const say = agentWarmSayer();

export function useWarmAgent(agentId: string | undefined): void {
  const acts = useHostActs();
  const active = useSyncExternalStore(hearAppState, appActive);
  const agent = useAgentRow(agentId);

  const warmId =
    active && agentId !== undefined && agent !== undefined && agentWarmable(agent)
      ? agentId
      : undefined;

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
