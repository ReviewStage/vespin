import type { AppStateSnapshot } from "@repo/host/app-state";
import { PULL_REQUEST_OPEN } from "@repo/settings";
import type { QueryClient } from "@tanstack/react-query";
import {
  appStateIn,
  selectAppSettingsView,
  selectSignedIn,
  useAppStateSlice,
} from "../use-app-state.js";

const selectPullRequestsOnGitHub = (state: AppStateSnapshot): boolean =>
  selectSignedIn(state) !== undefined &&
  selectAppSettingsView(state)?.pullRequestOpen === PULL_REQUEST_OPEN.GITHUB;

export function usePullRequestsOnGitHub(): boolean {
  return useAppStateSlice(selectPullRequestsOnGitHub) === true;
}

export function pullRequestsOnGitHubNow(client: QueryClient): boolean {
  const state = appStateIn(client);

  return state !== undefined && selectPullRequestsOnGitHub(state);
}
