import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { TaskListParts } from "@repo/features/tasks-view";
import {
  type AppStateSnapshot,
  TASK_LIST_PARTS,
  type TaskListPartMoved,
} from "@repo/host/app-state";
import { selectAccountId, selectWorkspaces } from "@repo/host/app-state-reads";
import { appStateStore } from "@repo/host/app-state-slices";
import { useAppState } from "@repo/host/react";
import { type TaskListCollections, taskListFollowing } from "@repo/host/task-list-following";
import { notifyManager, type QueryClient } from "@tanstack/react-query";
import { noteDelivered } from "../launch-phases.js";
import { LIVE_STEP, noteLiveStep } from "../live-steps.js";
import { switches } from "../switch-watch.js";
import type { AppStateObserved } from "./app-state-observed.js";

export { useAppState };

export const appState = appStateStore((tell) => notifyManager.schedule(tell));

type Workspaces = ReturnType<typeof selectWorkspaces>;

const NO_WORKSPACES: Workspaces = [];

export function useWorkspaces(): Workspaces {
  return useAppState(selectWorkspaces) ?? NO_WORKSPACES;
}

function accountKeyOf({ account }: AppStateSnapshot): string | undefined {
  return account.status === ACCOUNT_STATUS.SIGNED_IN ? (account.id ?? account.email) : undefined;
}

export interface FollowedAppStateInto {
  readonly taskList: TaskListCollections;
  readonly indexTaskList: () => boolean;
  readonly stop: () => void;
}

const WINDOW: AppStateSnapshot["window"] = { fullScreen: false };

function listsMoved(held: TaskListParts, next: TaskListParts): readonly TaskListPartMoved[] {
  return TASK_LIST_PARTS.filter((part) => next[part] !== held[part]).map((part) => ({
    key: [part],
    value: next[part],
  }));
}

export function followAppStateInto(
  state: AppStateObserved,
  client: QueryClient,
): FollowedAppStateInto {
  const taskList = taskListFollowing();
  let version: number | undefined;
  let lists: TaskListParts | undefined;

  const read = (): void => {
    const next: AppStateSnapshot = { ...state.snapshot(), window: WINDOW };

    if (next.version === version) return;
    version = next.version;

    const nextLists = state.taskList();

    if (lists === undefined) taskList.write(version, nextLists);
    else if (nextLists !== lists) {
      taskList.deliver({ version, moved: listsMoved(lists, nextLists) });
    }

    lists = nextLists;

    const held = appState.now();
    const accountMoved = held !== undefined && accountKeyOf(held) !== accountKeyOf(next);

    switches.accountHeard(selectAccountId(next));
    appState.write(next);

    if (accountMoved) void client.resetQueries();
    noteDelivered();
    noteLiveStep(LIVE_STEP.DELIVERED);
  };

  read();
  const stopHearing = state.hear(read);

  return {
    taskList: taskList.collections,
    indexTaskList: taskList.index,
    stop: () => {
      stopHearing();
      appState.write(undefined);
      taskList.stop();
    },
  };
}
