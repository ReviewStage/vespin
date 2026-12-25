import type { FollowedAgent } from "@repo/host/app-state-reads";
import { handedValue } from "../handed-value.js";

const handedAgent = handedValue<FollowedAgent>();

export const useHandedAgentSignOut = handedAgent.useSignOut;
export const useHandAgent = handedAgent.useHand;

export function useHandedAgent(agentId: string): FollowedAgent | undefined {
  return handedAgent.useTake(agentId);
}
