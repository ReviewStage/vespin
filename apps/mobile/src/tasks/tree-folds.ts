import {
  NO_REPOSITORY_KEY,
  TASK_TREE_GROUP,
  type TaskTreeGroup,
} from "@repo/features/task-tree-model";
import { foldsPressed } from "@repo/features/view-choice-folds";
import { openedTasksBounded, VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { useMemo, useState } from "react";
import { deviceFold, useDeviceFold } from "../device-folds.js";

const FOLD = {
  PINNED: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_PINNED_FOLDED, "sidebarPinnedFolded"),
  FOLLOWING: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_FOLLOWING_FOLDED, "sidebarFollowingFolded"),
  TASKS: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_TASKS_FOLDED, "sidebarTasksFolded"),
  SECTIONS: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_FOLDED_SECTIONS, "sidebarFoldedSections"),
  GROUPS: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS, "sidebarFoldedGroups"),
  OPENED: deviceFold(VIEW_CHOICE_KEY.SIDEBAR_OPENED_TASKS, "sidebarOpenedTasks"),
} as const;

const NONE: readonly never[] = [];

export interface TreeHold {
  readonly folded: (group: TaskTreeGroup) => boolean;
  readonly setFolded: (group: TaskTreeGroup, folded: boolean) => void;
  readonly tasksFolded: boolean;
  readonly setTasksFolded: (folded: boolean) => void;
  readonly unreadFolded: boolean;
  readonly setUnreadFolded: (folded: boolean) => void;
  readonly opened: ReadonlySet<string>;
  readonly toggleParent: (taskId: string) => void;
}

function pressed<Id>(id: Id, on: boolean): (ids: readonly Id[]) => readonly Id[] {
  return (ids) => foldsPressed(ids, [{ id, on }]);
}

function repositoryOf(group: TaskTreeGroup): string | null {
  return group.key === NO_REPOSITORY_KEY ? null : group.key;
}

export function useTreeHold(): TreeHold {
  const [pinned, changePinned] = useDeviceFold(FOLD.PINNED, false);
  const [following, changeFollowing] = useDeviceFold(FOLD.FOLLOWING, false);
  const [tasks, changeTasks] = useDeviceFold(FOLD.TASKS, false);
  const [sections, changeSections] = useDeviceFold(FOLD.SECTIONS, NONE);
  const [groups, changeGroups] = useDeviceFold(FOLD.GROUPS, NONE);
  const [opened, changeOpened] = useDeviceFold(FOLD.OPENED, NONE);
  const [unreadFolded, setUnreadFolded] = useState(false);
  const openedSet = useMemo(() => new Set(opened), [opened]);
  const keepTasks = (shut: boolean) => changeTasks(() => shut);

  const folded = (group: TaskTreeGroup): boolean => {
    if (group.title === undefined) return tasks;

    switch (group.kind) {
      case TASK_TREE_GROUP.PINNED:
        return pinned;
      case TASK_TREE_GROUP.FOLLOWING:
        return following;
      case TASK_TREE_GROUP.SECTION:
        return sections.includes(group.key);
      case TASK_TREE_GROUP.REPOSITORY:
        return groups.includes(repositoryOf(group));
      case TASK_TREE_GROUP.ALL:
        return tasks;
    }
  };

  const setFolded = (group: TaskTreeGroup, shut: boolean): void => {
    if (group.title === undefined) {
      keepTasks(shut);

      return;
    }

    switch (group.kind) {
      case TASK_TREE_GROUP.PINNED:
        changePinned(() => shut);
        break;
      case TASK_TREE_GROUP.FOLLOWING:
        changeFollowing(() => shut);
        break;
      case TASK_TREE_GROUP.SECTION:
        changeSections(pressed(group.key, shut));
        break;
      case TASK_TREE_GROUP.REPOSITORY:
        changeGroups(pressed(repositoryOf(group), shut));
        break;
      case TASK_TREE_GROUP.ALL:
        keepTasks(shut);
    }
  };

  return {
    folded,
    setFolded,
    tasksFolded: tasks,
    setTasksFolded: keepTasks,
    unreadFolded,
    setUnreadFolded,
    opened: openedSet,
    toggleParent: (taskId) =>
      changeOpened((ids) => openedTasksBounded(pressed(taskId, !ids.includes(taskId))(ids))),
  };
}
