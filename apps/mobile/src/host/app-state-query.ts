import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  type AppStateBridgeReads,
  type FollowedAppState,
  followAppStateOver,
  shareAppState,
} from "@repo/host/app-state-reads";
import {
  type TaskListCollections,
  type TaskListFrames,
  type TaskListLanding,
  taskListFollowing,
} from "@repo/host/task-list-following";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { AppState } from "react-native";
import { LAUNCH_PHASE, noteDelivered, noteLaunchPhase } from "../launch-phases.js";

const APP_STATE_KEY = "app-state";

export const appStateQuery = queryOptions({
  queryKey: [APP_STATE_KEY],
  queryFn: ({ client }): Promise<AppStateSnapshot> => {
    const held: AppStateSnapshot | undefined = client.getQueryData([APP_STATE_KEY]);

    return held === undefined
      ? Promise.reject(new Error("The host's document is followed into the client, never fetched."))
      : Promise.resolve(held);
  },
  staleTime: Infinity,
  structuralSharing: shareAppState,
  retry: false,
});

export interface TaskListLandingFollow {
  readonly read: () => TaskListLanding | undefined;
  readonly listen: (heard: () => void) => () => void;
}

export interface FollowedAppStateInto extends FollowedAppState {
  readonly taskList: TaskListCollections;
  readonly taskListLanding: TaskListLandingFollow;
  readonly indexTaskList: () => void;
}

const TASK_LIST_FRAMES: TaskListFrames = {
  next: (run) => {
    if (AppState.currentState === "active") requestAnimationFrame(run);
    else setTimeout(run, 0);
  },
  now: () => Date.now(),
  clock: () => performance.now(),
};

export function followAppStateInto(
  bridge: AppStateBridgeReads,
  client: QueryClient,
): FollowedAppStateInto {
  const taskList = taskListFollowing(TASK_LIST_FRAMES);

  let sliced = false;

  const stopHearingLanding = taskList.listenToLanding(() => {
    if (taskList.landing() !== undefined) {
      sliced = true;
      noteLaunchPhase(LAUNCH_PHASE.TASK_LIST_FIRST);

      return;
    }

    if (sliced) noteLaunchPhase(LAUNCH_PHASE.TASK_LIST_LANDED);
  });

  const followed = followAppStateOver(
    bridge,
    (state) => {
      client.setQueryData(appStateQuery.queryKey, state);
      noteDelivered();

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
    taskListLanding: { read: taskList.landing, listen: taskList.listenToLanding },
    indexTaskList: taskList.index,
    stop: () => {
      stopHearingLanding();
      followed.stop();
      taskList.stop();
    },
  };
}
