import { usageLimitAgentOf, usagePayingHarness } from "@repo/features/agent-runtime-models";
import { usageHoldOf } from "@repo/features/agent-status";
import type { UsageHoldReading } from "@repo/ui-native";
import { useMemo } from "react";
import type { useAgentTranscript, useShownAgent } from "./use-agent.js";

type Transcript = NonNullable<ReturnType<typeof useAgentTranscript>>["rows"];

export function useUsageHold(
  shown: ReturnType<typeof useShownAgent>,
  transcript: Transcript | undefined,
): UsageHoldReading | undefined {
  const turn = shown?.turn;
  const payer = transcript?.word?.payer;
  const payingHarness = shown === undefined ? undefined : usagePayingHarness(payer, shown);

  return useMemo(() => {
    const hold = usageHoldOf(turn);

    return hold === undefined
      ? undefined
      : {
          hold,
          agent: payingHarness === undefined ? undefined : usageLimitAgentOf(payingHarness),
        };
  }, [turn, payingHarness]);
}
