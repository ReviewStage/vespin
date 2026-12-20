import { type AgentSandbox, SANDBOX_STATE } from "@repo/features/agent-sandbox-wire";
import { AGENT_WARM_EVERY_MS, agentWarmable, agentWarmSayer } from "@repo/features/agent-warm";
import { AGENT_CHAT, type AgentChat, type AgentSummary } from "@repo/features/agent-wire";
import { ACT_KIND } from "@repo/host/acts";
import { Duration, Effect, Schedule } from "effect";
import { useEffect, useRef } from "react";
import { askAct, tellAct } from "../act.js";
import { rendererFork } from "../renderer-runtime.js";
import { usePageVisible } from "../use-page-visible.js";
import { useSandboxState } from "./sandbox-place.js";

const WARM_EVERY = Duration.millis(AGENT_WARM_EVERY_MS);

const HOLDER = crypto.randomUUID();

const say = agentWarmSayer();

function said(agentId: string, chat: AgentChat): void {
  say(() => askAct(ACT_KIND.AGENTS_WARM, { agentId, chat, holder: HOLDER }));
}

export function warmableAgent(agent: AgentSummary | undefined): boolean {
  return agent !== undefined && agentWarmable(agent);
}

export function warmSandbox(agent: AgentSummary | undefined): AgentSandbox | undefined {
  return agent?.sandbox;
}

export function useWarmAgent(
  agentId: string | undefined,
  warmable: boolean,
  sandbox: AgentSandbox | undefined,
): void {
  const visible = usePageVisible();
  const shownId = visible ? agentId : undefined;
  const beatId = warmable ? shownId : undefined;
  const mirrorId = useSandboxState(sandbox) === SANDBOX_STATE.RUNNING ? beatId : undefined;
  const beaten = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (shownId === undefined) return undefined;

    const hidden = () => {
      if (beaten.current === shownId) said(shownId, AGENT_CHAT.HIDDEN);
    };

    window.addEventListener("pagehide", hidden);

    return () => {
      window.removeEventListener("pagehide", hidden);
      hidden();
      beaten.current = undefined;
    };
  }, [shownId]);

  useEffect(() => {
    if (beatId === undefined) return undefined;

    return rendererFork(
      Effect.repeat(
        Effect.sync(() => {
          beaten.current = beatId;
          said(beatId, AGENT_CHAT.SHOWN);
        }),
        Schedule.spaced(WARM_EVERY),
      ).pipe(Effect.asVoid),
    );
  }, [beatId]);

  useEffect(() => {
    if (mirrorId === undefined) return undefined;

    return rendererFork(
      Effect.repeat(
        Effect.sync(() => tellAct(ACT_KIND.MAC_SHELL_MIRROR, { agentId: mirrorId })),
        Schedule.spaced(WARM_EVERY),
      ).pipe(Effect.asVoid),
    );
  }, [mirrorId]);
}
