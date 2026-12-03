import { AGENT_WARM_EVERY_MS, agentWarmable, agentWarmSayer } from "@repo/features/agent-warm";
import { AGENT_CHAT, type AgentChat, type AgentSummary } from "@repo/features/agent-wire";
import { ACT_KIND } from "@repo/host/acts";
import { Duration, Effect, Schedule } from "effect";
import { useEffect } from "react";
import { askAct, tellAct } from "../act.js";
import { rendererFork } from "../renderer-runtime.js";
import { usePageVisible } from "../use-page-visible.js";

const WARM_EVERY = Duration.millis(AGENT_WARM_EVERY_MS);

const HOLDER = crypto.randomUUID();

const say = agentWarmSayer();

function said(agentId: string, chat: AgentChat): void {
  say(() => askAct(ACT_KIND.AGENTS_WARM, { agentId, chat, holder: HOLDER }));
}

export function warmableAgent(agent: AgentSummary | undefined): boolean {
  return agent !== undefined && agentWarmable(agent);
}

export function useWarmAgent(agentId: string | undefined): void {
  const visible = usePageVisible();
  const warmId = visible ? agentId : undefined;
  useEffect(() => {
    if (warmId === undefined) return undefined;
    const hidden = () => said(warmId, AGENT_CHAT.HIDDEN);
    window.addEventListener("pagehide", hidden);

    const beating = rendererFork(
      Effect.repeat(
        Effect.sync(() => {
          said(warmId, AGENT_CHAT.SHOWN);
          tellAct(ACT_KIND.MAC_SHELL_MIRROR, { agentId: warmId });
        }),
        Schedule.spaced(WARM_EVERY),
      ).pipe(Effect.asVoid),
    );

    return () => {
      window.removeEventListener("pagehide", hidden);
      beating();
      hidden();
    };
  }, [warmId]);
}
