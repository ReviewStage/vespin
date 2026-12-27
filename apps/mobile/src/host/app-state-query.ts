import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  type AppStateBridgeReads,
  type FollowedAppState,
  followAppStateOver,
  shareAppState,
} from "@repo/host/app-state-reads";
import { type TaskListCollections, taskListFollowing } from "@repo/host/task-list-following";
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { noteDelivered } from "../launch-phases.js";

const APP_STATE_KEY = "app-state";

let heldAppState: AppStateSnapshot | undefined;

export function latestAppState(): AppStateSnapshot | undefined {
  return heldAppState;
}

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

function accountKeyOf({ account }: AppStateSnapshot): string | undefined {
  return account.status === ACCOUNT_STATUS.SIGNED_IN ? (account.id ?? account.email) : undefined;
}

function forgetAccountReads(client: QueryClient): void {
  void client.resetQueries({ predicate: ({ queryKey }) => queryKey[0] !== APP_STATE_KEY });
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
      const accountMoved =
        heldAppState !== undefined && accountKeyOf(heldAppState) !== accountKeyOf(state);

      heldAppState = state;
      client.setQueryData(appStateQuery.queryKey, state);

      if (accountMoved) forgetAccountReads(client);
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
    indexTaskList: taskList.index,
    stop: () => {
      heldAppState = undefined;
      followed.stop();
      taskList.stop();
    },
  };
}
