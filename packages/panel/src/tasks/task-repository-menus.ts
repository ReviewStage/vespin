import type { TaskRelationKind, TaskSummary } from "@repo/features/task-wire";
import { recentRepositories, workspaceReaches } from "@repo/features/tasks-model";
import { TASKS_READ } from "@repo/features/tasks-view";
import { managesWorkspace } from "@repo/features/workspace-role";
import { isNull, not, useLiveQuery } from "@tanstack/react-db";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { appPlatform } from "../app-platform.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { appStateQuery, selectListedTasks } from "../use-app-state.js";
import type { RepositoryChooser } from "./repository-chip.js";

type RepositoryTask = Pick<TaskSummary, "workspaceId" | "repository">;

function useRepositoryTasks(): readonly RepositoryTask[] {
  const { tasks } = useTaskListCollections();

  return useLiveQuery((q) =>
    q
      .from({ task: tasks })
      .where(({ task }) => not(isNull(task.repository)))
      .orderBy(({ task }) => task.createdAt, "desc")
      .select(({ task }) => ({ workspaceId: task.workspaceId, repository: task.repository })),
  ).data;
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
  const listed = useQuery({ ...appStateQuery, select: selectListedTasks }).data;
  const pictures = useRepositoryPictures();
  const workspaces = listed?.workspaces;
  const tasks = useRepositoryTasks();
  const listStatus = listed?.listStatus;

  return useCallback(
    (workspaceId: string | undefined): RepositoryChooser => {
      const workspace = workspaces?.find((each) => each.id === workspaceId);

      const own =
        workspaceId === undefined
          ? tasks
          : tasks.filter((task) => task.workspaceId === workspaceId);

      const offered =
        workspace === undefined
          ? own
          : own.filter(
              (task) => task.repository !== null && workspaceReaches(workspace, task.repository),
            );

      return {
        recent: recentRepositories(offered),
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
