import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  type AppStateBridgeReads,
  type FollowedAppState,
  followAppStateOver,
  selectAccountId,
  selectWorkspaces,
} from "@repo/host/app-state-reads";
import { appStateStore } from "@repo/host/app-state-slices";
import { useAppState } from "@repo/host/react";
import { type TaskListCollections, taskListFollowing } from "@repo/host/task-list-following";
import { notifyManager, type QueryClient } from "@tanstack/react-query";
import { noteDelivered } from "../launch-phases.js";
import { LIVE_STEP, noteLiveStep } from "../live-steps.js";
import { switches } from "../switch-watch.js";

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

export interface FollowedAppStateInto extends FollowedAppState {
  readonly taskList: TaskListCollections;
  readonly indexTaskList: () => boolean;
}

export function followAppStateInto(
  bridge: AppStateBridgeReads,
  client: QueryClient,
): FollowedAppStateInto {
  const taskList = taskListFollowing();

  const followed = followAppStateOver(
    bridge,
    (state) => {
      const held = appState.now();
      const accountMoved = held !== undefined && accountKeyOf(held) !== accountKeyOf(state);

      switches.accountHeard(selectAccountId(state));
      appState.write(state);

      if (accountMoved) void client.resetQueries();
      noteDelivered();
      noteLiveStep(LIVE_STEP.DELIVERED);

      return undefined;
    },
    (message, cause) => {
      console.error(message, cause);
    },
    {
      heard: ({ taskList: rows }) => {
        if (rows !== undefined) taskList.deliver(rows);
      },
      read: (read, lists) => taskList.write(read.version, lists),
    },
  );

  return {
    ...followed,
    taskList: taskList.collections,
    indexTaskList: taskList.index,
    stop: () => {
      followed.stop();
      appState.write(undefined);
      taskList.stop();
    },
  };
}
