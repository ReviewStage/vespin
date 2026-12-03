/**
 * tasks-page-managers.ts -- the Managers the Tasks page groups its tasks by, and how a Manager's group is named and drawn.
 *
 * Grouped by Manager, the List and the Board stand a group for each of the
 * workspace's Managers the picker offers (`useManagerChoices`), so a card has
 * a column to be dropped onto for a Manager with no task yet, and one for
 * each Manager a task is under that they do not offer, as one archived
 * since. A Manager is named by its title and drawn by its face as the
 * Managers list it, else as a task under it names it.
 */

import type { ManagerFace } from "@repo/features/manager-face";
import { MANAGER_WORDS } from "@repo/features/task-standing-words";
import type { TaskSummary } from "@repo/features/task-wire";
import type { GroupedManager } from "@repo/features/tasks-page-model";
import { useMemo } from "react";
import { useManagerChoices } from "../tasks/workspace-managers.js";

/** A Manager as its group's head draws it: its name, and its face where one is known. */
export interface NamedManager {
  readonly name: string;
  readonly face?: ManagerFace | undefined;
}

/** The Managers the page groups by, and each by its agent id as its group's head draws it. */
export interface GroupedManagers {
  readonly grouped: readonly GroupedManager[];
  readonly named: (agentId: string) => NamedManager | undefined;
}

/** The Managers of `workspaceId` the page groups `listed` by, each named as the Managers list it, else as a task under it names it. */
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
