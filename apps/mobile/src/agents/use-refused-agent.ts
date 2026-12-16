import type { RefusedAgent } from "@repo/features/agent-refusal-words";
import { shareAppState } from "@repo/host/app-state-reads";
import { useKept } from "@repo/ui-native";
import { useMemo } from "react";

export function useRefusedAgent(agent: RefusedAgent | undefined): RefusedAgent | undefined {
  const built = useMemo(
    (): RefusedAgent | undefined =>
      agent === undefined
        ? undefined
        : { taskId: agent.taskId, runtime: agent.runtime, startedBy: agent.startedBy },
    [agent],
  );

  return useKept(built, shareAppState);
}
