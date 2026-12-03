import type { ManagerFace } from "@repo/features/manager-face";
import { MANAGER_WORDS } from "@repo/features/task-standing-words";
import type { TaskSummary } from "@repo/features/task-wire";
import type { GroupedManager } from "@repo/features/tasks-page-model";
import { useMemo } from "react";
import { useManagerChoices } from "../tasks/workspace-managers.js";

export interface NamedManager {
  readonly name: string;
  readonly face?: ManagerFace | undefined;
}

export interface GroupedManagers {
  readonly grouped: readonly GroupedManager[];
  readonly named: (agentId: string) => NamedManager | undefined;
}

export function useGroupedManagers(
  workspaceId: string | undefined,
  listed: readonly TaskSummary[],
): GroupedManagers {
  const choices = useManagerChoices(workspaceId);

  return useMemo(() => {
    const names = new Map<string, NamedManager>();

    for (const task of listed)
      if (task.manager !== undefined) names.set(task.manager.agentId, task.manager);

    for (const agent of choices)
      names.set(agent.id, { name: agent.title ?? MANAGER_WORDS, face: agent.face });

    return {
      grouped: choices.map((agent) => ({ agentId: agent.id, name: agent.title ?? MANAGER_WORDS })),
      named: (agentId) => names.get(agentId),
    };
  }, [choices, listed]);
}
