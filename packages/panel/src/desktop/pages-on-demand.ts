import { lazy } from "react";

let pullRequestTabLanded = false;

const loadPullRequestTab = () =>
  import("../tasks/agent-pull-request-tab.js").then((loaded) => {
    pullRequestTabLanded = true;

    return loaded;
  });

export const PULL_REQUEST_TAB = lazy(() =>
  loadPullRequestTab().then((loaded) => ({ default: loaded.PullRequestTab })),
);

export const TURN_CHANGES_TAB = lazy(() =>
  loadPullRequestTab().then((loaded) => ({ default: loaded.TurnChangesTab })),
);

export function pullRequestTabLoaded(): boolean {
  return pullRequestTabLanded;
}

export function prefetchPullRequestTab(): void {
  loadPullRequestTab().catch(() => undefined);
}
