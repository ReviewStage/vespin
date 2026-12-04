import type { AppStateSnapshot } from "@repo/host/app-state";
import { PULL_REQUEST_OPEN } from "@repo/settings";
import { type QueryClient, useQuery } from "@tanstack/react-query";
import {
  appStateIn,
  appStateQuery,
  selectAppSettingsView,
  selectSignedIn,
} from "../use-app-state.js";

const selectPullRequestsOnGitHub = (state: AppStateSnapshot): boolean =>
  selectSignedIn(state) !== undefined &&
  selectAppSettingsView(state)?.pullRequestOpen === PULL_REQUEST_OPEN.GITHUB;

export function usePullRequestsOnGitHub(): boolean {
  return useQuery({ ...appStateQuery, select: selectPullRequestsOnGitHub }).data === true;
}

export function pullRequestsOnGitHubNow(client: QueryClient): boolean {
  const state = appStateIn(client);

  return state !== undefined && selectPullRequestsOnGitHub(state);
}
