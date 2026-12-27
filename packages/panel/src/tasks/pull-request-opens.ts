import { selectPullRequestsOnGitHub } from "@repo/host/app-state-reads";
import type { QueryClient } from "@tanstack/react-query";
import { appStateIn, useAppStateSlice } from "../use-app-state.js";

export function usePullRequestsOnGitHub(): boolean {
  return useAppStateSlice(selectPullRequestsOnGitHub) === true;
}

export function pullRequestsOnGitHubNow(client: QueryClient): boolean {
  const state = appStateIn(client);

  return state !== undefined && selectPullRequestsOnGitHub(state);
}
