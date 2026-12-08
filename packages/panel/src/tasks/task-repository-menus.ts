import type { TaskRelationKind, TaskSummary } from "@repo/features/task-wire";
import { recentRepositories, workspaceReaches } from "@repo/features/tasks-model";
import { TASKS_READ } from "@repo/features/tasks-view";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { appPlatform } from "../app-platform.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { appStateQuery, selectListedTasks } from "../use-app-state.js";
import type { RepositoryChooser } from "./repository-chip.js";

const selectListedWorkspaces = (state: AppStateSnapshot) => selectListedTasks(state).workspaces;

const selectListStatus = (state: AppStateSnapshot) => selectListedTasks(state).listStatus;

function repositoryTasksNow(
  tasks: Iterable<TaskSummary>,
  workspaceId: string | undefined,
  workspace: Pick<Workspace, "github"> | undefined,
): readonly TaskSummary[] {
  const offered: TaskSummary[] = [];

  for (const task of tasks) {
    if (task.repository === null) continue;

    if (workspaceId !== undefined && task.workspaceId !== workspaceId) continue;

    if (workspace !== undefined && !workspaceReaches(workspace, task.repository)) continue;
    offered.push(task);
  }

  return offered.sort((one, other) => other.createdAt - one.createdAt);
}

export type RepositoryMenuAsk = { readonly taskId: string; readonly request: number };

export type RelationMenuAsk = {
  readonly taskId: string;
  readonly kind: TaskRelationKind;
  readonly request: number;
};

export function openRepositoryOnGitHub(url: string): void {
  appPlatform().openGitHub(url);
}

export function useRepositoriesIn(): (workspaceId: string | undefined) => RepositoryChooser {
  const workspaces = useQuery({ ...appStateQuery, select: selectListedWorkspaces }).data;
  const listStatus = useQuery({ ...appStateQuery, select: selectListStatus }).data;
  const pictures = useRepositoryPictures();
  const { tasks } = useTaskListCollections();

  return useCallback(
    (workspaceId: string | undefined): RepositoryChooser => {
      const workspace = workspaces?.find((each) => each.id === workspaceId);

      return {
        recent: () =>
          recentRepositories(repositoryTasksNow(tasks.values(), workspaceId, workspace)),
        reading: listStatus !== TASKS_READ.READY && listStatus !== TASKS_READ.FAILED,
        openGitHub: openRepositoryOnGitHub,
        pictures,
        scope: workspaceId,
        manages: workspace === undefined || managesWorkspace(workspace),
        ...(workspace?.github == null ? undefined : { connected: true }),
      };
    },
    [workspaces, tasks, listStatus, pictures],
  );
}

export function useRepositoryChooser(workspaceId: string | undefined): RepositoryChooser {
  const repositoriesIn = useRepositoriesIn();

  return useMemo(() => repositoriesIn(workspaceId), [repositoriesIn, workspaceId]);
}

export interface TaskMenus {
  readonly repositoryMenu: RepositoryMenuAsk | undefined;
  readonly relationMenu: RelationMenuAsk | undefined;
  readonly onChangeRepository: (taskId: string) => void;
  readonly onAddRelation: (taskId: string, kind: TaskRelationKind) => void;
}

export function useTaskMenus(doors: {
  readonly activeTaskId: string | undefined;
  readonly select: (taskId: string) => void;
  readonly showTask: (taskId: string) => void;
}): TaskMenus {
  const [repositoryMenu, setRepositoryMenu] = useState<RepositoryMenuAsk | undefined>(undefined);
  const [relationMenu, setRelationMenu] = useState<RelationMenuAsk | undefined>(undefined);
  const { activeTaskId, select, showTask } = doors;

  return {
    repositoryMenu,
    relationMenu,
    onChangeRepository: (taskId) => {
      if (taskId !== activeTaskId) select(taskId);
      setRepositoryMenu((held) => ({ taskId, request: (held?.request ?? 0) + 1 }));
    },
    onAddRelation: (taskId, kind) => {
      showTask(taskId);
      setRelationMenu((held) => ({ taskId, kind, request: (held?.request ?? 0) + 1 }));
    },
  };
}
