import { signedInAccountId } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import type { FollowedAgent } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { appStateQuery } from "../host/app-state-query.js";

const HAND_LIFE_MILLIS = 3000;

interface Handed {
  readonly accountId: string;
  readonly agent: FollowedAgent;
  readonly at: number;
}

let handed: Handed | undefined;

function handedLately(at: number): boolean {
  const age = Date.now() - at;

  return age >= 0 && age <= HAND_LIFE_MILLIS;
}

export function useHandedAgentSignOut(signedIn: boolean): void {
  useEffect(() => {
    if (!signedIn) handed = undefined;
  }, [signedIn]);
}

function selectAccountId(state: AppStateSnapshot): string | undefined {
  return signedInAccountId(state.account);
}

export function useHandAgent(): (agent: FollowedAgent) => void {
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  return useCallback(
    (agent) => {
      handed = accountId === undefined ? undefined : { accountId, agent, at: Date.now() };
    },
    [accountId],
  );
}

export function useHandedAgent(agentId: string): FollowedAgent | undefined {
  const { data: accountId } = useQuery({ ...appStateQuery, select: selectAccountId });

  const [taken] = useState(() =>
    handed !== undefined &&
    handed.accountId === accountId &&
    handed.agent.id === agentId &&
    handedLately(handed.at)
      ? handed
      : undefined,
  );

  useEffect(() => {
    if (taken !== undefined && handed === taken) handed = undefined;
  }, [taken]);

  return taken?.agent;
}
