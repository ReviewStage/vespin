import { AGENT_KIND } from "@repo/features/agent-wire";
import type { TasksOpened } from "@repo/features/tasks-model";
import { ACT_KIND } from "@repo/host/acts";
import { selectWorkspaces } from "@repo/host/app-state-reads";

import { useCallback } from "react";
import { useHostActs } from "../host/host-provider.js";
import { useAppState } from "../host/use-app-state.js";
import { useHeldAgentOf } from "../tasks/task-windows.js";
import { useReadAgent } from "./use-agent.js";

export function useTasksOpened(): (agentId: string) => Promise<TasksOpened | undefined> {
  const acts = useHostActs();
  const heldAgentOf = useHeldAgentOf();
  const readAgent = useReadAgent();
  const workspaces = useAppState(selectWorkspaces);

  return useCallback(
    async (agentId) => {
      const agent = heldAgentOf(agentId) ?? (await readAgent(agentId));

      if (agent?.kind !== AGENT_KIND.MANAGER || agent.isPrivate !== true) return undefined;
      const answer = await acts[ACT_KIND.AGENTS_MEMBERS]({ agentId }).catch(() => undefined);

      return {
        taskCount: answer === undefined || "failure" in answer ? undefined : answer.taskCount,
        workspace: workspaces?.find((each) => each.id === agent.workspaceId)?.name,
      };
    },
    [acts, heldAgentOf, readAgent, workspaces],
  );
}
