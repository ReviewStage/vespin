import type { TaskRelationKind, TaskSummary } from "@repo/features/task-wire";
import { recentRepositories, workspaceReaches } from "@repo/features/tasks-model";
import { TASKS_READ } from "@repo/features/tasks-view";
import { managesWorkspace } from "@repo/features/workspace-role";
import type { Workspace } from "@repo/features/workspace-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";

import { useCallback, useMemo, useState } from "react";
import { appPlatform } from "../app-platform.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { selectListedTasks, useAppStateSlice } from "../use-app-state.js";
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

export const TASK_OPEN_MENU = {
  REPOSITORY: "repository",
} as const;

type TaskOpenMenuKind = (typeof TASK_OPEN_MENU)[keyof typeof TASK_OPEN_MENU] | TaskRelationKind;

export interface TaskOpenMenu {
  readonly taskId: string;
  readonly kind: TaskOpenMenuKind;
}

export function openRepositoryOnGitHub(url: string): void {
  appPlatform().openGitHub(url);
}

export function useRepositoriesIn(): (workspaceId: string | undefined) => RepositoryChooser {
  const workspaces = useAppStateSlice(selectListedWorkspaces);
  const listStatus = useAppStateSlice(selectListStatus);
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
  readonly openMenu: TaskOpenMenu | undefined;
  readonly onCloseMenu: () => void;
  readonly onChangeRepository: (taskId: string) => void;
  readonly onAddRelation: (taskId: string, kind: TaskRelationKind) => void;
}

export function useTaskMenus(doors: {
  readonly activeTaskId: string | undefined;
  readonly overviewShown: boolean;
  readonly showOverview: (taskId: string) => void;
}): TaskMenus {
  const [openMenu, setOpenMenu] = useState<TaskOpenMenu | undefined>(undefined);
  const [wasShown, setWasShown] = useState(false);
  const { activeTaskId, overviewShown, showOverview } = doors;

  const shownNow = openMenu !== undefined && overviewShown && openMenu.taskId === activeTaskId;

  if (shownNow && !wasShown) {
    setWasShown(true);
  } else if (!shownNow && wasShown) {
    setWasShown(false);

    if (openMenu !== undefined) setOpenMenu(undefined);
  }

  return {
    openMenu,
    onCloseMenu: () => {
      setWasShown(false);
      setOpenMenu(undefined);
    },
    onChangeRepository: (taskId) => {
      showOverview(taskId);
      setWasShown(false);
      setOpenMenu({ taskId, kind: TASK_OPEN_MENU.REPOSITORY });
    },
    onAddRelation: (taskId, kind) => {
      showOverview(taskId);
      setWasShown(false);
      setOpenMenu({ taskId, kind });
    },
  };
}
