import type { UsageLimitReset } from "@repo/ui-native";
import type { ReactElement } from "react";
import { useAgentKeys } from "../agent-keys/agent-keys.js";
import { useResetCreditSpend } from "./use-reset-credit-spend.js";

interface ResetCreditOffer {
  readonly reset: UsageLimitReset | undefined;
  readonly ask: ReactElement | null;
}

export function useResetCredit(planId: string | undefined, wanted: boolean): ResetCreditOffer {
  const { offer, ask } = useResetCreditSpend();
  const keys = useAgentKeys(wanted && planId !== undefined).answer;

  const plan =
    planId === undefined ? undefined : keys?.subscriptions?.find((one) => one.id === planId);

  return { reset: wanted ? offer(plan) : undefined, ask };
}
